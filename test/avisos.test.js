import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInitiative, TIMES } from '../src/main/initiative.js'
import { createMemory } from '../src/main/memory.js'
import { noticePrefs, topicOn, speaksNotice, setTopic, canMute, quietUntilFor, quietText, NOTICE_TOPICS } from '../src/main/notices.js'

const MIN = 60 * 1000
const memory = () => createMemory(join(mkdtempSync(join(tmpdir(), 'pixie-')), 'memoria.json'))
const base = { inactivoSeg: 0, bloqueada: false, online: true, bateria: null, pantallaCompleta: false, actividad: null, pomodoro: false }
const at = (h, m = 0) => new Date(2026, 8, 30, h, m)
const kinds = (r) => r.notices.map((n) => n.kind)
const noBreaks = { ...TIMES, pausaCada: Infinity, agua: Infinity }
const prefs = (cfg) => ({ ...base, avisos: noticePrefs(cfg) })

test('de entrada habla «normal», sin temas apagados y con voz en todos los avisos', () => {
  const p = noticePrefs({})
  assert.equal(p.nivel, 'normal')
  assert.equal(p.voz, 'todos')
  assert.equal(p.apagados.size, 0)
  assert.equal(noticePrefs({ hablaPorSuCuenta: 'cualquiera', vozEnAvisos: 'x' }).nivel, 'normal', 'ignora valores raros')
})

test('«recordatoriosSalud»: false (de antes) apaga el agua y las pausas', () => {
  const p = noticePrefs({ recordatoriosSalud: false })
  assert.equal(topicOn(p, 'agua'), false)
  assert.equal(topicOn(p, 'pausa'), false)
  assert.equal(topicOn(p, 'charla'), true)
  // Prender el agua de nuevo deja las pausas apagadas y borra la opción vieja
  assert.deepEqual(setTopic({ recordatoriosSalud: false }, 'agua', true), { avisosApagados: ['pausa'], recordatoriosSalud: undefined })
})

test('con «poco» solo dice lo que pediste: tu agenda, la batería, el Pomodoro y los mails', () => {
  const p = noticePrefs({ hablaPorSuCuenta: 'poco' })
  for (const kind of ['recordatorio', 'bateria', 'pomodoro', 'mail']) assert.equal(topicOn(p, kind), true, kind)
  for (const { id } of NOTICE_TOPICS) assert.equal(topicOn(p, id), false, id)
  assert.equal(topicOn(p, 'algo_nuevo'), false, 'un tema de una versión nueva también se calla')
  assert.equal(topicOn(noticePrefs({}), 'algo_nuevo'), true)
})

test('«poco»: ni resumen, ni pausas, ni charla; los recordatorios sí', () => {
  const mem = memory()
  const ini = createInitiative()
  const quiet = prefs({ hablaPorSuCuenta: 'poco' })
  assert.deepEqual(kinds(ini.tick(at(9), quiet, mem)), [], 'sin resumen del día')
  assert.ok(mem.doneToday('resumen', at(9)), 'pero lo da por hecho: no lo dice de golpe si cambiás de idea')
  assert.deepEqual(kinds(ini.tick(at(10, 30), quiet, mem)), [], 'sin pausa a los 50 minutos')
  assert.deepEqual(kinds(ini.tick(at(13), quiet, mem)), [], 'sin charla')
  mem.addEvent({ texto: 'dentista', cuando: at(17), conHora: true })
  assert.deepEqual(kinds(ini.tick(at(16, 46), quiet, mem)), ['recordatorio'])
})

test('un tema apagado no se dice; los demás, sí', () => {
  const mem = memory()
  mem.markDone('resumen', at(10))
  const ini = createInitiative(noBreaks, () => 0)
  const sinCharla = prefs({ avisosApagados: ['charla'] })
  ini.tick(at(10), sinCharla, mem)
  assert.deepEqual(kinds(ini.tick(at(11, 30), sinCharla, mem)), [])
  assert.deepEqual(kinds(ini.tick(at(13), sinCharla, mem)), [])
  const ini2 = createInitiative({ ...TIMES, agua: Infinity, charla: Infinity })
  const sinPausa = prefs({ avisosApagados: ['pausa'] })
  ini2.tick(at(10), sinPausa, mem)
  assert.deepEqual(kinds(ini2.tick(at(10, 50), sinPausa, mem)), [])
})

