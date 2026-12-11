// Cerebro de Pixie: convierte lo que escribe la persona en acciones de la lista.
// Usa reglas flexibles: entiende sinónimos, voseo, errores de tipeo en nombres
// de apps y varios pedidos juntos ("abrí YouTube y subí el volumen").
// Más adelante se puede sumar una IA que elija entre las mismas acciones.
import { APPS, SITES, FOLDERS } from './catalog.js'
import { parseCombo } from './control.js'
import { toExpression } from './calc.js'
import { parseWhen, withoutSpans } from './dates.js'
import { taskTypeFrom, subjectIn } from './study.js'

// ───────────── Normalización ─────────────

const SLANG = {
  q: 'que', k: 'que', xq: 'por que', pq: 'por que', porq: 'por que', tmb: 'tambien', tb: 'tambien',
  vol: 'volumen', min: 'minutos', mins: 'minutos', seg: 'segundos', segs: 'segundos',
  hr: 'hora', hrs: 'horas', hs: 'horas', porfa: '', porfis: '', plis: '', pls: '', please: '', xfa: '',
  wpp: 'whatsapp', wsp: 'whatsapp', whats: 'whatsapp', guasap: 'whatsapp', wasap: 'whatsapp', blutu: 'bluetooth', bluetu: 'bluetooth'
}

const FILLERS = [
  'por favor', 'me podrias', 'me podes', 'me puedes', 'podrias', 'podes', 'puedes', 'quiero que',
  'necesito que', 'quisiera que', 'te pido que', 'dale y', 'che', 'oye', 'bueno', 'pixie', 'eh'
]

