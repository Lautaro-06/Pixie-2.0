import { describeWhen, startOfDay, addDays } from '../dates.js'
import { noticePrefs } from '../notices.js'
import { similarity, isTimeBound, ageDays, ageText } from '../memory.js'
import { summarizeUsage, durationText, CATEGORY_NAMES } from '../usage.js'
import { whenText } from '../journal.js'

// "mi perro se llama Toby" → "tu perro se llama Toby"
const SWAPS = [
  [/\bmi\b/gi, 'tu'], [/\bmis\b/gi, 'tus'], [/\bme\b/gi, 'te'], [/\bmío\b/gi, 'tuyo'], [/\bmía\b/gi, 'tuya'],
  [/\bestoy\b/gi, 'estás'], [/\bsoy\b/gi, 'sos'], [/\btengo\b/gi, 'tenés'], [/\bvoy\b/gi, 'vas'], [/\bquiero\b/gi, 'querés']
]
export const toYou = (text) => SWAPS.reduce((s, [re, rep]) => s.replace(re, rep), text)

const capitalize = (s) => s.replace(/(^|\s)(\p{L})/gu, (_, sp, c) => sp + c.toUpperCase())
const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1)

function listText(items) {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`
}

function todosText(todos) {
  if (!todos.length) return 'No tenés pendientes. ¡Bien ahí!'
  const list = todos.map((t, i) => `${i + 1}) ${t.texto}`).join(', ')
  return `Tenés ${todos.length === 1 ? 'un pendiente' : `${todos.length} pendientes`}: ${list}.`
}

const DELIVERY = /\b(entreg\w*|tps?|trabajos? practicos?|trabajos?|tareas?|pruebas?|examen(es)?|parcial(es)?|evaluaci\w*|final(es)?|lecci\w*)\b/i

function eventText(e, now) {
  return `${e.texto} ${describeWhen(e.cuando, e.conHora, now)}`
}

// «Hace 3 días» como lo diría alguien: hoy, ayer, el martes, el 3 de octubre
const DAY_WORDS = { hoy: 0, ayer: 1, anteayer: 2 }
const WEEKDAY_INDEX = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 }
export function dayFromWords(dia, now = new Date()) {
  const d = String(dia ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^el /, '')
  const back = (n) => {
    const x = new Date(now)
    x.setDate(x.getDate() - n)
    return x
  }
  if (d in DAY_WORDS) return back(DAY_WORDS[d])
  if (d in WEEKDAY_INDEX) return back(((now.getDay() - WEEKDAY_INDEX[d] + 7) % 7) || 7)
  return null
}

export const memoryActions = [
  {
    name: 'recordar_charla',
    description: 'Se acuerda de lo que hablaron: un día («ayer», «el martes») o sobre un tema («lo del viaje»)',
    run: ({ buscar, dia }, ctx) => {
      const j = ctx.journal
      if (!j?.count()) return { text: 'Todavía no tengo charlas anotadas. Desde ahora me acuerdo de todo lo que hablemos.', face: 'idle' }
      const now = new Date()
      if (buscar) {
        // Lo pediste vos: puede nombrar aunque sea personal
        const found = j.search(buscar, { limit: 2, includeSensitive: true })
        const fact = ctx.memory?.findFact?.(buscar)
        if (!found.length && !fact) return { text: `No me acuerdo de que me hayas contado algo sobre ${buscar}. ¿Me lo contás?`, face: 'confused' }
        if (!found.length) return { text: `Me contaste que ${toYou(fact.texto)} (${ageText(fact.creado, now)}).`, face: 'happy' }
        const e = found[0]
        return { text: `Sí: ${whenText(e.at, now)} me dijiste «${e.yo}».${found[1] ? ` Y ${whenText(found[1].at, now)}, «${found[1].yo}».` : ''}`, face: 'happy' }
      }
      const day = dayFromWords(dia ?? 'ayer', now)
      const list = day ? j.day(day) : []
      const when = day ? whenText(day, now) : dia
      if (!list.length) return { text: `${upperFirst(when)} no hablamos.`, face: 'idle' }
      const open = list.filter((e) => !e.sensible)
      const topics = [...new Set(open.flatMap((e) => e.temas ?? []))].slice(0, 5)
      const personal = list.length - open.length
      const about = topics.length ? `de ${listText(topics)}` : 'de cosas cortitas (pedidos y eso)'
      const extra = personal ? ` Y de algo más personal que no nombro si no me lo preguntás.` : ''
      return { text: `${upperFirst(when)} hablamos ${about}.${extra}`, face: 'happy' }
    }
  },
  {
    name: 'olvidar_charlas',
    description: 'Borra el diario de charlas (pide confirmación)',
    confirm: true,
    confirmText: () => '¿Borro todo lo que hablamos? Me olvido de nuestras charlas (no de tus pendientes ni tu agenda).',
    run: (_p, ctx) => {
      ctx.journal?.forgetAll()
      return { text: 'Listo, me olvidé de nuestras charlas.', face: 'sad' }
    }
  },
  // Nombre
  {
    name: 'guardar_nombre',
    description: 'Aprende tu nombre',
    run: ({ nombre }, ctx) => {
      const n = capitalize(nombre)
      ctx.memory.setName(n)
      return { text: `¡Un gusto, ${n}! Me lo guardo.`, face: 'love' }
    }
  },
  {
    name: 'quien_soy',
    description: 'Dice tu nombre',
    run: (_p, ctx) => {
      const n = ctx.memory.getName()
      return n
        ? { text: `Sos ${n}. ¿Cómo me voy a olvidar?`, face: 'happy' }
        : { text: 'Todavía no me dijiste tu nombre. Decime «me llamo…».', face: 'confused' }
    }
  },

  // Datos que le contás
  {
    name: 'recordar_dato',
    description: 'Guarda algo que le contás',
    run: ({ texto }, ctx) => {
      if (!texto) return { text: '¿De qué querés que me acuerde?', face: 'confused' }
      const item = ctx.memory.addFact(texto)
      if (item.reemplazo) return { text: `Listo, lo cambio: antes me habías dicho que ${toYou(item.reemplazo)}. Ahora me guardo que ${toYou(texto)}.`, face: 'happy' }
      return { text: `Listo, me lo guardo: ${toYou(texto)}.`, face: 'happy' }
    }
  },
  {
    name: 'ver_datos',
    description: 'Cuenta lo que sabe de vos',
    run: (_p, ctx) => {
      const m = ctx.memory
      const parts = []
      if (m.getName()) parts.push(`Sé que te llamás ${m.getName()}.`)
      const now = new Date()
      // Lo personal o sensible no lo dice en voz alta: solo cuántas cosas son
      const facts = m.publicFacts ? m.publicFacts() : m.listFacts()
      const hidden = m.listFacts().length - facts.length
      // Lo que tenía fecha y ya pasó, con hace cuánto (para que no suene a que viene)
      const fact = (f) => (isTimeBound(f.texto) && ageDays(f.creado, now) > 1 ? `${toYou(f.texto)} (me lo dijiste ${ageText(f.creado, now)})` : toYou(f.texto))
      if (facts.length) parts.push(`Me contaste que ${listText(facts.map(fact))}.`)
      if (hidden > 0) parts.push(`Y ${hidden === 1 ? 'una cosa más personal' : `${hidden} cosas más personales`} que no nombro: si querés, preguntame por algo puntual.`)
      const todos = m.listTodos().length
      const events = m.data.agenda.filter((e) => new Date(e.cuando) >= startOfDay(now)).length
      if (todos || events) parts.push(`Tenés ${todos} pendiente${todos === 1 ? '' : 's'} y ${events} cosa${events === 1 ? '' : 's'} en la agenda.`)
      if (!parts.length) return { text: 'Todavía no me contaste nada. Probá «acordate que…» o «me llamo…».', face: 'confused' }
      return { text: parts.join(' '), face: 'happy' }
    }
  },
  {
    name: 'olvidar',
    description: 'Borra algo de la memoria',
    run: ({ buscar }, ctx) => {
      const item = ctx.memory.forget(buscar)
      return item
        ? { text: `Listo, me olvidé de: ${toYou(item.texto)}.`, face: 'happy' }
        : { text: 'No encontré nada sobre eso.', face: 'confused' }
    }
  },
  {
    name: 'olvidar_todo',
    description: 'Borra toda la memoria (pide confirmación)',
    confirm: true,
    confirmText: () => '¿Me olvido de todo? Tu nombre, lo que me contaste, tus pendientes y tu agenda.',
    run: (_p, ctx) => {
      ctx.memory.forgetAll()
      return { text: 'Listo, empiezo de cero. ¿Cómo te llamás?', face: 'sad' }
    }
  },

  // Pendientes
  {
    name: 'agregar_pendiente',
    description: 'Anota un pendiente',
    run: ({ texto }, ctx) => {
      if (!texto) return { text: '¿Qué querés que anote?', face: 'confused' }
      ctx.memory.addTodo(texto)
      const n = ctx.memory.listTodos().length
      return {
        text: `Anotado: ${texto}. Tenés ${n === 1 ? 'un pendiente' : `${n} pendientes`}. Si querés que te avise, decime cuándo.`,
        face: 'happy'
      }
    }
  },
  {
    name: 'ver_pendientes',
    description: 'Lista los pendientes',
    run: (_p, ctx) => {
      const todos = ctx.memory.listTodos()
      return { text: todosText(todos), face: todos.length ? 'happy' : 'love' }
    }
  },
  {
    name: 'completar_pendiente',
    description: 'Tacha un pendiente',
    run: ({ buscar, numero }, ctx) => {
      const item = ctx.memory.completeTodo({ buscar, numero })
      if (!item) {
        return numero
          ? { text: `No tengo un pendiente número ${numero}.`, face: 'confused' }
          : { text: '¡Bien ahí! No lo tenía en tus pendientes, pero igual te felicito.', face: 'happy' }
      }
      const left = ctx.memory.listTodos().length
      const rest = left === 0 ? 'No te queda nada pendiente.' : left === 1 ? 'Te queda uno.' : `Te quedan ${left}.`
      return { text: `¡Bien! Taché «${item.texto}». ${rest}`, face: 'happy' }
    }
  },
  {
    name: 'limpiar_pendientes',
    description: 'Borra todos los pendientes (pide confirmación)',
    confirm: true,
    confirmText: (_p, ctx) => `¿Borro todos tus pendientes (${ctx.memory.listTodos().length})?`,
    run: (_p, ctx) => {
      const n = ctx.memory.clearTodos()
      return { text: n ? `Listo, borré ${n} pendiente${n === 1 ? '' : 's'}.` : 'No tenías pendientes.', face: 'happy' }
    }
  },

  // Agenda
  {
    name: 'agendar',
    description: 'Agenda algo para un día y hora',
    run: ({ texto, cuando, conHora, calendario }, ctx) => {
      const now = new Date()
      if (!texto) return { text: `¿Qué tenés ${describeWhen(cuando, conHora, now)}?`, face: 'confused' }
      if (conHora && new Date(cuando) < now) return { text: 'Ese horario ya pasó. ¿Para cuándo lo agendo?', face: 'confused' }
      ctx.memory.addEvent({ texto, cuando, conHora })
      const aviso = conHora ? 'Te aviso 15 minutos antes y a la hora.' : 'Te aviso la noche anterior y ese día a la mañana.'
      // A tu Google Calendar no puede escribir (solo lo lee): lo guarda en su agenda y avisa ella
      const nota = calendario ? ' En tu Google Calendar no puedo escribir (solo lo leo), así que lo guardé en mi agenda y te aviso yo.' : ''
      return { text: `Agendado: ${texto}, ${describeWhen(cuando, conHora, now)}. ${aviso}${nota}`, face: 'happy' }
    }
  },
  {
    name: 'ver_agenda',
    description: 'Cuenta lo que tenés agendado',
    run: ({ dia, dias, entregas }, ctx) => {
      const now = new Date()
      if (entregas) {
        // Solo lo que hay que entregar o rendir (las tareas de Classroom, TPs, pruebas)
        const from = startOfDay(now)
        const due = ctx.memory.eventsBetween(from, addDays(from, dias ?? 14)).filter((e) => DELIVERY.test(e.texto) || (!e.conHora && e.calendario))
        if (!due.length) return { text: `No tenés entregas ni pruebas en los próximos ${dias ?? 14} días.`, face: 'happy' }
        return { text: `Para entregar o rendir: ${listText(due.map((e) => eventText(e, now)))}.`, face: 'happy' }
      }
      const todos = ctx.memory.listTodos().length
      const extra = todos ? ` Y tenés ${todos === 1 ? 'un pendiente' : `${todos} pendientes`}.` : ''
      if (dia) {
        const from = startOfDay(dia)
        const to = new Date(addDays(from, 1) - 1)
        const events = ctx.memory.eventsBetween(from, to)
        const when = describeWhen(from, false, now)
        if (!events.length) return { text: `No tenés nada agendado para ${when}.${extra}`, face: 'happy' }
        const items = events.map((e) => (e.conHora ? `${e.texto} a las ${describeWhen(e.cuando, true, now).split(' a las ')[1]}` : e.texto))
        return { text: `${upperFirst(when)} tenés: ${listText(items)}.${extra}`, face: 'happy' }
      }
      const from = startOfDay(now)
      const events = ctx.memory.eventsBetween(from, addDays(from, dias ?? 7))
      if (!events.length) return { text: `No tenés nada agendado para los próximos ${dias ?? 7} días.${extra}`, face: 'happy' }
      return { text: `Se viene: ${listText(events.map((e) => eventText(e, now)))}.${extra}`, face: 'happy' }
    }
  },
  {
    name: 'consultar_memoria',
    description: 'Busca en la agenda, los pendientes y lo que le contaste',
    run: ({ buscar }, ctx) => {
      const m = ctx.memory
      const now = new Date()
      const candidates = [
        ...m.data.agenda.map((e) => ({ kind: 'evento', item: e })),
        ...m.listFacts().map((f) => ({ kind: 'dato', item: f })),
        ...m.listTodos().map((t) => ({ kind: 'pendiente', item: t }))
      ]
        .map((c) => ({ ...c, score: similarity(buscar, c.item.texto) }))
        .filter((c) => c.score >= 0.34)
        .sort((a, b) => b.score - a.score)
      const top = candidates[0]
      if (!top) return { text: 'No lo tengo anotado. ¿Querés que lo busque en internet?', face: 'confused', suggestions: [`buscá ${buscar}`] }
      if (top.kind === 'evento') return { text: `${upperFirst(top.item.texto)} es ${describeWhen(top.item.cuando, top.item.conHora, now)}.`, face: 'happy' }
      if (top.kind === 'dato') {
        const when = ageDays(top.item.creado, now) > 1 ? ` (me lo dijiste ${ageText(top.item.creado, now)})` : ''
        return { text: `Me contaste que ${toYou(top.item.texto)}${when}.`, face: 'happy' }
      }
      return { text: `Lo tenés en pendientes: ${top.item.texto}.`, face: 'happy' }
    }
  }
]

export const contextActions = [
  {
    name: 'que_hago',
    description: 'Cuenta qué estás haciendo en la compu',
    run: (_p, ctx) => {
      const snap = ctx.awareness()
      if (!snap) return { text: 'Por ahora solo me doy cuenta de eso en Windows.', face: 'confused' }
      const act = snap.actividad
      if (!act) return { text: 'No veo nada en especial abierto.', face: 'confused' }
      const since = snap.enActividadSeg >= 60 ? ` hace ${durationText(snap.enActividadSeg)}` : ''
      return { text: `Estás en ${act.app} (${CATEGORY_NAMES[act.categoria] ?? act.categoria})${since}.`, face: 'happy' }
    }
  },
  {
    name: 'uso_hoy',
    description: 'Cuenta cuánto usaste la compu hoy',
    run: ({ buscar }, ctx) => ({ text: summarizeUsage(ctx.memory.getUsage(new Date()), { buscar }), face: 'happy' })
  },
  {
    name: 'no_molestar',
    description: 'Pixie no habla ni avisa por un rato',
    run: ({ minutos = 60 }, ctx) => {
      if (minutos === 'manana') {
        ctx.setQuiet('manana')
        return { text: 'Listo, no te molesto hasta mañana a las 8. Los recordatorios de la agenda te los aviso igual, sin hablar.', face: 'wink' }
      }
      const m = Math.max(1, Math.min(24 * 60, Math.round(Number(minutos) || 60)))
      ctx.setQuiet(m)
      return {
        text: `Listo, no te molesto por ${durationText(m * 60)}. Los recordatorios de la agenda te los aviso igual, sin hablar.`,
        face: 'wink'
      }
    }
  },
  {
    name: 'cuanto_hablo',
    description: 'Pixie habla menos (o más) por su cuenta',
    run: ({ cambio = 'menos' }, ctx) => {
      const order = ['poco', 'normal', 'mucho']
      const now = noticePrefs(ctx.getConfig()).nivel
      const next = order[Math.max(0, Math.min(2, order.indexOf(now) + (cambio === 'mas' ? 1 : -1)))]
      if (next === now) {
        return cambio === 'mas'
          ? { text: 'Ya estoy charlando lo más seguido que puedo. Más que esto te voy a cansar.', face: 'laugh' }
          : {
              text: 'Ya hablo lo mínimo: solo tu agenda, tus timers y la batería. Si querés silencio total por un rato, decime «no me molestes por una hora».',
              face: 'idle',
              suggestions: ['no me molestes por una hora']
            }
      }
      ctx.saveConfig({ hablaPorSuCuenta: next })
      ctx.onTalkPrefs?.()
      const TEXT = {
        poco: 'Listo, hablo menos: de ahora en más solo te digo lo importante (tu agenda, tus timers y la batería). En Ajustes → Cuándo te hablo elegís de qué sí querés que te hable.',
        normal: cambio === 'mas' ? '¡Dale! Vuelvo a charlar de vez en cuando.' : 'Dale, bajo un cambio: charlo menos seguido.',
        mucho: '¡Buenísimo! Voy a charlar más seguido.'
      }
      return { text: TEXT[next], face: cambio === 'mas' ? 'happy' : 'wink' }
    }
  },
  {
    name: 'molestar',
    description: 'Pixie vuelve a hablar',
    run: (_p, ctx) => {
      ctx.setQuiet(0)
      return { text: '¡Volví! Ya puedo hablar.', face: 'happy' }
    }
  }
]