test('«mucho» saca charla más seguido y más veces por día', () => {
  const mem = memory()
  mem.markDone('resumen', at(10))
  const ini = createInitiative(noBreaks, () => 0)
  const chatty = prefs({ hablaPorSuCuenta: 'mucho' })
  ini.tick(at(10), chatty, mem)
  assert.deepEqual(kinds(ini.tick(at(10, 59), chatty, mem)), [])
  assert.deepEqual(kinds(ini.tick(at(11), chatty, mem)), ['charla'])
  let n = 1
  for (let h = 12; h < 22; h++) n += ini.tick(at(h), chatty, mem).notices.length
  assert.equal(n, 6, 'hasta 6 por día')
})

test('no encadena avisos: entre dos cosas que dice por su cuenta deja un rato', () => {
  const mem = memory()
  mem.markDone('resumen', at(9))
  mem.addEvent({ texto: 'el cumple de Sofi', cuando: at(0), conHora: false })
  const ini = createInitiative({ ...TIMES, agua: Infinity, charla: Infinity })
  ini.tick(at(18, 10), base, mem)
  // A las 19 tocan la pausa y «¿cómo te fue?»: primero la pausa…
  assert.deepEqual(kinds(ini.tick(at(19), base, mem)), ['pausa'])
  // …y la pregunta espera la separación
  assert.deepEqual(kinds(ini.tick(at(19, 5), base, mem)), [])
  assert.deepEqual(kinds(ini.tick(at(19, 15), base, mem)), ['seguimiento'])
})

test('si no dijo que se cortó internet, tampoco dice que volvió', () => {
  const mem = memory()
  mem.markDone('resumen', at(9))
  const ini = createInitiative(noBreaks)
  ini.tick(at(10), base, mem)
  ini.tick(at(10, 1), { ...base, online: false, enReunion: true }, mem)
  assert.deepEqual(kinds(ini.tick(at(10, 2), { ...base, online: false, enReunion: true }, mem)), [])
  assert.deepEqual(kinds(ini.tick(at(10, 30), base, mem)), [], 'no dice «¡Volvió internet!» de la nada')
  // Si lo dijo, avisa cuando vuelve
  ini.tick(at(11), { ...base, online: false }, mem)
  assert.deepEqual(kinds(ini.tick(at(11, 1), { ...base, online: false }, mem)), ['internet'])
  assert.deepEqual(ini.tick(at(11, 5), base, mem).notices.map((n) => n.text), ['¡Volvió internet!'])
})

test('en voz alta: todos, solo lo importante o ninguno', () => {
  assert.equal(speaksNotice(noticePrefs({}), 'charla'), true)
  const imp = noticePrefs({ vozEnAvisos: 'importantes' })
  assert.equal(speaksNotice(imp, 'charla'), false)
  assert.equal(speaksNotice(imp, 'recordatorio'), true)
  assert.equal(speaksNotice(imp, 'classroom'), true, 'lo que pediste y llega después, sí')
  assert.equal(speaksNotice(noticePrefs({ vozEnAvisos: 'ninguno' }), 'recordatorio'), false)
})

test('desde el globito se apagan los temas, no los recordatorios', () => {
  assert.equal(canMute('charla'), true)
  assert.equal(canMute('agua'), true)
  assert.equal(canMute('recordatorio'), false)
  assert.equal(canMute('pomodoro'), false)
  assert.equal(canMute(undefined), false)
})

test('«no molestar» hasta una hora o hasta mañana a las 8', () => {
  const now = new Date(2026, 8, 30, 14, 10)
  assert.equal(quietUntilFor(60, now), now.getTime() + 60 * MIN)
  assert.equal(quietUntilFor('manana', now), new Date(2026, 9, 1, 8).getTime())
  assert.equal(quietUntilFor('manana', new Date(2026, 8, 30, 2)), new Date(2026, 8, 30, 8).getTime(), 'a la madrugada, hasta las 8 de hoy')
  assert.equal(quietUntilFor(0, now), 0)
  assert.equal(quietText(now.getTime() + 60 * MIN, now), 'hasta las 15:10')
  assert.equal(quietText(new Date(2026, 9, 1, 8).getTime(), now), 'hasta mañana a las 08:00')
  assert.equal(quietText(0, now), null)
})

