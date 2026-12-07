// Cuánto habla Pixie por su cuenta y de qué. Lo elegís en Ajustes → Cuándo te hablo, en su menú
// o diciéndoselo. Todo sale de config.json:
//   hablaPorSuCuenta: 'poco' | 'normal' | 'mucho'   (cuánto y cada cuánto)
//   avisosApagados: ['charla', 'agua', …]          (los temas que no querés que saque)
//   vozEnAvisos: 'todos' | 'importantes' | 'ninguno' (cuáles dice en voz alta)
//   silencioHasta: hora (en ms) hasta la que no molesta

const MIN = 60 * 1000

export const LEVELS = ['poco', 'normal', 'mucho']
export const VOICE_MODES = ['todos', 'importantes', 'ninguno']

// charlasPorDia: cuántas veces saca charla en el día; charla y separacion multiplican los tiempos de
// la iniciativa (TIMES.charla: cuánto espera sin hablar antes de sacar charla; TIMES.separacion: lo
// mínimo entre dos avisos que da por su cuenta, para no encadenarlos)
export const LEVEL_PARAMS = {
  poco: { charlasPorDia: 0, charla: Infinity, separacion: 2 },
  normal: { charlasPorDia: 3, charla: 1, separacion: 1 },
  mucho: { charlasPorDia: 6, charla: 2 / 3, separacion: 0.5 }
}

// Lo que llega siempre, hable poco o mucho: lo que le pediste vos (tu agenda, tus timers, tu Pomodoro,
// los mails si pediste que te avise) y la batería. «No molestar» igual lo calla, salvo lo urgente.
export const ALWAYS = new Set(['recordatorio', 'bateria', 'pomodoro', 'mail', 'alarma'])

// Los temas que saca por su cuenta, como se ven en Ajustes (en este orden)
export const NOTICE_TOPICS = [
  { id: 'resumen', grupo: 'Tu día', nombre: 'El resumen del día', texto: 'La primera vez que te veo en el día: tu agenda, tus pendientes y el clima.' },
  { id: 'volvio', grupo: 'Tu día', nombre: 'Cuando volvés', texto: 'Te saludo y te cuento lo que pasó mientras no estabas.' },
  { id: 'seguimiento', grupo: 'Tu día', nombre: '«¿Cómo te fue?»', texto: 'Después de algo que tenías agendado, como una prueba.' },
  { id: 'entrega', grupo: 'Tu día', nombre: 'Entregas de mañana', texto: 'Si a la noche estás con videos o juegos y al otro día entregás algo.' },
  { id: 'pendiente_viejo', grupo: 'Tu día', nombre: 'Pendientes viejos', texto: 'Si algo lleva semanas anotado, te pregunto si sigue.' },
  { id: 'pausa', grupo: 'Cuidarte', nombre: 'Pausas', texto: 'Después de 50 minutos seguidos en la compu.' },
  { id: 'agua', grupo: 'Cuidarte', nombre: 'Tomar agua', texto: 'Cada dos horas sin anotar un vaso, de día.' },
  { id: 'distraccion', grupo: 'Cuidarte', nombre: 'Mucho rato en videos o redes', texto: 'Después de 40 minutos te pregunto si volvemos a lo tuyo. En el Pomodoro se elige aparte.' },
  { id: 'tarde', grupo: 'Cuidarte', nombre: 'Muy tarde a la noche', texto: 'A la madrugada te sugiero ir a dormir, una vez.' },
  { id: 'charla', grupo: 'Charla', nombre: 'Sacar charla', texto: 'Un chiste, un dato curioso, un Pong o un pendiente, si hace rato que no hablamos.' },
  { id: 'internet', grupo: 'Charla', nombre: 'Internet', texto: 'Si se corta y cuando vuelve.' }
]
const TOPIC_NAMES = Object.fromEntries(NOTICE_TOPICS.map((t) => [t.id, t.nombre]))