export function fold(text) {
  return String(text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

export function normalize(text) {
  let t = fold(text)
    .replace(/[¿?¡!;:"«»]/g, ' ')
    .replace(/(\d),(\d)/g, '$1‚$2') // coma decimal protegida
    .replace(/,/g, ' , ')
    .replace(/‚/g, ',')
    .replace(/\.(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  t = t.split(' ').map((w) => (w in SLANG ? SLANG[w] : w)).join(' ')
  for (const f of FILLERS) t = t.replace(new RegExp(`(^|\\s)${f}(?=\\s|$)`, 'g'), ' ')
  return t.replace(/\s+/g, ' ').replace(/^(\s*,\s*)+|(\s*,\s*)+$/g, '').replace(/(\s*,\s*)+/g, ' , ').trim()
}

// Respuesta a "¿cómo te fue?": 'bien' | 'masomenos' | 'mal' | null
export function howItWent(text) {
  const t = normalize(text)
  if (/\b(mas o menos|maso|masomenos|ahi nomas|ahi va|regular|normal|ni bien ni mal|zafa|zafe|zafo)\b/.test(t)) return 'masomenos'
  if (/\b(no (me fue |salio |estuvo )?(tan |muy |re )?bien|mal|malisimo|horrible|pesimo|desaprobe|un desastre|fatal|para atras)\b/.test(t)) return 'mal'
  if (/\b(bien|genial|joya|excelente|barbaro|aprobe|de diez|espectacular|buenisimo|increible|perfecto|zarpado|me saque un (7|8|9|10|siete|ocho|nueve|diez))\b/.test(t)) return 'bien'
  return null
}

// ───────────── Apps, sitios y carpetas ─────────────

function buildIndex(customApps = []) {
  const entries = []
  const add = (list, tipo) => {
    for (const item of list) for (const alias of item.alias ?? []) entries.push({ alias: fold(alias).trim(), tipo, nombre: item.nombre })
  }
  add(FOLDERS, 'carpeta')
  add(SITES, 'sitio')
  add(customApps, 'app')
  add(APPS, 'app')
  return entries
}
const DEFAULT_INDEX = buildIndex()

// Distancia entre palabras contando letras cambiadas, de más, de menos o invertidas.
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/

// Busca un nombre conocido dentro del texto. Devuelve { alias, nombre, tipo } o null.
export function findEntity(t, index = DEFAULT_INDEX, { loose = false } = {}) {
  const words = t.split(' ').filter((w) => w && w !== ',')
  for (let n = Math.min(4, words.length); n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const phrase = words.slice(i, i + n).join(' ')
      const hit = index.find((e) => e.alias === phrase)
      if (hit) return hit
    }
  }
  const domain = words.find((w) => DOMAIN.test(w))
  if (domain) return { alias: domain, nombre: domain, tipo: 'sitio' }
  let best = null
  for (let n = 1; n <= Math.min(3, words.length); n++) {
    for (let i = 0; i + n <= words.length; i++) {
      const phrase = words.slice(i, i + n).join(' ')
      if (phrase.length < 5) continue
      for (const e of index) {
        if (e.alias.length < 5 || e.alias.split(' ').length !== n) continue
        const max = (e.alias.length >= 7 ? 2 : 1) + (loose ? 1 : 0)
        const dist = distance(phrase, e.alias)
        if (dist <= max && (!best || dist < best.dist)) best = { ...e, dist }
      }
    }
  }
  return best
}

// ───────────── Duraciones ─────────────

const NUMBER_WORDS = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7,
  ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14,
  quince: 15, veinte: 20, veinticinco: 25, treinta: 30, 'cuarenta y cinco': 45,
  cuarenta: 40, cincuenta: 50, sesenta: 60, noventa: 90
}
const NUMBER_RE = Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join('|')
const DURATION_RE = new RegExp(
  `\\b(\\d+(?:[.,]\\d+)?|${NUMBER_RE})\\s*(segundos?|segs?|minutos?|mins?|horas?|hs|h|m|s)\\b`,
  'g'
)

function toNumber(word) {
  if (word in NUMBER_WORDS) return NUMBER_WORDS[word]
  return parseFloat(word.replace(',', '.'))
}

// Devuelve { seconds, start, end } con todas las duraciones sumadas, o null.
export function parseDuration(t) {
  const fixed = [
    [/\bhora y media\b/, 5400],
    [/\bmedia hora\b/, 1800],
    [/\bun cuarto de hora\b/, 900],
    [/\bun minuto y medio\b/, 90]
  ]
  for (const [re, seconds] of fixed) {
    const m = re.exec(t)
    if (m) return { seconds, start: m.index, end: m.index + m[0].length }
  }
  let seconds = 0
  let start = -1
  let end = -1
  for (const m of t.matchAll(DURATION_RE)) {
    const unit = m[2]
    const factor = unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1
    seconds += toNumber(m[1]) * factor
    if (start < 0) start = m.index
    end = m.index + m[0].length
  }
  return seconds > 0 ? { seconds: Math.round(seconds), start, end } : null
}

const TIMER_WORDS = /\b(timer|temporizador|alarma|cronometro|cronometra|avisame|avisa|avises|recordame|recorda|recuerdame|recordarme|despertame|acordate|acordame)\b/
const LABEL_LEAD = /^(pone|poneme|pon|crea|crear|arma|un|una|unos|timer|temporizador|alarma|cronometro|cronometra|avisame|avisa|avises|recordame|recorda|recuerdame|recordarme|despertame|acordate|acordame|que|para|de|en|dentro de|y|el|la)\b\s*/
const LABEL_TAIL = /\s*\b(en|de|dentro de|dentro|y)$/

function cleanLabel(s) {
  let out = s.trim()
  let prev
  do {
    prev = out
    out = out.replace(LABEL_LEAD, '').replace(LABEL_TAIL, '').trim()
  } while (out !== prev)
  return out
}

function timerLabel(t, d) {
  return cleanLabel(t.slice(d.end)) || cleanLabel(t.slice(0, d.start))
}

// ───────────── Confirmaciones ─────────────

const YES = /^(si|sii|dale|ok|okey|okay|de una|confirmo|hacelo|hazlo|obvio|claro|si dale|mandale)$/
const NO = /^(no|nop|cancela|cancelar|mejor no|deja|dejalo|para|no gracias)$/

export function isYes(text) { return YES.test(normalize(text).replace(/ , /g, ' ')) }
export function isNo(text) { return NO.test(normalize(text).replace(/ , /g, ' ')) }

// ───────────── Reglas ─────────────

const OPEN_VERBS = new Set([
  'abri', 'abre', 'abrir', 'abras', 'abrime', 'abrilo', 'abrila', 'abrimelo', 'abrimela', 'entra', 'entrar',
  'entres', 'entrame', 'anda', 'ir', 've', 'vamos', 'lanza', 'lanzar', 'ejecuta', 'ejecutar', 'inicia',
  'iniciar', 'arranca', 'arrancar', 'pone', 'poner', 'pongas', 'poneme', 'mostrame', 'muestra', 'mostrar',
  'necesito', 'quiero', 'dame', 'traeme', 'llevame', 'prende', 'prendeme', 'activa', 'usa', 'usar',
  'jugar', 'juguemos', 'conectame', 'conecta'
])
const ARTICLES = /^(?:el |la |los |las |mi |mis |un |una |al |a )+/
const has = (re) => (t) => re.test(t)
const intent = (action, params = {}) => ({ action, params })
// Para el Pomodoro: la materia («estudiar química», «pomodoro de historia») y el tiempo («2 horas»)
const SUBJECT = /\b(?:estudiar|repasar|pomodoro de|pomodoro para|plan de estudio de|plan de estudio para|tecnicas de estudio para|metodos de estudio para)\s+(?!(?:un|una|el|la|ya|ahora|mas|por|durante|\d+)\b)([a-zñ ]{3,30}?)(?:\s*,|\s+(?:de\s+)?(?:\d+|una|un|dos|tres|cuatro|media|durante|por|para|el|la|hasta|mañana|manana|hoy|y|que|porque)\b|$)/
function subjectParam(t) {
  // «pomodoro de 2 horas de historia»: la materia va al final
  const m = SUBJECT.exec(t) ?? /\b(?:horas?|minutos?|media)\s+(?:de|para)\s+([a-zñ ]{3,30})$/.exec(t)
  const s = m?.[1]?.trim()
  // «pomodoro para memorizar»: eso es lo que vas a hacer, no la materia
  if (s && taskTypeFrom(s)) return subjectIn(t) ? { materia: subjectIn(t) } : {}
  // «física tengo que…»: si adentro hay una materia conocida, es esa
  const known = s && subjectIn(s)
  if (known && s.split(' ').length > 1 && !/^(construccion|educacion)/.test(s)) return { materia: known }
  return s && !/^(horas?|minutos?|rato|mucho|poco|algo|todo|estudiar|estudio|repasar)$/.test(s) ? { materia: s } : {}
}
function studyMinutes(t) {
  const hm = /\b(\d{1,2}):(\d{2})\b/.exec(t)
  if (hm) return +hm[1] * 60 + +hm[2]
  const words = { una: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 }
  let total = 0
  const h = /\b(\d+|una|un|dos|tres|cuatro|cinco)\s+horas?\b/.exec(t)
  if (h) total += (words[h[1]] ?? +h[1]) * 60
  if (h && /\bhoras? y media\b/.test(t)) total += 30
  if (/\bmedia hora\b/.test(t)) total += 30
  const m = /\b(\d+)\s*(?:minutos?|min)\b/.exec(t)
  if (m) total += +m[1]
  return total || null
}
const modeOf = (t) =>
  /\b(a pie|caminando)\b/.test(t) ? 'caminando' : /\b(bici|bicicleta)\b/.test(t) ? 'bici' : /\b(auto|taxi|uber|remis|manejando)\b/.test(t) ? 'auto' : /\b(colectivo|bondi|subte|tren)\b/.test(t) ? 'colectivo' : null
const chat = (tema) => intent('charla', { tema })

const MUSIC_WORDS = /\b(musica|cancion|canciones|tema|temazo|playlist|video)\b/
const VOLUME_WORDS = /\b(volumen|sonido|audio)\b/
const KNOWLEDGE = /^(que es|que son|que significa|quien es|quien fue|quienes son|quienes fueron|como se hace|como hago|como se|como funciona|cuando fue|cuando es|cuando nacio|cuando murio|por que|cual es|cuales son|cuanto mide|cuanto pesa|cuanto cuesta|cuanto sale|cuanto esta|cuanto es|cuantos|cuantas|de donde es|que paso)\b/

const REMEMBER_VERBS = /\b(acordate|acordame|recorda|recordate|guarda|guardate|memoriza|no te olvides)\b/
const NOTE_VERBS = /\b(anota|anotame|agrega|agregame|suma|sumame|apunta|apuntame|agenda|agendame|agendar)\b/
const REMIND_VERBS = /\b(recordame|recuerdame|recordarme|avisame|avisa|avises|despertame|haceme acordar)\b/
const AGENDA_WORDS = /\b(tengo|tenemos|hay|me toca|voy a|vamos a|es el|es la|cumple|cumpleanos|examen|prueba|parcial|turno|entrega|reunion|partido|clase|viaje|cita|dentista|medico)\b/
const STOP_NAMES = new Set(['yo', 'un', 'una', 'el', 'la', 'la hora', 'algo'])
const EVENT_LEAD = /^(me podes|me podrias|podes|podrias|es|son|haceme acordar|recordame|recorda|recuerdame|recordarme|acordate|acordame|avisame|avisa|avises|anota|anotame|agrega|agregame|suma|sumame|apunta|apuntame|agenda|agendame|agendar|despertame|guarda|guardate|memoriza|no te olvides|que|de|el|la|los|las|tengo|tenemos|hay|me toca|voy a|vamos a|para|y|en la lista|en mis pendientes|a la lista|a mis pendientes)\b\s*/
const EVENT_TAIL = /\s*\b(es|son|el|la|para|de|del|al|que|a|y|en la lista|a la lista|en mis pendientes|a mis pendientes|en pendientes)$/
// «agendá en el Google Calendar…»: Pixie lo anota en su agenda (al Calendar de Google no puede escribir)
const IN_CALENDAR = /\b(?:en|a|al) (?:el |mi |tu )?(?:google calendar|calendar|calendario(?: de google)?|agenda de google)\b/

function cleanEventText(s) {
  let out = s.trim()
  let prev
  do {
    prev = out
    out = out.replace(EVENT_LEAD, '').replace(EVENT_TAIL, '').trim()
  } while (out !== prev)
  return out
}

const RULES = [
  (t) => {
    const m = /^(?:crea|crear|armame|arma|inicia|iniciar) (?:un )?proyecto (?:llamado )?([a-z0-9._ -]+?) (?:en|dentro de) (.+)$/.exec(t)
    const parent = m?.[2]?.trim().replace(/^([a-z])\s+([\\/])/, '$1:$2')
    return m ? intent('work_create_project', { name: m[1].trim(), parent }) : null
  },
  (t) => {
    const m = /^(?:busca|buscame|consulta) (?:en )?(?:mis )?fuentes(?: de referencia)? (?:sobre |acerca de |: )(.+)$/.exec(t)
    return m ? intent('work_knowledge', { query: m[1].trim() }) : null
  },
  (t) => {
    const m = /^(?:busca|buscame|revisa|revisame|consulta) (?:en )?(?:la )?(?:documentacion|docs)(?: de (.+?))? (?:sobre |acerca de |: )?(.+)$/.exec(t)
    return m ? intent('work_docs', { ...(m[1] ? { project: m[1] } : {}), query: m[2].trim() }) : null
  },
  // Git del perfil Programador: solo operaciones incluidas en la lista cerrada de work/git.js
  (t) => {
    if (/^(git )?(status|estado de git|estado del repositorio)$/.test(t)) return intent('work_git', { operation: 'status' })
    if (/^(git )?diff$|^(muestra|mostrame|decime|ver) (el )?diff$/.test(t)) return intent('work_git', { operation: 'diff' })
    if (/^(git )?log$/.test(t)) return intent('work_git', { operation: 'log' })
    if (/^(git )?(branches|ramas|lista las ramas|lista de ramas)$/.test(t)) return intent('work_git', { operation: 'branches' })
    let m = /^(crea|crear|creame) (una )?rama (.+)$/.exec(t)
    if (m) return intent('work_git', { operation: 'create_branch', name: m[3] })
    m = /^(cambia|cambiar|cambiate|pasate) (a )?(la )?rama (.+)$/.exec(t)
    if (m) return intent('work_git', { operation: 'switch_branch', name: m[4] })
    m = /^(git )?add (.+)$/.exec(t)
    if (m) return intent('work_git', { operation: 'add', path: m[2] })
    m = /^(git )?commit(?: con mensaje)?(?: (.+))?$/.exec(t)
    if (m) return intent('work_git', { operation: 'commit', ...(m[2] ? { message: m[2] } : {}) })
    if (/^(git )?pull$/.test(t)) return intent('work_git', { operation: 'pull' })
    if (/^(git )?push$/.test(t)) return intent('work_git', { operation: 'push' })
    m = /^(?:busca|buscame|consulta|recomiendame) (?:papers?|publicaciones|investigaciones|estudios) (?:sobre |acerca de |de )(.+)$/.exec(t)
    if (m) return intent('work_papers', { operacion: 'buscar', tema: m[1].trim() })
    m = /^(?:guarda|anota) (?:la )?(?:lectura|publicacion|paper) (\d+)$/.exec(t)
    if (m) return intent('work_papers', { operacion: 'guardar', numero: Number(m[1]) })
    m = /^(?:guarda|anota) (?:que )?me interesa investigar (.+)$/.exec(t)
    if (m) return intent('work_papers', { operacion: 'guardar_interes', tema: m[1].trim() })
    return null
  },
  // Pixie misma: actualizarse, su versión y el informe de diagnóstico
  (t) =>
    /^(actualiza(te|r|la)?|actualizar (a )?(pixie|la app)|instala(r)? la (actualizacion|version nueva)|(busca(r)?|fijate si hay) (una |alguna )?(actualizacion(es)?|version nueva)|hay (una |alguna )?(actualizacion(es)?|version nueva))$/.test(t)
      ? intent('actualizar')
      : null,
  (t) => (/\b(que version (tenes|sos|es|estas usando|usas)|en que version estas|tu version|version de pixie)\b/.test(t) ? intent('version') : null),
  // "¿qué hay de nuevo?", "¿qué cambió en la actualización?", "novedades"
  (t) =>
    /^(que hay de nuevo|que tenes de nuevo|que (trae|tiene) de nuevo( la (version|actualizacion))?|novedades|(contame |decime )?(las )?novedades( de la (version|actualizacion))?|que (cambio|cambiaste|mejoraste|hay nuevo)( en la (ultima )?(version|actualizacion))?|que (trajo|trae|tiene) (la|tu) (ultima )?(version|actualizacion)( nueva)?|que (cosas )?nuevas (sabes hacer|haces|tenes))$/.test(t) ||
    /\b(que (trae|tiene|hay en|cambio en|trajo) (la|tu|esta) (ultima |nueva )?(version|actualizacion)( nueva)?)\b/.test(t)
      ? intent('novedades')
      : null,
  (t) =>
    /^(el |un )?(informe de )?diagnostico$|\b(informe de diagnostico|reporte de errores|informe de errores|copia(me)? el informe|(pasame|pasa|dame|mandame|manda|copiame|genera|generame|arma|armame|hace|haceme) (el |un )?(informe|diagnostico|reporte))\b/.test(t)
      ? intent('diagnostico')
      : null,
  // Cerrarla del todo ("pixie" se borra al normalizar: "cerrá Pixie" llega como "cerra")
  (t) =>
    /^(quiero |podes )?(cerra(te|r)?|cierra(te)?|apaga(te|r)?|sali(r)?( de)?|chau cerrate)( del todo| la app| la aplicacion| el programa| de)?$/.test(t)
      ? intent('cerrar_pixie')
      : null,
  // La clave de la IA: "¿cómo consigo la clave?", "ayudame a poner la IA"
  (t) =>
    (/\b(clave|api ?key|apikey)\b/.test(t) && /\b(consig|saco|sacar|pong|poner|ayud|activ|como|donde|entiendo|que es|necesito|no tengo)/.test(t)) ||
    /\b(pong|poner|activ|conect)\w* (la |tu |una )?(ia|inteligencia artificial|gemini)\b/.test(t)
      ? intent('clave_ia')
      : null,
  // "Revisá mi WhatsApp": no tiene acceso a los chats, y lo dice
  (t) =>
    (/\b(revisa|revisame|lee|leeme|lei|mira|fijate|chequea|abri)\b.*\b(whatsapp|mis chats|mis mensajes|mensajes nuevos)\b/.test(t) && !/\b(abri|abrir)\b(?!.*\b(chats?|mensajes)\b)/.test(t)) ||
    /^(tengo|me llegaron) (mensajes|whatsapps?)( nuevos)?( en whatsapp)?$/.test(t)
      ? intent('chats_privados')
      : null,
  // Mails de Gmail: "¿tengo mails nuevos?", "leeme el mail de la profe", "avisame de los mails"
  (t) => {
    const MAIL = '(?:mails?|correos?|e-?mails?|gmail)'
    const STOP = '(?:no me avises|deja de avisarme|no quiero que me avises|no me avises mas|no me avises nunca mas)'
    let m = new RegExp(`^${STOP}(?: mas)? (?:de |por )?(?:los |las )?${MAIL} (?:de|del|de la|que (?:me )?manda) (.+)$`).exec(t)
    if (m) return intent('mails', { accion: 'silenciar', de: m[1] })
    if (new RegExp(`^(?:${STOP}|apaga los avisos)(?: mas)? (?:de |por |cuando me llegan? )?(?:los |un |algun )?${MAIL}(?: nuevos?)?$`).test(t)) {
      return intent('mails', { accion: 'avisos', on: false })
    }
    if (new RegExp(`^(?:si,? )?(?:dale,? )?(?:avisame|aviseme|quiero que me avises|prende los avisos|avisarme)(?: cuando (?:me )?llegue?n?| de| por)? (?:los |un |algun |mis )?${MAIL}(?: nuevos?)?$`).test(t)) {
      return intent('mails', { accion: 'avisos', on: true })
    }
    m = new RegExp(`^(?:lee|leeme|leemelo|que dice|abri|abrime) (?:el )?(primer|primero|segundo|tercer|tercero|ultimo)(?: ${MAIL})?$`).exec(t)
    if (m) return intent('mails', { accion: 'leer', n: { primer: 1, primero: 1, segundo: 2, tercer: 3, tercero: 3, ultimo: -1 }[m[1]] })
    m = new RegExp(`^(?:lee|leeme|que dice|de que (?:se )?trata) (?:el|ese) ${MAIL} (?:de|del|de la|que (?:me )?mando) (.+)$`).exec(t)
    if (m) return intent('mails', { accion: 'leer', de: m[1] })
    if (/^(?:leemelo|leelo|leemela|leela)$/.test(t)) return intent('mails', { accion: 'leer', solo: true })
    if (new RegExp(`^(?:lee|leeme) (?:el|ese) ${MAIL}$`).test(t)) return intent('mails', { accion: 'leer' })
    if (
      new RegExp(`^(?:tengo|hay|me llego|me llegaron|llego|llegaron|tenes|cuantos)\\b.*\\b${MAIL}\\b`).test(t) ||
      new RegExp(`^(?:revisa|revisame|chequea|fijate|mira|fijate si tengo|mira si tengo)(?: si tengo| si hay| si me llego)? (?:mis |el |mi |los )?(?:nuevos )?${MAIL}(?: nuevos?)?$`).test(t) ||
      new RegExp(`\\b${MAIL} (?:sin leer|nuevos?)$`).test(t)
    ) {
      return /\b(mand|escrib|envi|respond)/.test(t) ? null : intent('mails', { accion: 'revisar' })
    }
    return null
  },
  // Mapas: "mi casa queda en …", "¿cómo llego al Obelisco en colectivo?", "¿dónde para el 60?"
  (t) => {
    let m = /^(?:mi casa (?:queda|esta) en|mi direccion es|vivo en la calle|guarda(?:te)? que mi casa (?:queda|esta) en|anota que mi casa (?:queda|esta) en)\s+(.+)$/.exec(t)
    if (m) return intent('mi_casa', { direccion: m[1] })
    if (/^(?:donde queda mi casa|cual es mi direccion|sabes donde vivo|donde vivo)$/.test(t)) return intent('mi_casa')
    m = /^(?:donde (?:viene|esta|anda|para|pasa)|por donde pasa|cuando (?:pasa|viene|llega)|cuanto (?:le )?falta (?:para|al)|por donde viene|a cuanto esta)\s+(?:el |la )?(?:colectivo |bondi |linea )?(\d{1,3}[a-z]?)$/.exec(t)
    if (m) return intent('colectivo', { linea: m[1] })
    m = /^(?:como (?:llego|voy|hago para ir|hago para llegar|se llega)|llevame|indicaciones para (?:ir|llegar)|cuanto (?:tardo|tardaria|se tarda|me tardo)(?: en (?:llegar|ir))?(?: (?:caminando|a pie|en bici|en auto|en colectivo))?)\s+(?:a la |al |a |hasta la |hasta el |hasta )?(.+)$/.exec(t)
    if (!m) return null
    const modo = modeOf(t)
    const destino = m[1].replace(/\s+(?:en|a)\s+(?:colectivo|bondi|subte|tren|auto|bici|bicicleta|pie|taxi|uber|remis)$|\s+caminando$/, '').trim()
    return destino ? intent('como_llego', { destino, ...(modo ? { modo } : {}) }) : null
  },
  // ── Usar las apps ──
  // "escribí hola, ¿cómo estás?" (el texto exacto, con tildes y signos, lo recupera index.js del original)
  (t) => {
    const m = /^(?:escribi|escribe|escribir|escribime|tipea|tipear|tipeame|pone que diga|escribi que dice)\s+(?:esto\s+|lo siguiente\s+|que diga\s+|aca\s+)?(.+)$/.exec(t)
    // "escribí un mail a la profe" no es escribir eso tal cual: lo resuelve la IA (abrir el mail, redactarlo)
    if (!m || /\bwhatsapp\b/.test(t) || /^(un|una|el|la) (mail|correo|mensaje|carta|nota|email)\b/.test(m[1])) return null
    return intent('escribir', { texto: m[1] })
  },
  // Lo de todos los días: "guardá", "copiá", "nueva pestaña", "recargá la página", "poné en negrita"
  (t) => {
    const SHORTCUTS = [
      [/^(guarda|guardalo|guardala|guardame|guardar|guarda el archivo|guarda los cambios|guarda esto)$/, 'guardar'],
      [/^(copia|copialo|copiala|copiar|copia esto)$/, 'copiar'],
      [/^(pega|pegalo|pegala|pegar|pega aca|pega esto)$/, 'pegar'],
      [/^(corta|cortalo|cortala|cortar)$/, 'cortar'],
      [/^(deshace|deshacelo|deshacer|volve atras lo que hice|deshace lo ultimo|control z)$/, 'deshacer'],
      [/^(rehace|rehacelo|rehacer)$/, 'rehacer'],
      [/^(selecciona|seleccionar|marca) todo$/, 'seleccionar todo'],
      [/^(imprimi|imprimilo|imprimila|imprimir)( esto| el archivo| la pagina)?$/, 'imprimir'],
      [/^(busca|buscar) en (la|esta) pagina$/, 'buscar en la pagina'],
      [/^((abri|abrime|abrir) (una )?(nueva )?pestana( nueva)?|nueva pestana|pestana nueva)$/, 'nueva pestaña'],
      [/^(cerra|cerrar|cerrame) (la |esta )?pestana$/, 'cerrar pestaña'],
      [/^(volve a abrir|reabri|recupera) (la )?pestana( que cerre)?$/, 'reabrir pestaña'],
      [/^(siguiente pestana|pasa a la (otra|siguiente) pestana|la otra pestana)$/, 'siguiente pestaña'],
      [/^(pestana anterior|volve a la pestana anterior)$/, 'pestaña anterior'],
      [/^((recarga|recargar|actualiza|actualizar|refresca|refrescar) (la |esta )?pagina|recargala|f5)$/, 'recargar'],
      [/^((volve|anda|ir) (para |pa )?atras|pagina anterior)$/, 'atras'],
      [/^((anda|ir) (para |pa )?adelante|pagina siguiente)$/, 'adelante'],
      [/^((pone(lo|la)?|ponelo|ponela|pasalo|pasala|hacelo|hacela) en negrita|negrita)$/, 'negrita'],
      [/^((pone(lo|la)?|ponelo|ponela|pasalo|pasala|hacelo|hacela) en cursiva|cursiva)$/, 'cursiva'],
      [/^(subraya|subrayalo|subrayala|subrayar|subrayado)$/, 'subrayado'],
      [/^((agranda|acerca|aumenta) (la letra|el zoom)|acerca(r)?|zoom)$/, 'acercar'],
      [/^((achica|aleja|disminui) (la letra|el zoom)|aleja(r)?)$/, 'alejar'],
      [/^(mostra(me)? el escritorio|anda al escritorio|escritorio)$/, 'mostrar escritorio'],
      [/^(recorta(r)? (la )?pantalla|captura de pantalla|saca(me)? una captura)$/, 'recortar pantalla'],
      [/^(mandalo|mandala|envialo|enviala|dale enter|dale a enter|apreta enter|enter)$/, 'enter']
    ]
    for (const [re, accion] of SHORTCUTS) if (re.test(t)) return intent('atajo', { accion })
    return null
  },
  // "tocá el botón Enviar", "hacé clic en Archivo", "clic en Nuevo documento"
  (t) => {
    const m =
      /^(?:toca|toque|apreta|presiona|pulsa|cliquea|clickea|selecciona)\s+(?:en\s+|sobre\s+)?(?:el |la )?(?:boton|botoncito|opcion|pestana|link|enlace|menu|icono)\s+(.+)$/.exec(t) ||
      /^(?:hace|dale|da|haceme)\s+(?:un\s+)?(?:clic|click|doble clic)\s+(?:en|sobre|a)\s+(?:el |la )?(.+)$/.exec(t) ||
      /^(?:clic|click|cliquea|clickea|toca)\s+(?:en|sobre)\s+(?:el |la )?(.+)$/.exec(t)
    return m ? intent('clic', { objetivo: m[1] }) : null
  },
  // "apretá control S", "apretá enter", "presioná alt tab dos veces"
  (t) => {
    const m = /^(?:apreta|aprieta|presiona|pulsa|toca|dale a)\s+(?:la tecla |las teclas |el atajo )?(.+?)(?:\s+(dos|tres|cuatro|cinco|\d+) veces)?$/.exec(t)
    if (!m || !parseCombo(m[1])) return null
    const veces = { dos: 2, tres: 3, cuatro: 4, cinco: 5 }[m[2]] ?? (m[2] ? Number(m[2]) : undefined)
    return intent('teclas', { teclas: m[1], ...(veces ? { veces } : {}) })
  },
  // "bajá la página", "seguí bajando", "subí un poco"
  (t) => {
    if (/^(baja|bajame|anda para abajo|scrollea|scroll|scrollea para abajo|segui bajando|mas abajo|baja un poco|baja mas)( la pagina| un poco| mucho| todo)?$/.test(t) && !/^baja$/.test(t)) {
      return intent('desplazar', { direccion: 'abajo', ...(/mucho|todo/.test(t) ? { cantidad: 15 } : {}) })
    }
    if (/^(subi|subime|anda para arriba|scrollea para arriba|mas arriba|subi un poco|volve arriba)( la pagina| un poco| mucho| todo)?$/.test(t) && !/^subi$/.test(t)) {
      return intent('desplazar', { direccion: 'arriba', ...(/mucho|todo/.test(t) ? { cantidad: 15 } : {}) })
    }
    return null
  },
  // Ventanas: "maximizá", "minimizá esta ventana", "poné la ventana a la izquierda"
  (t) => {
    if (/^(maximiza|maximizala|maximizar|agranda la ventana|ventana grande)( la ventana| esta ventana)?$/.test(t)) return intent('ventana', { accion: 'maximizar' })
    if (/^(minimiza|minimizala|minimizar|achica la ventana|esconde la ventana)( la ventana| esta ventana)?$/.test(t)) return intent('ventana', { accion: 'minimizar' })
    const side = /^(?:pone|pone(?:la|lo)|move|mova|manda(?:la)?)\s+(?:la ventana |esta ventana |esto )?a la (izquierda|derecha)$/.exec(t)
    if (side) return intent('ventana', { accion: side[1] })
    if (/^(cerra|cerrar) (la |esta )?ventana$/.test(t)) return intent('ventana', { accion: 'cerrar' })
    return null
  },
  // "cambiá a Word", "pasá a Chrome", "traeme WhatsApp"
  (t) => {
    const m = /^(?:cambia a|cambiate a|pasa a|pasate a|volve a|traeme|trae)\s+(?:el |la )?(.+)$/.exec(t)
    return m && !/^(abrir|la pestana|atras)/.test(m[1]) ? intent('ir_a', { app: m[1] }) : null
  },
  (t) => (/\b(que (botones|opciones) (hay|tiene|ves)|que puedo tocar|que se puede tocar|que hay para tocar)\b/.test(t) ? intent('ver_elementos') : null),

  // Noticias: "abrí la segunda", "más noticias", "¿qué noticias hay?", "noticias de TN", "noticias de deportes"
  (t) => {
    const m =
      /^(?:abri|abrime|abrir|mostrame)(?: la| el)? (primera|primero|segunda|segundo|tercera|tercero|ultima|1|2|3)(?: noticia| nota)?$/.exec(t) ||
      /^(?:abri|abrime|abrir|mostrame) (?:la|esa) (noticia|nota)$/.exec(t)
    if (!m) return null
    const n = { primera: 1, primero: 1, 1: 1, segunda: 2, segundo: 2, 2: 2, tercera: 3, tercero: 3, 3: 3, ultima: -1 }[m[1]] ?? 1
    return intent('abrir_noticia', { n })
  },
  (t) => {
    if (/^(dame |conta(me)? |deci(me)? )?(mas|otras) noticias$|^segui con las noticias$/.test(t)) return intent('noticias', { mas: true })
    if (!/\b(noticias|titulares|ultimo momento|que (paso|esta pasando) (hoy|en el pais|en el mundo|en argentina)|que dice (infobae|tn))\b/.test(t)) return null
    const fuente = /\binfobae\b/.test(t) ? 'infobae' : /\b(tn|todo noticias)\b/.test(t) ? 'tn' : null
    const about = /\b(?:noticias|titulares)\s+(?:de|del|de la|de los|sobre|con)\s+(.+)$/.exec(t)
    const tema = about?.[1]
      .replace(/\b(infobae|tn|todo noticias|hoy|ahora|ayer|ultimo momento|hay)\b/g, ' ')
      .replace(/^\s*(el|la|los|las)\s+/, '')
      .replace(/\s+/g, ' ')
      .trim()
    return intent('noticias', { ...(fuente ? { fuente } : {}), ...(tema ? { tema } : {}) })
  },
  // Llamarla con la voz: "¿cómo te llamo con la voz?", "quiero enseñarte mi voz"
  (t) =>
    /\b(palabra magica|(llamarte|te llamo|llamar(te)?) (con|por) (la )?voz|llamarte hablando|(aprende(r)?|ensenarte|grabar) mi voz|que me escuches (siempre|sin tocar))\b/.test(t)
      ? intent('palabra_magica')
      : null,
  // Sus ajustes (los de Windows siguen yendo a la Configuración de Windows).
  // "pixie" se borra al normalizar: "configuración de Pixie" llega como "configuracion de"
  (t) =>
    !/\bwindows\b/.test(t) &&
    /\b(tus ajustes|ajustes de pixie|tu configuracion|configuracion de pixie|configurarte|personalizarte|tus preferencias|panel de (personalizacion|ajustes))\b|^(abri |abrir |mostrame )?(los |tus )?ajustes$|\b(ajustes|configuracion) de$/.test(t)
      ? intent('ajustes')
      : null,
  // El atajo para llamarla: "cambiá el atajo a Ctrl+Alt+P", "¿cuál es tu atajo?"
  (t) => {
    const m = /^(cambia(r)?|pone(r)?|usa(r)?|configura(r)?|quiero) (el |tu |mi )?atajo (a|en|por|para que sea|que sea) (?<atajo>.+)$/.exec(t)
    if (m) return intent('cambiar_atajo', { atajo: m.groups.atajo })
    return /\b(cual es (el|tu) atajo|que atajo (tenes|uso|usas)|con que (atajo|teclas) te (llamo|abro))\b/.test(t) ? intent('cambiar_atajo', {}) : null
  },
  // Mirar la pantalla: "¿qué ves en mi pantalla?", "ayudame con esto", "explicame este error"
  (t) => {
    const screen =
      /\b(que ves|que hay|mira|lee|lees|lei|leeme|analiza|revisa|fijate)\b.*\b(pantalla|esto)\b/.test(t) ||
      /\b(ayudame|explicame|resolveme|que significa|que dice)\b.*\b(esto|aca|este (error|ejercicio|codigo|problema|mensaje)|lo que (tengo|estoy viendo|hay) en (la )?pantalla)\b/.test(t) ||
      /^que (es|dice) (esto|aca)$/.test(t)
    return screen ? intent('ver_pantalla', { pregunta: t }) : null
  },
  // WhatsApp a tu celular: "mandame por whatsapp que compre pan"
  (t) => {
    if (!/\bwhatsapp\b|\bmensaje al celu(lar)?\b/.test(t)) return null
    if (!/\b(manda|mandame|mandar|mandarme|envia|enviame|enviar|pasame|proba|probar|escribime)\b/.test(t)) return null
    const texto = t
      .replace(/\b(manda|mandame|mandar|mandarme|envia|enviame|enviar|pasame|proba|probar|escribime)\b/g, ' ')
      .replace(/\b(por|al|un|una|el|mi)?\s*(whatsapp|mensaje al celu(lar)?|celu(lar)?)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^((que|diciendo|con|de)\s+)+/, '')
    return intent('whatsapp', { texto })
  },


  // Configuración
  (t) => {
    const m = t.match(/^(?:mi ciudad es|estoy en|vivo en|soy de|cambia(?:r)? (?:la )?ciudad a|usa la ciudad)\s+(.+)$/)
    return m ? intent('configurar_ciudad', { ciudad: m[1] }) : null
  },

  // Memoria: tu nombre y lo que le contás
  (t) => {
    const m = t.match(/^(?:me llamo|mi nombre es|llamame|decime)\s+([a-zñ]+(?: [a-zñ]+)?)$/)
    return m && !STOP_NAMES.has(m[1]) ? intent('guardar_nombre', { nombre: m[1] }) : null
  },
  (t) => (/\b(como me llamo|sabes (como me llamo|mi nombre)|quien soy|cual es mi nombre)\b/.test(t) ? intent('quien_soy') : null),
  // Las charlas: «¿de qué hablamos ayer?», «¿te acordás de lo que te conté del viaje?»
  (t) => {
    if (/\b(olvidate|olvida|borra|borrame)\b.*\b(lo que hablamos|nuestras charlas|las charlas|lo que te dije|lo que charlamos)\b/.test(t)) return intent('olvidar_charlas')
    const day = /\b(de )?que (hablamos|charlamos|te conte|te dije)\b.*\b(hoy|ayer|anteayer|el (lunes|martes|miercoles|jueves|viernes|sabado|domingo))\b/.exec(t)
    if (day) return intent('recordar_charla', { dia: day[3] })
    const about = /\b(te acordas|te acordas de|recordas|que te (conte|dije)|que hablamos|lo que (te conte|te dije|hablamos))\b.*\b(?:de|del|de la|sobre|acerca de)\s+(?<tema>.+)$/.exec(t)
    const tema = about?.groups.tema
    if (tema && !/^(mi|mis)?\s*(nombre)$/.test(tema)) return intent('recordar_charla', { buscar: tema.replace(/^(el|la|los|las|mi|mis)\s+/, '') })
    return null
  },
  (t) => (/\b(que sabes de mi|que sabes sobre mi|que te acordas|que recordas|que te conte|que tenes guardado)\b/.test(t) ? intent('ver_datos') : null),
  (t) => {
    const m = t.match(/^(?:olvidate|olvida|olvidar)\s+(?:de\s+)?(?:que\s+)?(.+)$/)
    if (!m) return null
    return /^(todo|todo lo que sabes)$/.test(m[1]) ? intent('olvidar_todo') : intent('olvidar', { buscar: m[1] })
  },

  // Cuánto habla por su cuenta: «hablá menos», «sos muy molesta», «hablá más» (no «hablá más fuerte»: eso es la voz)
  (t) =>
    /\b(habla(s)? menos|no (me )?hables tanto|deja de hablar tanto|hablas (mucho|demasiado)|menos charla|sos (muy |re |medio |un poco )?(molest[ao]|pesad[ao]|dens[ao]|insoportable)|me (molestas|tenes (podrid[ao]|hart[ao]|cansad[ao])))\b/.test(t)
      ? intent('cuanto_hablo', { cambio: 'menos' })
      : null,
  (t) =>
    /\b(habla(me)? mas|charla(me)? mas|quiero que hables mas|saca(me)? mas charla)\b/.test(t) && !/\bmas (fuerte|alto|bajo|despacio|lento|rapido|claro)\b/.test(t)
      ? intent('cuanto_hablo', { cambio: 'mas' })
      : null,

  // No molestar («hasta mañana»: hasta las 8 de la mañana que viene)
  (t) => {
    if (!/\b(no (me )?molestes|modo no molestar|no hables|silencio por|dejame tranquil[oa]|dejame concentrar)\b/.test(t)) return null
    if (/\bhasta (manana|el otro dia)\b/.test(t)) return intent('no_molestar', { minutos: 'manana' })
    const d = parseDuration(t)
    return intent('no_molestar', { minutos: d ? Math.round(d.seconds / 60) : 60 })
  },
  (t) => (/\b(ya (podes )?hablar|desactiva(r)? (el )?no molestar|volve a hablar|ya (podes )?molestar)\b/.test(t) ? intent('molestar') : null),

  // Salud y respaldo
  (t) => {
    if (!/\b(tome|acabo de tomar|me tome)\b.*\b(agua|vasos?|botellas?)\b/.test(t)) return null
    if (/\b(recorda|recordame|avisame|acordame)\b/.test(t)) return null
    const n = t.match(/\b(un|una|dos|tres|cuatro|cinco|\d+)\s+(vasos?|botellas?)\b/)
    const count = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 }
    return intent('registrar_agua', { vasos: n ? (count[n[1]] ?? parseInt(n[1], 10)) : 1 })
  },
  (t) => (/^(ya )?(me estire|estire|hice (la |una )?pausa|me levante un rato|camine un poco)$/.test(t) ? intent('registrar_pausa') : null),
  (t) => (/\b(cuanta agua (tome|llevo|van)|cuantos vasos|como vengo con (la salud|el agua)|registro de salud|como esta mi salud)\b/.test(t) ? intent('ver_salud') : null),
  (t) => (/\b(hace(me)? (un )?respaldo|respalda(r|me|te)?|backup|guarda(r)? una copia)\b/.test(t) ? intent('respaldar') : null),

  // Pendientes
  (t) => (/^(vacia|limpia)\b.*\b(lista|pendientes)\b|^(borra|borrame|elimina)\b.*\b(todos los pendientes|toda la lista)\b/.test(t) ? intent('limpiar_pendientes') : null),
  (t) => {
    const m = t.match(/^(?:tacha|tachame|borra|saca|elimina|completa|marca)\s+(?:el |la |lo )?(?:pendiente |numero |nro )?(\d{1,2})$/)
    return m ? intent('completar_pendiente', { numero: parseInt(m[1], 10) }) : null
  },
  (t) => {
    const m =
      t.match(/^(?:tacha|tachame|completa|marca como hech[oa]|marca)\s+(.+)$/) ||
      t.match(/^(?:borra|saca|elimina)\s+(.+?)\s+de (?:la lista|pendientes|mis pendientes|mis tareas)$/) ||
      t.match(/^ya ((?:hice|termine|complete|compre|llame|entregue|estudie|lave|limpie|arregle|mande|pague|saque|busque|lei|ordene|cocine|escribi|hable)\b.*)$/)
    return m ? intent('completar_pendiente', { buscar: m[1] }) : null
  },
  (t) => {
    if (!/\blinkedin\b/.test(t) || !/\b(invitaciones?|solicitudes?)(?: de conexion)?\b/.test(t)) return null
    return /\b(revisa|revisame|mira|fijate|mostra|mostrame|decime|contame|tengo|ver|consulta|busca)\b/.test(t)
      ? intent('linkedin_invitations')
      : null
  },
  // Classroom (con la extensión): "¿qué tengo en Classroom?", "revisá Classroom", "conectá Classroom"
  // (conectarla o instalar la extensión es otra cosa: te lleva a Ajustes)
  (t) => {
    if (!/\bclassroom\b/.test(t) || /^(abri|abrir|abrime|entra a|anda a)\b/.test(t)) return null
    if (/\b(conecta|conectar|conectame|conecto|vincula|vincular|vinculo|instala|instalar|instalo|configura|configurar|extension)\b/.test(t)) return intent('conectar_calendario')
    return intent('classroom')
  },
  // Calendarios de afuera: "conectá mi Google Calendar"; y las entregas
  (t) =>
    /\b(conecta|conectar|conectame|suma|sumar|sumame|agrega|agregar|agregame|vincula|vincular|pone|poner|poneme)\b.*\b(calendario|google calendar|calendar|classroom|agenda de google)\b/.test(t)
      ? intent('conectar_calendario')
      : null,
  (t) => (/\b(que tengo que entregar|mis entregas|las entregas|que entregas|tareas de classroom|tareas del classroom)\b/.test(t) ? intent('ver_agenda', { dias: 14, entregas: true }) : null),
  (t) => (/\b(que tengo pendiente|mis pendientes|los pendientes|pendientes|mis tareas|lista de tareas|que me falta hacer|que me falta|mi lista)\b/.test(t) ? intent('ver_pendientes') : null),

  // Agenda: consultar
  (t, ctx) => {
    if (!/\b(que tengo|tengo algo|que hay|mi agenda|la agenda|que eventos|proximos eventos|que me toca)\b/.test(t)) return null
    // «recordame mañana a las 8 que tengo que llevar el TP» es para anotar, no para mirar la agenda
    if (/^(?:y |che |pixie )?(recordame|recuerdame|recordarme|avisame|avisa|acordame|acordate|anotame|anota|agendame|agenda|haceme acordar|despertame)\b/.test(t)) return null
    const when = parseWhen(t, ctx.now)
    if (when) return intent('ver_agenda', { dia: when.date.toISOString() })
    return intent('ver_agenda', { dias: 7 })
  },
  // «¿cuál es mi racha?»: los días seguidos estudiando (antes de buscar en lo que sabe de vos)
  (t) => (/\bmi racha\b|\bracha de estudio\b|\bcuantos dias seguidos (llevo|estudie|vengo)\b/.test(t) ? intent('estudio_resumen', { periodo: 'racha' }) : null),
  (t) => {
    const m =
      t.match(/^(?:cuando (?:es|era|tengo|tenia|cae|son)|para cuando es|que dia (?:es|era|tengo|cae))\s+(.+)$/) ||
      t.match(/^((?:cual|cuales|que|como se llama|como se llaman|donde)\b.*\b(?:mi|mis)\b.*)$/)
    if (!m || /^(hoy|manana|pasado manana)$/.test(m[1])) return null
    return intent('consultar_memoria', { buscar: m[1] })
  },

  // Agenda, pendientes y datos: guardar
  (t, ctx) => {
    const remember = REMEMBER_VERBS.test(t)
    const note = NOTE_VERBS.test(t)
    const remind = REMIND_VERBS.test(t)
    const when = parseDuration(t) ? null : parseWhen(t, ctx.now)
    if (when && (remember || note || remind || AGENDA_WORDS.test(t))) {
      const rest = withoutSpans(t, when.spans)
      const calendar = IN_CALENDAR.test(rest)
      const texto = cleanEventText(rest.replace(IN_CALENDAR, ' ').replace(/\s+/g, ' '))
      const it = intent('agendar', { texto, cuando: when.date.toISOString(), conHora: when.hasTime, ...(calendar ? { calendario: true } : {}) })
      // Lo pediste con un verbo («recordame», «agendá»): es un pedido seguro aunque la frase sea larga
      if (remember || note || remind) it.pedido = true
      return it
    }
    if (parseDuration(t)) return null // "recordame en 10 minutos…" es un timer
    if (note || remind) return intent('agregar_pendiente', { texto: cleanEventText(t) })
    if (remember) {
      const rest = t.replace(/^.*?\b(?:acordate|acordame|recorda|recordate|guarda|guardate|memoriza|no te olvides)\b\s*/, '')
      if (/^de\s/.test(rest)) return intent('agregar_pendiente', { texto: cleanEventText(rest) })
      return intent('recordar_dato', { texto: rest.replace(/^que\s+/, '') })
    }
    return null
  },

  // Cuentas
  (t) => {
    const withPrefix = t.match(/^(?:cuanto es|cuanto da|calcula(?:me)?|calcular|resolve(?:me)?|hace(?:me)? la cuenta)\s+(.+)$/)
    const expr = toExpression(withPrefix ? withPrefix[1] : t)
    return expr ? intent('calcular', { expresion: expr }) : null
  },

  // Modo Pomodoro: «armá un pomodoro», «quiero estudiar química 2 horas», «pausá el pomodoro», «tomame un mini test»
  (t) => {
    if (/\b(pausa|pausar|pausalo|frena|frenar|para|parar|deten)\b.*\bpomodoro\b/.test(t)) return intent('pomodoro', { accion: 'pausar' })
    if (/\b(segui|seguir|continua|continuar|reanuda|reanudar|despausa)\b.*\bpomodoro\b/.test(t)) return intent('pomodoro', { accion: 'seguir' })
    if (/\b(salta|saltar|saltea|saltear|saltate|pasa|pasar)\b.*\b(descanso|bloque)\b/.test(t)) return intent('pomodoro', { accion: 'saltar' })
    if (
      /\b(termina|terminar|cancela|cancelar|corta|cortar|basta|deja|dejar|apaga|apagar|cerra|sali|salir)\b.*\bpomodoro\b|^(basta de estudiar|termine de estudiar|ya termine de estudiar)$/.test(t) ||
      /\b(termina|terminar|termino|terminamos|corta|cortar|corto|cortamos|basta|listo|suficiente|dejamos|dejo|cerramos)\b.*\bpor hoy\b|^por hoy (es suficiente|alcanza|basta|listo)$/.test(t)
    ) {
      return intent('pomodoro', { accion: 'terminar' })
    }
    if (/\b(cuanto (falta|queda)|en que bloque (estoy|voy)|como voy)\b.*\b(bloque|descanso|pomodoro)\b|^en que bloque (estoy|voy)$/.test(t)) return intent('pomodoro', { accion: 'estado' })
    if (/\b(mini ?test|tomame (un |una )?(test|prueba|examen|preguntas)|hace(me)? (un |una )?(test|prueba) de repaso|preguntame (sobre|de) lo que (estudie|estoy estudiando))\b|^dale,? tomame$/.test(t)) {
      return intent('mini_test')
    }
    const kind = taskTypeFrom(t)
    const taskParam = kind ? { tipo: kind } : {}
    if (/\b(tecnicas?|metodos?|metodologias?) de estudio\b|\bcomo (puedo )?estudiar mejor\b|\bque (metodo|tecnica) (me conviene|uso|es mejor)\b|^como (estudio|hago) para (memorizar|aprender|resolver|leer)\b/.test(t)) {
      return intent('tecnicas_estudio', { ...subjectParam(t), ...taskParam })
    }
    // El seguimiento de estudio
    if (/\b(seguimiento|tracker|tracking|registro|historial) (de|del) (estudio|pomodoro)\b|\bmi (seguimiento|tracker)\b|^(abri|mostrame|mostra|ver) mi estudio$/.test(t)) return intent('ver_seguimiento')
    if (/\bcuanto (estudie|llevo estudiado|estudiamos|estudio)\b|\bcuantos (ciclos|pomodoros) (hice|llevo)\b/.test(t)) {
      return intent('estudio_resumen', { periodo: /\bsemana\b/.test(t) ? 'semana' : /\bmes\b/.test(t) ? 'mes' : 'hoy' })
    }
    // El temario: «los temas de biología son: célula, mitosis y meiosis», «¿qué temas me faltan?»
    const syllabus = /^(?:mis |los )?temas(?: (?:de|del temario de) ([a-zñ ]{3,30}?))? (?:son|del temario son|que tengo que estudiar son|para la prueba son) (.+)$/.exec(t)
    if (syllabus) return intent('temario', { temas: syllabus[2], ...(syllabus[1] ? { materia: syllabus[1] } : {}) })
    if (/\bque temas (me faltan|vi|ya vi|llevo|quedan)\b|\bcomo voy con (el|mi) temario\b|\b(mi|el) temario\b/.test(t)) return intent('temario')
    if (/^(y )?que me (perdi|paso)\b|\bque me perdi\b|\bque avisos (me guardaste|tenes)\b/.test(t)) return intent('que_me_perdi')
    const asks = /\bpomodoro\b|\bmodo (estudio|pomodoro)\b|\bplan de estudio\b|^(quiero|necesito|vamos a|voy a) estudiar\b|\bayudame a estudiar\b|\barmame un plan\b|\b(horas?|minutos?|media) (libres? )?para estudiar\b/.test(t) && !/\bpor hoy\b/.test(t)
    if (!asks) return null
    const subject = subjectParam(t).materia ?? subjectIn(t)
    const params = { ...(subject ? { materia: subject } : {}), ...(studyMinutes(t) ? { minutos: studyMinutes(t) } : {}), ...taskParam }
    // «arrancá un pomodoro»: lo empieza ya; «armá un pomodoro», «quiero estudiar 2 horas»: muestra el plan
    if (/^(arranca|arrancame|empeza|empezar|inicia|iniciar|pone|poneme|activa|activar|dale con)\b/.test(t)) return intent('pomodoro', { accion: 'empezar', ...params })
    return intent('pomodoro', { accion: 'plan', ...params })
  },
  (t) => (/\b(pausa|pausar|pausalo|frena|para|segui|seguir|continua|reanuda)\b.*\b(timer|temporizador|cronometro)\b/.test(t) ? intent('pausar_timer') : null),
  // Timers
  (t) => {
    const timerWord = /\b(timers?|temporizador(es)?|alarmas?|pomodoro|recordatorios?|cronometro)\b/.test(t)
    const stopAtStart = /^(cancela|cancelar|cancelame|borra|borrar|para|parar|frena|frenar|deten|detene|apaga|apagar|saca|sacar|elimina|eliminar|quita|quitar)\b/.test(t)
    const cancelAnywhere = /\b(cancela|cancelar|cancelame|borra|borrar|elimina|eliminar)\b/.test(t)
    return timerWord && (stopAtStart || cancelAnywhere) ? intent('cancelar_timers') : null
  },
  (t) => (/\b(cuanto (falta|queda)|cuanto tiempo (falta|queda)|timers? activos?|que timers?|mis timers?)\b/.test(t) ? intent('ver_timers') : null),
  (t) => {
    const d = parseDuration(t)
    if (TIMER_WORDS.test(t)) {
      if (!d) return /\b(timer|temporizador|alarma|cronometro)\b/.test(t) ? intent('crear_timer') : null
      const etiqueta = timerLabel(t, d)
      return intent('crear_timer', etiqueta ? { segundos: d.seconds, etiqueta } : { segundos: d.seconds })
    }
    // Solo una duración: "5 minutos", "en media hora"
    if (d && !cleanLabel(t.slice(0, d.start)) && !cleanLabel(t.slice(d.end))) return { ...intent('crear_timer', { segundos: d.seconds }), bare: true }
    return null
  },

  // Hora, fecha y clima
  (t) => (/\b(que dia|que fecha|fecha de hoy|dia es hoy|dia de hoy|a que estamos|en que mes)\b/.test(t) ? intent('decir_hora', { fecha: true }) : null),
  (t) => (/\b(que hora|hora es|la hora|tenes hora|hora)\b/.test(t) ? intent('decir_hora') : null),
  (t) => {
    const m = t.match(/\b(?:clima|tiempo|temperatura|pronostico)\s+(?:en|de|para)\s+(.+)$/)
    return m ? intent('clima', { ciudad: m[1] }) : null
  },
  (t) => (/\b(clima|tiempo hace|que tiempo|el tiempo|temperatura|llueve|llover|lluvia|frio|calor|pronostico|paraguas|abrigo|campera|nublado|soleado|como esta el dia)\b/.test(t) ? intent('clima') : null),

  // Jugar al Pong ("quiero jugar Minecraft" abre la app, no el Pong)
  (t, ctx) => {
    const wantsGame = /\b(pong|juguemos|jugamos|jugar con vos|jugar un rato|jugar a algo|jueguito|revancha|un partido)\b/.test(t) || /^(quiero )?jugar$/.test(t)
    if (!wantsGame) return null
    const e = /\bpong\b/.test(t) ? null : findEntity(t, ctx.index)
    return e && e.dist === undefined ? null : intent('jugar')
  },

  (t) => (/\b(estado de la ia|tenes (la )?ia|estas (usando|con) (la )?ia|que ia (usas|tenes)|la ia (anda|funciona|esta activada))\b/.test(t) ? intent('estado_ia') : null),

  // Saludos y charla
  (t) => (/^(buen dia|buenos dias|buenas tardes|buenas noches)\b/.test(t) ? intent('buen_dia') : null),
  (t) => (/\b(quien sos|quien eres|que sos|que eres|como te llamas|tu nombre|presentate|quien te (hizo|creo|programo)|cuantos anos tenes|que edad tenes)\b/.test(t) ? chat('quien_sos') : null),
  (t) => (/\b(chistes?|algo gracioso|hace(me)? reir)\b/.test(t) ? chat('chiste') : null),
  (t) => (/\b(dato curioso|algo interesante|sabias que|contame algo)\b/.test(t) ? chat('dato') : null),
  (t) => (/\b(te quiero|te amo|te re quiero|sos (el |la |un |una )?(mejor|genio|crack|capo|groso|grosa|lindo|linda|hermoso|tierno|tierna)|(que|muy) (lindo|linda|tierno|tierna))\b/.test(t) ? chat('carino') : null),
  (t) => (/^(callate|silencio pixie|shh+)$/.test(t) ? chat('callate') : null),
  (t) => (/\b(tonto|tonta|boludo|boluda|inutil|idiota|estupido|estupida|pelotudo|basura|sos malo|sos feo|sos fea|te odio)\b/.test(t) ? chat('insulto') : null),
  (t) => (/\b(aburrido|aburrida|me aburro|no se que hacer)\b/.test(t) ? chat('aburrido') : null),
  (t) => (/\b(estoy triste|me siento mal|estoy mal|estoy cansad[oa]|que bajon|tuve un mal dia)\b/.test(t) ? chat('animo') : null),
  (t) => (/\b(tengo que estudiar|voy a estudiar|a estudiar|modo estudio|me pongo a estudiar|tengo tarea)\b/.test(t) ? chat('estudiar') : null),
  (t) => (/\b(como estas|como andas|como te va|todo bien|como te sentis|que tal)\b/.test(t) ? chat('como_estas') : null),
  (t) => (/^(hola|holis|hey|ey|buenas|que onda|como va)$/.test(t) ? intent('saludo') : null),
  (t) => (/^(ahora no|no ahora|no gracias|despues|mas tarde|otro dia|otro rato|en otro momento|paso)$/.test(t) ? chat('ahora_no') : null),
  (t) => (/^((ja|je|ji|js|aj){2,}[a-z]*|lol|xd+|me mori|me muero( de risa)?|que gracioso|que buen chiste)$/.test(t) ? chat('risa') : null),
  (t) => (/\b(gracias|genial|buenisimo|joya|excelente|perfecto|de diez|barbaro|espectacular)\b/.test(t) ? intent('gracias') : null),
  (t) => (/\b(ayuda|ayudame|que (sabes |haces )?hacer|que haces|comandos|opciones)\b/.test(t) ? intent('ayuda') : null),
  (t) => (/\b(escondete|ocultate|anda a dormir|chau|adios|nos vemos|hasta luego|hasta manana)\b/.test(t) ? intent('ocultar') : null),

  // Lo que estás haciendo y cuánto usaste la compu
  (t) => (/\b(que estoy haciendo|en que estoy|que app estoy usando|que estoy mirando)\b/.test(t) ? intent('que_hago') : null),
  (t) => {
    if (!/\b(cuanto (tiempo )?(use|estuve|llevo|pase|estoy|vengo)|tiempo de pantalla|uso de hoy|como use la compu)\b/.test(t)) return null
    const m = t.match(/\ben (?:el |la |los |las )?([a-z0-9 ]+?)(?: hoy)?$/)
    return intent('uso_hoy', m && !/^(la compu|la pc|la computadora)$/.test(m[1]) ? { buscar: m[1] } : {})
  },
  (t) => (/\b(resumen del dia|resumime el dia|como viene el dia)\b/.test(t) ? intent('buen_dia') : null),

  // Estado de la compu y sistema
  (t) => (/\b(como (esta|anda|va) (la|mi) (compu|pc|computadora)|estado de (la|mi) (compu|pc|computadora)|memoria|ram|cpu|procesador|rendimiento|(anda|va|esta) lenta|se tilda)\b/.test(t) ? intent('estado_pc') : null),
  (t) => {
    if (/\b(bloquea|bloquear|bloqueame|bloquees|bloquee|ya vuelvo|vuelvo en un rato|me tengo que ir)\b/.test(t)) return intent('bloquear_pc')
    // «me voy» solo si te vas de la compu («me voy a comer»), no «me voy de viaje a Mendoza»
    const s = t.replace(/ , /g, ' ')
    return /^(?:(?:bueno|ya|che|chau|listo) )*me voy(?: (?:un rato|ya|a (?:comer|almorzar|cenar|merendar|dormir|banarme|duchar|duchar?me|la escuela|clase|entrenar)|al (?:bano|colegio|gimnasio)))?(?: (?:chau|ya))?$/.test(s) ? intent('bloquear_pc') : null
  },
  (t) => (/\b(cancela|cancelar|frena|para)\b.*\b(apagado|reinicio)\b/.test(t) ? intent('cancelar_apagado') : null),
  (t) => (/\b(apaga|apagar|apagues|apagame)\b.*\b(compu|pc|computadora|todo)\b/.test(t) ? intent('apagar_pc', { modo: 'apagar' }) : null),
  (t) => (/\b(reinicia|reiniciar|reinicies|reiniciame)\b.*\b(compu|pc|computadora)\b/.test(t) ? intent('apagar_pc', { modo: 'reiniciar' }) : null),
  (t) => (/\b(captura|capturas|screenshot|recorte|recorta|foto (a|de) la pantalla)\b/.test(t) ? intent('captura') : null),

  // Brillo y Bluetooth (antes que el volumen: "subile el brillo")
  (t) => {
    if (!/\bbrillo\b|\bpantalla\b.*\b(oscura|clara|brillante)\b|\bencandila\b/.test(t)) return null
    if (/\b(maximo|tope|todo)\b/.test(t)) return intent('brillo', { cambio: 'poner', valor: 100 })
    if (/\bminimo\b/.test(t)) return intent('brillo', { cambio: 'poner', valor: 10 })
    const n = t.match(/\b(?:al|en|a)\s+(\d{1,3})\b/)
    if (n) return intent('brillo', { cambio: 'poner', valor: Math.min(100, parseInt(n[1], 10)) })
    const up = /\b(subi|sube|subir|subile|subime|aumenta|mas|oscura)\b/.test(t)
    const down = /\b(baja|bajar|bajale|bajame|menos|brillante|clara|encandila)\b/.test(t)
    if (up === down) return intent('brillo', { cambio: 'ver' })
    return intent('brillo', { cambio: up ? 'subir' : 'bajar' })
  },
  (t) => {
    if (!/\bbluetooth\b/.test(t)) return null
    if (/\b(apaga|apagar|apagame|desactiva|desactivar|desconecta)\b/.test(t)) return intent('bluetooth', { estado: 'apagar' })
    if (/\b(prende|prender|prendeme|activa|activar|encende|encender|pone|conecta)\b/.test(t)) return intent('bluetooth', { estado: 'prender' })
    return intent('bluetooth', { estado: 'abrir' })
  },
  (t) => (/\b(que (cancion|tema|tema musical) es (esta|este)|que (esta sonando|suena|estoy escuchando)|como se llama (esta cancion|este tema)|quien canta( esto| esta cancion)?)\b/.test(t) ? intent('que_suena') : null),

  // La voz de Pixie
  (t) => {
    if (!/\bvoz\b|\b(como )?hablas\b/.test(t)) return null
    if (/\b(instala|instalar|instalate|descarga|descargar|descargate|baja|bajar|bajate)\b.*\bvoz\b/.test(t)) return intent('voz', { accion: 'instalar' })
    if (/\bvoz (de windows|normal|de antes|robot|robotica|de siempre)\b/.test(t)) return intent('voz', { accion: 'windows' })
    if (/\bvoz (de gemini|de google)\b/.test(t)) return intent('voz', { accion: 'gemini' })
    if (/\bvoz natural\b/.test(t)) return intent('voz', { accion: 'natural' })
    if (/\b(que voz|tu voz|estado de (la|tu) voz|voz (rara|mal|fea|horrible|robotica)|hablas (raro|mal|feo))\b/.test(t)) return intent('voz', { accion: 'estado' })
    return null
  },

  // Volumen
  (t) => (/\b(silencia|silenciar|silencio|mutea|mutear|mute|desmutea|sin sonido|sin volumen)\b/.test(t) ? intent('volumen', { cambio: 'silenciar' }) : null),
  (t) => {
    if (/\b(volumen al (maximo|tope|100)|a todo volumen|maximo volumen)\b/.test(t)) return intent('volumen', { cambio: 'subir', pasos: 50 })
    if (/\b(volumen al minimo|minimo volumen)\b/.test(t)) return intent('volumen', { cambio: 'bajar', pasos: 50 })
    const level = t.match(/\bvolumen (?:al|en|a) (\d{1,3})\b/)
    if (level) return intent('volumen', { cambio: 'poner', valor: Math.min(100, parseInt(level[1], 10)) })
    const volWord = VOLUME_WORDS.test(t)
    const up = (volWord && /\b(subi|sube|subir|subas|subile|subime|aumenta|aumentar|mas|arriba|alto|fuerte)\b/.test(t)) ||
      /\b(subilo|subile|mas fuerte|mas alto|no (se )?escucho|no se escucha|no escucho nada|no oigo|se escucha (muy |re )?bajo)\b/.test(t)
    const down = (volWord && /\b(baja|bajar|bajes|bajale|bajame|disminui|disminuir|menos|abajo|bajo)\b/.test(t)) ||
      /\b(bajalo|bajale|mas bajo|mas despacio|muy fuerte|esta fuerte|me aturde)\b/.test(t)
    if (up === down) return null
    const n = t.match(/\b(\d{1,3})\b/)
    const pasos = n ? Math.min(50, Math.max(1, Math.round(parseInt(n[1], 10) / 2))) : 5
    return intent('volumen', { cambio: up ? 'subir' : 'bajar', pasos })
  },

  // YouTube (con la extensión de Chrome)
  (t) => (/\b(dislike|no me gusta este video|dale no me gusta)\b/.test(t) ? intent('youtube', { accion: 'dislike' }) : null),
  (t) => (/\b(dale like|dale me gusta|un like|like al video|me gusta este video|megusta|pone(le)? like|like)\b/.test(t) && !/\bdislike\b/.test(t) ? intent('youtube', { accion: 'like' }) : null),
  (t) => (/\b(suscribime|suscribirme|suscribite|suscribete|suscribir(me)? al canal|suscripcion al canal)\b/.test(t) ? intent('youtube', { accion: 'suscribir' }) : null),
  (t) => (/\b(salta|saltar|saltea|saltear|saca|sacar|skip|skipea)\b.*\b(anuncio|publicidad|propaganda|ad)\b/.test(t) ? intent('youtube', { accion: 'saltar_anuncio' }) : null),
  (t) => (/\b(subtitulos|subtitulado|captions)\b/.test(t) ? intent('youtube', { accion: 'subtitulos' }) : null),
  (t) => {
    const m = t.match(/\b(?:a|velocidad)\s*(\d(?:[.,]\d+)?)\s*x?\b/)
    if (m && /\b(velocidad|x)\b|\dx\b/.test(t)) return intent('youtube', { accion: 'velocidad', valor: parseFloat(m[1].replace(',', '.')) })
    if (/\bvelocidad normal\b/.test(t)) return intent('youtube', { accion: 'velocidad', valor: 1 })
    if (/\b(mas rapido|aceleralo|acelera el video)\b/.test(t)) return intent('youtube', { accion: 'mas_rapido' })
    if (/\b(mas lento|mas lenta)\b/.test(t)) return intent('youtube', { accion: 'mas_lento' })
    return null
  },
  (t) => {
    const fwd = /\b(adelanta|adelantame|adelantalo|avanza|avanzame|avanzalo)\b/.test(t)
    const back = /\b(atrasa|atrasame|atrasalo|retrocede|retrocedelo|rebobina)\b/.test(t)
    if (!fwd && !back) return null
    const n = t.match(/\b(\d{1,4})\b/)
    const mult = /\bminutos?\b/.test(t) ? 60 : 1
    return intent('youtube', { accion: fwd ? 'adelantar' : 'atrasar', valor: n ? parseInt(n[1], 10) * mult : 10 })
  },
  (t) => (/\b(siguiente video|proximo video|otro video|pasa de video)\b/.test(t) ? intent('youtube', { accion: 'siguiente' }) : null),
  (t) => (/\b(que estoy viendo|que video es este|que video es|de quien es este video|como se llama este video)\b/.test(t) ? intent('youtube', { accion: 'que_veo' }) : null),

  // Resumir el mail o la página abierta
  (t) => {
    if (!/\b(resumi|resumime|resumilo|resumila|resumen de|haceme un resumen|de que (se )?trata|que dice|lee|leeme|leelo)\b/.test(t)) return null
    if (/\b(del dia|de hoy)\b/.test(t)) return null
    return intent('resumir', { que: /\b(mail|correo|email|mensaje|gmail)\b/.test(t) ? 'mail' : 'pagina' })
  },

  // Poner un video de la lista: "poné el segundo", "abrí el primer video"
  (t) => {
    const m = t.match(/^(?:pone(?:me)?|abri(?:me)?|reproduci|toca|elegi|mira|dale (?:play )?a|(?:hace )?click? en)\s+(?:el |la )?(primer|primero|primera|segundo|segunda|tercer|tercero|tercera|cuarto|cuarta|quinto|quinta|[1-9])(?:\s+(?:video|tema|resultado|cancion|de la lista|de arriba))?$/)
    if (!m) return null
    const n = { primer: 1, primero: 1, primera: 1, segundo: 2, segunda: 2, tercer: 3, tercero: 3, tercera: 3, cuarto: 4, cuarta: 4, quinto: 5, quinta: 5 }[m[1]] ?? parseInt(m[1], 10)
    return intent('youtube_click', { n })
  },

  // Poner un tema o un video: "poné goteo de duki", "quiero escuchar a los redondos"
  (t, ctx) => {
    const m =
      t.match(/^(?:pone(?:me)?|pon|pongas|reproduci(?:me)?|toca(?:me)?|quiero escuchar|quiero ver|escuchar|dale play a|mandale)\s+(.+?)(?:\s+en (?:youtube|yt))?$/) ||
      t.match(/^(?:youtube|yt)\s+(.+)$/)
    if (!m) return null
    let q = m[1].replace(/^(?:a |al |el tema |la cancion |el video )/, '')
    // Cosas de la compu, no temas: "poné el volumen…", "poné una alarma…"
    if (/\b(volumen|brillo|timer|temporizador|alarma|recordatorio|pomodoro|no molestar|modo|wifi|bluetooth|pantalla completa|subtitulos|velocidad|anterior|siguiente|que sigue|de antes)\b/.test(q)) return null
    // "poné música" o "poné un tema" a secas: play/pausa de lo que estaba sonando
    if (/^(la |algo de |un poco de )?(musica|algo|play|pausa|un tema|el tema|temas|un video|el video|videos?|cancion|una cancion|canciones|playlist|la playlist)$/.test(q)) return null
    const music = q.match(/^(?:musica|temas?|canciones?)\s+de\s+(.+)$/)
    if (music) q = `música de ${music[1]}`
    const videos = q.match(/^(?:un |unos )?videos? de\s+(.+)$/)
    if (videos) q = videos[1]
    // "poné Spotify" abre la app; "poné goteo" lo pone en YouTube
    const e = findEntity(q, ctx.index)
    if (e && e.dist === undefined && e.tipo !== 'carpeta') return intent('abrir', { objetivo: e.alias })
    return intent('reproducir', { consulta: q })
  },

  // Búsquedas
  (t) => {
    const m =
      t.match(/^(?:busca(?:me)?|buscar|busques|mira|ver|mostrame)\s+(.+?)\s+en (?:youtube|yt)$/) ||
      t.match(/\ben (?:youtube|yt)\s+(.+)$/) ||
      t.match(/^(?:mostrame)\s+(?:un |unos )?videos? de\s+(.+)$/)
    return m ? intent('buscar', { sitio: 'youtube', consulta: m[1] }) : null
  },
  (t) => {
    const m = t.match(/^(?:donde queda|donde esta|como llego a|como ir a|mapa de|ubicacion de)\s+(.+)$/)
    return m ? intent('buscar', { sitio: 'maps', consulta: m[1] }) : null
  },
  (t) => {
    const m = t.match(/^(?:busca(?:me)?|buscar|busques|googlea(?:me)?|googlear|investiga(?:me)?|averigua(?:me)?|fijate)\s+(?:en google\s+|en internet\s+|sobre\s+|que\s+|si\s+)?(.+?)(?:\s+en (?:google|internet))?$/)
    return m ? intent('buscar', { sitio: 'google', consulta: m[1] }) : null
  },

  // Música
  (t) => (/\b(siguiente|proxima (cancion|tema)|la que sigue|otra cancion|otro tema|cambia (de )?(tema|cancion)|pasa (la cancion|el tema|de tema|de cancion|esta)|saltala|saltalo|saltea|skip)\b/.test(t) ? intent('musica', { control: 'siguiente' }) : null),
  (t) => (/\b(anterior|volve (el tema|la cancion|a la anterior)|tema de antes|la de antes)\b/.test(t) ? intent('musica', { control: 'anterior' }) : null),
  (t) => {
    const mediaVerb = /\b(pausa|pausar|pausala|pausalo|play|reanuda|reanudar|continua|segui|resume)\b/.test(t) || /^reproduci$/.test(t)
    const withMusic = /\b(para|frena|deten|detene|pone|pon|poneme|pongas|dale|escuchar|corta|cortala|apaga)\b/.test(t) && MUSIC_WORDS.test(t)
    return mediaVerb || withMusic || /^(musica|algo de musica)$/.test(t) ? intent('musica', { control: 'pausa' }) : null
  },

  // Cerrar y abrir
  (t, ctx) => {
    const m = t.match(/^(?:cerra|cierra|cerrar|cierres|cerrame|mata|matar)\s+(.+)$/)
    if (!m) return null
    const rest = m[1].replace(ARTICLES, '')
    return intent('cerrar_app', { objetivo: findEntity(rest, ctx.index)?.alias ?? rest })
  },
  (t, ctx) => {
    const words = t.split(' ')
    if (!words.some((w) => OPEN_VERBS.has(w))) return null
    const e = findEntity(t, ctx.index)
    if (e) return intent('abrir', { objetivo: e.alias })
    const m = t.match(/^(?:abri|abre|abrir|abras|abrime|entra a|entra en|entrar a|anda a|ir a|ve a|lanza|ejecuta|inicia|arranca|mostrame)\s+(.+)$/)
    return m ? intent('abrir', { objetivo: m[1].replace(ARTICLES, '') }) : null
  },
  (t, ctx) => {
    const rest = t.replace(ARTICLES, '')
    const e = findEntity(rest, ctx.index)
    if (!e) return null
    const exact = e.alias === rest || (e.dist !== undefined && rest.split(' ').length === e.alias.split(' ').length)
    return exact ? { ...intent('abrir', { objetivo: e.alias }), implicit: true } : null
  },

  // Preguntas de conocimiento: se buscan en Google
  (t) => (KNOWLEDGE.test(t) ? { ...intent('buscar', { sitio: 'google', consulta: t }), knowledge: true } : null)
]

const GREETING_LEAD = /^(hola|holis|hey|ey|buenas|che)\s+/

function interpretSegment(segment, ctx) {
  const t = segment.replace(/ , /g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return null
  const tries = GREETING_LEAD.test(t) ? [t.replace(GREETING_LEAD, ''), t] : [t]
  for (const candidate of tries) {
    for (const rule of RULES) {
      const result = rule(candidate, ctx)
      if (result) return result
    }
  }
  return null
}

function context(options = {}) {
  return {
    index: options.customApps?.length ? buildIndex(options.customApps) : DEFAULT_INDEX,
    now: options.now ?? new Date()
  }
}

// Recupera las tildes del texto original: "reunion" → "reunión".
export function restoreAccents(original, phrase) {
  const src = String(original ?? '')
  const folded = fold(src) // misma longitud que el original
  const i = folded.indexOf(phrase)
  return i >= 0 && folded.length === src.length ? src.slice(i, i + phrase.length) : phrase
}

// Un solo pedido.
export function interpret(text, options) {
  return interpretSegment(normalize(text), context(options))
}

const SOCIAL = new Set(['saludo', 'gracias', 'charla'])
const SPLIT = /\s*(?:,|\by despues\b|\by luego\b|\by tambien\b|\bdespues\b|\bluego\b|\by\b(?!\s+media\b))\s*/

// "escribí hola, ¿cómo estás?" no se corta en la coma: todo es el texto. Solo se separa si al final
// pediste otra cosa ("escribí hola y mandalo").
const WRITE_START = /^(?:escribi|escribe|escribir|escribime|tipea|tipear|tipeame|pone que diga|escribi que dice)\s/
const AFTER_WRITE = /^(.*?)\s*(?:,\s*)?(?:\by\s+)?(?:despues\s+|luego\s+)?\b((?:apreta|presiona|pulsa|dale a enter|dale enter|guardalo|guarda|mandalo|mandala|envialo|enviala|enter)\b.*)$/

// Uno o varios pedidos: "abrí YouTube y subí el volumen" → 2 acciones.
export function interpretAll(text, options) {
  const t = normalize(text)
  const ctx = context(options)
  if (WRITE_START.test(t)) {
    const m = AFTER_WRITE.exec(t)
    const then = m && WRITE_START.test(`${m[1]} `) ? interpretSegment(m[2], ctx) : null
    const write = interpretSegment(then ? m[1] : t, ctx)
    if (write?.action === 'escribir') return then ? [write, then] : [write]
  }
  const parts = t.split(SPLIT).filter(Boolean)
  if (parts.length > 1 && parts.length <= 5) {
    const intents = []
    for (const part of parts) {
      const r = interpretSegment(part, ctx)
      if (!r) break
      const prev = intents[intents.length - 1]
      // "cerrá Spotify y Discord": el segundo también se cierra
      if (r.implicit && prev?.action === 'cerrar_app') intents.push(intent('cerrar_app', r.params))
      else intents.push(r)
    }
    if (intents.length === parts.length && !intents.some((i) => i.bare)) {
      // "sos un genio, gracias": la charla sobra si hay acciones; si todo es charla, vale la última
      const useful = intents.some((i) => !SOCIAL.has(i.action))
        ? intents.filter((i) => !SOCIAL.has(i.action))
        : intents.slice(-1)
      const seen = new Set()
      return useful.filter((i) => {
        const key = JSON.stringify([i.action, i.params])
        return seen.has(key) ? false : seen.add(key)
      })
    }
  }
  const one = interpretSegment(t, ctx)
  return one ? [one] : null
}

// Ideas para cuando Pixie no entiende.
export function suggest(text, options) {
  const t = normalize(text).replace(/ , /g, ' ')
  const out = []
  const e = t && findEntity(t, context(options).index, { loose: true })
  if (e) out.push(`abrí ${e.nombre}`)
  if (/volum|sonid|audio/.test(t)) out.push('subí el volumen', 'bajá el volumen')
  if (/music|cancio|tema/.test(t)) out.push('pausá la música', 'siguiente canción')
  if (/timer|alarm|minut|avis|record/.test(t)) out.push('timer de 5 minutos')
  if (/clim|lluv|frio|calor|tiemp/.test(t)) out.push('¿cómo está el clima?')
  if (/hora|dia|fecha/.test(t)) out.push('¿qué hora es?')
  if (out.length < 2) out.push('¿qué podés hacer?')
  const original = String(text ?? '').trim()
  if (original && original.length <= 60) out.push(`buscá ${original}`)
  return [...new Set(out)].slice(0, 4)
}