test('Ajustes → Cuándo te hablo: cuánto, de qué, en voz alta y no molestar', async () => {
  const { createSettings } = await import('../src/main/settings.js')
  let cfg = { recordatoriosSalud: false }
  let until = 0
  let told = 0
  const s = createSettings({
    getConfig: () => cfg,
    saveConfig: (patch) => {
      cfg = { ...cfg, ...patch }
      for (const [k, v] of Object.entries(patch)) if (v === undefined) delete cfg[k]
    },
    memory: { getName: () => '' },
    voices: { status: () => '' },
    updates: { status: () => ({ state: 'idle' }), describe: () => '' },
    ai: {},
    loginItem: { get: () => false, set() {} },
    changeShortcut: () => ({ ok: true }),
    shortcutLabel: () => 'Ctrl+Espacio',
    setCity: async () => '',
    quiet: { until: () => until, set: (c) => (until = c === 'manana' ? 1 : c ? Date.now() + c * MIN : 0) },
    onTalkPrefs: () => told++
  })
  let a = s.snapshot().avisos
  assert.equal(a.nivel, 'normal')
  assert.equal(a.temas.find((t) => t.id === 'agua').activo, false, 'lo de antes (recordatoriosSalud) se ve apagado')
  assert.equal(a.temas.find((t) => t.id === 'charla').activo, true)
  a = (await s.apply({ hablaPorSuCuenta: 'poco', vozEnAvisos: 'importantes', avisoTema: { id: 'charla', activo: false } })).avisos
  assert.equal(a.nivel, 'poco')
  assert.equal(a.voz, 'importantes')
  assert.equal(a.temas.find((t) => t.id === 'charla').activo, false)
  assert.equal(cfg.recordatoriosSalud, undefined, 'la opción vieja pasa a la lista de temas')
  assert.deepEqual(cfg.avisosApagados, ['agua', 'charla', 'pausa'])
  await s.apply({ avisoTema: { id: 'cualquiera', activo: false } })
  assert.deepEqual(cfg.avisosApagados, ['agua', 'charla', 'pausa'], 'ignora temas que no existen')
  a = (await s.apply({ hablarEnVozAlta: false, sonidos: false })).avisos
  assert.equal(a.hablarEnVozAlta, false)
  assert.equal(a.sonidos, false)
  assert.equal(told, 2, 'avisa a la ventanita cuando cambia cuánto habla, la voz o los sonidos')
  a = (await s.apply({ silencio: 60 })).avisos
  assert.ok(a.silencioHasta > Date.now())
  assert.match(a.silencio, /^hasta /)
  a = (await s.apply({ silencio: 0 })).avisos
  assert.equal(a.silencioHasta, null)
})

test('«hablá menos», «sos muy molesta» y «hablá más» cambian cuánto habla; «hablá más fuerte» no', async () => {
  const { interpret } = await import('../src/main/brain.js')
  const a = (text) => interpret(text)
  for (const text of ['hablás mucho', 'hablá menos', 'no me hables tanto', 'sos muy molesta', 'me tenés podrido']) {
    assert.deepEqual([a(text)?.action, a(text)?.params?.cambio], ['cuanto_hablo', 'menos'], text)
  }
  assert.deepEqual([a('hablame más')?.action, a('hablame más')?.params?.cambio], ['cuanto_hablo', 'mas'])
  assert.notEqual(a('hablá más fuerte')?.action, 'cuanto_hablo')
  assert.deepEqual(a('no me molestes hasta mañana'), { action: 'no_molestar', params: { minutos: 'manana' } })
  assert.equal(a('no me molestes por media hora')?.params?.minutos, 30)
})

test('«cuanto_hablo» baja o sube de a un paso y avisa', async () => {
  const { runAction } = await import('../src/main/actions/index.js')
  let cfg = {}
  let told = 0
  const ctx = { getConfig: () => cfg, saveConfig: (p) => (cfg = { ...cfg, ...p }), onTalkPrefs: () => told++, log: () => {} }
  let r = await runAction('cuanto_hablo', { cambio: 'menos' }, ctx)
  assert.equal(cfg.hablaPorSuCuenta, 'poco')
  assert.match(r.text, /solo te digo lo importante/)
  r = await runAction('cuanto_hablo', { cambio: 'menos' }, ctx)
  assert.match(r.text, /Ya hablo lo mínimo/)
  await runAction('cuanto_hablo', { cambio: 'mas' }, ctx)
  await runAction('cuanto_hablo', { cambio: 'mas' }, ctx)
  assert.equal(cfg.hablaPorSuCuenta, 'mucho')
  assert.equal(told, 3)
})