// Cómo se nombra un tema en una frase («no te hablo más de …»)
const TOPIC_PHRASE = {
  resumen: 'el resumen del día',
  volvio: 'lo que pasó cuando volvés',
  seguimiento: 'cómo te fue',
  entrega: 'las entregas de mañana',
  pendiente_viejo: 'los pendientes viejos',
  pausa: 'las pausas',
  agua: 'tomar agua',
  distraccion: 'el rato en videos o redes',
  tarde: 'irte a dormir',
  charla: 'charlas, chistes ni datos',
  internet: 'internet',
  noticias: 'noticias'
}

export const topicName = (kind) => TOPIC_NAMES[kind] ?? null
export const topicPhrase = (kind) => TOPIC_PHRASE[kind] ?? 'eso'

// Lo que eligió, leído de config.json (con lo de antes: «recordatoriosSalud»: false apagaba el agua y las pausas)
export function noticePrefs(cfg = {}) {
  const apagados = new Set(Array.isArray(cfg.avisosApagados) ? cfg.avisosApagados.filter((x) => typeof x === 'string') : [])
  if (cfg.recordatoriosSalud === false) {
    apagados.add('agua')
    apagados.add('pausa')
  }
  return {
    nivel: LEVELS.includes(cfg.hablaPorSuCuenta) ? cfg.hablaPorSuCuenta : 'normal',
    apagados,
    voz: VOICE_MODES.includes(cfg.vozEnAvisos) ? cfg.vozEnAvisos : 'todos'
  }
}

// ¿Puede sacar este tema? Lo de ALWAYS, siempre. Lo demás, si no habla «poco» y no lo apagaste.
// Un tema que todavía no conoce (de una versión nueva) cuenta como prendido, salvo con «poco».
export function topicOn(prefs, kind) {
  if (ALWAYS.has(kind)) return true
  if (!prefs || prefs.nivel === 'poco') return false
  return !prefs.apagados.has(kind)
}

// Lo que dice en voz alta con «Solo lo importante»: lo de ALWAYS y las respuestas que llegan un rato
// después de que se las pediste (Classroom, la voz natural cuando termina de bajarse)
const IMPORTANT = new Set([...ALWAYS, 'classroom', 'voz'])

// ¿Lo dice en voz alta? (además, en «no molestar», pantalla completa o una reunión nunca habla)
export function speaksNotice(prefs, kind) {
  const voz = prefs?.voz ?? 'todos'
  if (voz === 'ninguno') return false
  if (voz === 'importantes') return IMPORTANT.has(kind)
  return true
}

// ¿Se puede apagar desde el globito («No me digas más esto»)? Solo los temas de Ajustes
export const canMute = (kind) => Boolean(TOPIC_NAMES[kind])

// Apaga o prende un tema y devuelve lo que hay que guardar en config.json
// (también limpia el «recordatoriosSalud» de antes, que ahora es «agua» y «pausa»)
export function setTopic(cfg, kind, on) {
  const apagados = new Set(noticePrefs(cfg).apagados)
  if (on) apagados.delete(kind)
  else apagados.add(kind)
  return { avisosApagados: [...apagados].sort(), recordatoriosSalud: undefined }
}

// «No molestar»: hasta cuándo, según lo que elegiste. 'manana' es hasta las 8 de la mañana que viene.
export function quietUntilFor(choice, now = new Date()) {
  if (choice === 'manana') {
    const d = new Date(now)
    d.setHours(8, 0, 0, 0)
    if (d <= now) d.setDate(d.getDate() + 1)
    return d.getTime()
  }
  const minutes = Number(choice)
  return Number.isFinite(minutes) && minutes > 0 ? now.getTime() + Math.min(minutes, 24 * 60) * MIN : 0
}

// «No molestar hasta las 15:30» / «hasta mañana a las 8»
export function quietText(until, now = new Date()) {
  if (!until || until <= now.getTime()) return null
  const d = new Date(until)
  const hhmm = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const sameDay = d.toDateString() === now.toDateString()
  return sameDay ? `hasta las ${hhmm}` : `hasta mañana a las ${hhmm}`
}
