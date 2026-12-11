// Dentro de la app de escritorio, window.pixie lo pone el preload.
// Si abrís la interfaz en el navegador (para diseñar), se usa esta versión de prueba.

import { pomodoroView, blockTips, buildPlan } from '../../main/study.js'
import { trackerView, parseSyllabus } from '../../main/study-stats.js'
import { NOTICE_TOPICS, quietUntilFor, quietText } from '../../main/notices.js'

// Ajustes de prueba: se guardan solo mientras está abierta la página
let fakePomodoro = { minutos: 120, metodo: 'auto', materia: '', tipo: '', ofrecer: true, distracciones: true }
// Unas semanas de estudio de ejemplo para ver Ajustes → Mi estudio
const fakeSessions = (() => {
  const out = []
  const subjects = [['Biología', ['Fotosíntesis', 'Respiración celular']], ['Química', ['Estequiometría']], ['Historia', ['Revolución de Mayo']]]
  for (let back = 24; back >= 0; back--) {
    if (back % 4 === 3) continue
    const d = new Date()
    d.setDate(d.getDate() - back)
    d.setHours(17, 0, 0, 0)
    const [materia, temas] = subjects[back % 3]
    const ciclos = 1 + (back % 4)
    const estudiadoMin = ciclos * 25
    const distraidoMin = back % 5
    out.push({ inicio: d.toISOString(), materia, estudiadoMin, ciclos, planeadoMin: 100, focoMin: estudiadoMin - distraidoMin, distraidoMin, adherencia: Math.round(((estudiadoMin - distraidoMin) / 100) * 100), temas })
  }
  return out
})()
let fakeTemario = { materia: 'Biología', temas: ['La célula', 'Fotosíntesis', 'Respiración celular', 'Mitosis y meiosis', 'ADN y genética'].map((texto, i) => ({ texto, visto: i === 1 || i === 2, auto: i === 1, cuando: null })) }
let fakeGoal = 60
const fakeStudy = () => trackerView(fakeSessions, { goal: fakeGoal, temario: fakeTemario })
// Cuándo te hablo: lo elegido en la vista previa
let fakeNotices = { nivel: 'normal', voz: 'todos', apagados: new Set(), hablarEnVozAlta: true, sonidos: true, silencioHasta: 0 }
const fakeAvisos = (noticias = 'aveces') => {
  const until = fakeNotices.silencioHasta > Date.now() ? fakeNotices.silencioHasta : 0
  return {
    nivel: fakeNotices.nivel,
    voz: fakeNotices.voz,
    temas: NOTICE_TOPICS.map((t) => ({ ...t, activo: !fakeNotices.apagados.has(t.id) })),
    hablarEnVozAlta: fakeNotices.hablarEnVozAlta,
    sonidos: fakeNotices.sonidos,
    silencioHasta: until || null,
    silencio: until ? quietText(until) : null,
    noticias
  }
}
let fakeSettings = {
  version: 'navegador',
  bienvenidaHecha: false,
  general: { nombre: '', ciudad: 'Buenos Aires', atajo: 'Ctrl+Shift+Espacio', arrancarConWindows: true, recordatoriosSalud: true, avisosAlCelular: true, esquivarMouse: true },
  avisos: fakeAvisos(),
  apariencia: { pantallaReposo: 'cara', forma: 'isla' },
  mapas: { casa: '' },
  pomodoro: pomodoroView(fakePomodoro),
  estudio: fakeStudy(),
  apps: {
    actualizado: Date.now(),
    buscando: false,
    lista: ['Calculadora', 'Discord', 'Excel', 'Google Chrome', 'Minecraft Launcher', 'Paint', 'PowerPoint', 'Spotify', 'Steam', 'Visual Studio Code', 'WhatsApp', 'Word'].map((nombre, i) => ({
      id: `app${i}`,
      nombre,
      abrir: nombre !== 'Steam',
      usar: !['Steam', 'WhatsApp'].includes(nombre)
    }))
  },
  agenda: {
    calendarios: [],
    classroom: { estado: 'sin-leer', conectada: false, tareas: 0, conFecha: 0, leido: null, error: null, avisos: true, extension: { carpeta: null, version: '0.11.0', conectada: false, vieja: false } },
    mails: { estado: 'sin-leer', conectada: false, avisos: false, leido: null, sinLeer: 0, cuentas: [], error: null, silenciados: ['Netflix'], extension: { carpeta: null, version: '0.11.0', conectada: false, vieja: false } }
  },
  noticias: { fuentes: ['infobae', 'tn'], avisos: 'aveces' },
  whatsapp: { configurado: false, tieneNumero: false, termina: '', tieneClave: false, cuando: 'siempre', ultimo: null, bot: '+34 684 77 00 05', activacion: 'I allow callmebot to send me messages', avisos: true },
  memoria: {
    charlas: 42,
    personales: 1,
    datos: [
      { texto: 'juega al fútbol los sábados', creado: '2026-10-30T18:00:00.000Z' },
      { texto: 'su materia favorita es Biología', creado: '2026-10-28T18:00:00.000Z' }
    ],
    dias: [1, 2, 3].map((back) => {
      const d = new Date()
      d.setDate(d.getDate() - back)
      return { fecha: d.toISOString().slice(0, 10), charlas: 5 - back, temas: [['fotosintesis', 'prueba', 'biologia'], ['futbol', 'sabado'], []][back - 1] }
    })
  },
  trabajo: {
    habilitado: false,
    trabaja: null,
    perfilesActivos: [],
    descripcionLibre: '',
    proyectos: [],
    fuentesConocimiento: [],
    perfilesDescartados: [],
    buscandoTrabajo: false,
    deteccion: {},
    perfiles: [
      ['programador', 'Programador', 'Desarrollo de software y mantenimiento de proyectos.'],
      ['cientifico', 'Científico', 'Investigación, lectura de papers y organización de preguntas científicas.'],
      ['disenador', 'Diseñador', 'Diseño gráfico, de productos digitales y experiencia de usuario.'],
      ['libre', 'Otro / personalizado', 'Un perfil conversacional para trabajos que no tienen un perfil propio.']
    ].map(([id, nombre, descripcion]) => ({ id, nombre, descripcion, activo: false }))
  },
  ia: { activa: true, estado: 'No encuentro la clave de IA.', proveedor: null, modelo: null, clave: '', tieneClave: false },
  voz: { modo: 'natural', estado: 'Uso la voz de Windows hasta que se baje la natural.', palabra: { grabada: false, activa: false, sensibilidad: 'normal' } },
  actualizaciones: { state: 'dev', current: 'navegador', texto: 'Las actualizaciones andan en la app instalada.' },
  ayuda: { errores: 0 }
}
if (new URLSearchParams(location.search).get('voz') === 'grabada') fakeSettings.voz.palabra = { grabada: true, activa: true, sensibilidad: 'normal' }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const previewSettings = {
  get: async () => fakeSettings,
  set: async (patch) => {
    const g = { ...fakeSettings.general }
    for (const k of ['nombre', 'ciudad', 'arrancarConWindows', 'recordatoriosSalud', 'avisosAlCelular', 'esquivarMouse']) if (k in patch) g[k] = patch[k]
    // WhatsApp: el número, la clave y cuándo
    let wpp = fakeSettings.whatsapp
    if ('avisosAlCelular' in patch) wpp = { ...wpp, avisos: patch.avisosAlCelular }
    if (typeof patch.whatsappTelefono === 'string') {
      const digits = patch.whatsappTelefono.replace(/\D/g, '')
      wpp = { ...wpp, tieneNumero: digits.length > 0, termina: digits.length >= 8 ? digits.slice(-4) : '' }
    }
    if (patch.whatsappClave?.trim()) wpp = { ...wpp, tieneClave: true }
    if (patch.whatsappCuando) wpp = { ...wpp, cuando: patch.whatsappCuando }
    wpp = { ...wpp, configurado: Boolean(wpp.termina && wpp.tieneClave) }
    if (patch.atajo) g.atajo = patch.atajo.replace('Control', 'Ctrl').replace('Space', 'Espacio')
    // Apps: los permisos en la vista previa
    let apps = fakeSettings.apps
    if (patch.appPermiso) apps = { ...apps, lista: apps.lista.map((x) => (x.id === patch.appPermiso.id ? { ...x, ...patch.appPermiso } : x)) }
    if (typeof patch.appsTodas === 'boolean') apps = { ...apps, lista: apps.lista.map((x) => ({ ...x, abrir: patch.appsTodas, usar: patch.appsTodas })) }
    // Pomodoro: lo elegido y el plan que sale
    const pomo = { pomodoroMinutos: 'minutos', pomodoroMetodo: 'metodo', pomodoroMateria: 'materia', pomodoroTipo: 'tipo', pomodoroOfrecer: 'ofrecer', pomodoroDistracciones: 'distracciones' }
    if (patch.metaDiaria) fakeGoal = patch.metaDiaria
    for (const [k, v] of Object.entries(pomo)) if (k in patch) fakePomodoro = { ...fakePomodoro, [v]: patch[k] }
    // Cuándo te hablo
    if (patch.hablaPorSuCuenta) fakeNotices.nivel = patch.hablaPorSuCuenta
    if (patch.vozEnAvisos) fakeNotices.voz = patch.vozEnAvisos
    if (typeof patch.hablarEnVozAlta === 'boolean') fakeNotices.hablarEnVozAlta = patch.hablarEnVozAlta
    if (typeof patch.sonidos === 'boolean') fakeNotices.sonidos = patch.sonidos
    if ('silencio' in patch) fakeNotices.silencioHasta = quietUntilFor(patch.silencio)
    if (patch.avisoTema) {
      const apagados = new Set(fakeNotices.apagados)
      if (patch.avisoTema.activo) apagados.delete(patch.avisoTema.id)
      else apagados.add(patch.avisoTema.id)
      fakeNotices.apagados = apagados
    }
    fakeSettings = {
      ...fakeSettings,
      apps,
      whatsapp: wpp,
      pomodoro: pomodoroView(fakePomodoro),
      estudio: fakeStudy(),
      general: g,
      trabajo: patch.trabajo ? {
        ...fakeSettings.trabajo,
        ...patch.trabajo,
        perfiles: fakeSettings.trabajo.perfiles.map((profile) => ({
          ...profile,
          activo: (patch.trabajo.perfilesActivos ?? fakeSettings.trabajo.perfilesActivos).includes(profile.id)
        }))
      } : fakeSettings.trabajo,
      apariencia: patch.pantallaReposo || patch.forma ? { ...fakeSettings.apariencia, ...(patch.pantallaReposo && { pantallaReposo: patch.pantallaReposo }), ...(patch.forma && { forma: patch.forma }) } : fakeSettings.apariencia,
      voz: {
        ...fakeSettings.voz,
        ...(patch.vozModo ? { modo: patch.vozModo } : {}),
        palabra: {
          ...fakeSettings.voz.palabra,
          ...('palabraMagica' in patch ? { activa: patch.palabraMagica } : {}),
          ...(patch.sensibilidadPalabra ? { sensibilidad: patch.sensibilidadPalabra } : {})
        }
      },
      ia: 'iaActiva' in patch ? { ...fakeSettings.ia, activa: patch.iaActiva } : fakeSettings.ia,
      noticias: {
        fuentes: patch.noticiasFuentes ?? fakeSettings.noticias.fuentes,
        avisos: patch.noticiasAvisos ?? fakeSettings.noticias.avisos
      },
      avisos: fakeAvisos(patch.noticiasAvisos ?? fakeSettings.noticias.avisos)
    }
    return { ...fakeSettings, mensajes: patch.atajo ? [`Ahora me llamás con ${g.atajo}.`] : [] }
  },
  testKey: async () => (await wait(600), { ok: true, mensaje: '¡Funciona! Uso Gemini.' }),
  saveKey: async () => {
    await wait(800)
    fakeSettings = { ...fakeSettings, ia: { ...fakeSettings.ia, tieneClave: true, clave: 'AQ.Ab…k3Zq', proveedor: 'Gemini', modelo: 'gemini-flash-lite-latest', estado: 'Estoy usando la IA de Gemini.' } }
    return { ok: true, guardada: true, mensaje: '¡Funciona! Uso Gemini.' }
  },
  clipboardKey: async () => ({ encontrada: false }),
  forgetKey: async () => (fakeSettings = { ...fakeSettings, ia: { ...fakeSettings.ia, tieneClave: false, clave: '' } }),
  openKeyPage: async () => window.open('https://aistudio.google.com/app/apikey', '_blank'),
  checkUpdates: async () => fakeSettings,
  installUpdate: async () => {},
  copyReport: async () => 0,
  openFolder: async () => {},
  testVoice: async () => {},
  finishWelcome: async () => {},
  saveWake: async () => {
    fakeSettings = { ...fakeSettings, voz: { ...fakeSettings.voz, palabra: { grabada: true, activa: true, sensibilidad: 'normal' } } }
    return { ok: true, mensaje: '¡Listo! Ahora llamame diciendo «Pixie, ¿estás?».', ...fakeSettings }
  },
  forgetWake: async () => (fakeSettings = { ...fakeSettings, voz: { ...fakeSettings.voz, palabra: { grabada: false, activa: false, sensibilidad: 'normal' } } }),
  testingWake: async () => {},
  wakeTemplates: async () => null,
  speak: async (text) => console.log('Pixie diría:', text),
  addCalendar: async (url) => {
    await wait(700)
    if (!url) return { ok: false, mensaje: 'Copiá o pegá la dirección primero.', ...fakeSettings }
    const cal = { id: `cal${Date.now()}`, nombre: 'Matemática 5°B', avisos: true, proximos: 3, actualizado: Date.now(), error: null }
    fakeSettings = { ...fakeSettings, agenda: { ...fakeSettings.agenda, calendarios: [...fakeSettings.agenda.calendarios, cal] } }
    return { ok: true, mensaje: '¡Listo! Sumé «Matemática 5°B»: tiene 3 cosas en los próximos 7 días.', ...fakeSettings }
  },
  clipboardCalendar: async () => ({ encontrada: false }),
  readClassroom: async () => {
    await wait(900)
    fakeSettings = {
      ...fakeSettings,
      agenda: { ...fakeSettings.agenda, classroom: { ...fakeSettings.agenda.classroom, estado: 'ok', tareas: 3, conFecha: 2, leido: Date.now(), extension: { ...fakeSettings.agenda.classroom.extension, conectada: true } } }
    }
    return { ...fakeSettings, mensaje: 'Leí tus Pendientes: tenés 3 tareas.' }
  },
  pomodoro: async (accion) => ({ ...fakeSettings, mensaje: `En la app de escritorio haría «${accion}».` }),
  syllabus: async ({ accion, materia, texto, indice, visto } = {}) => {
    if (accion === 'guardar') {
      const temas = parseSyllabus(texto)
      if (temas.length) fakeTemario = { materia: materia || null, temas: temas.map((t) => ({ texto: t, visto: false, auto: false, cuando: null })) }
    }
    if (accion === 'marcar' && fakeTemario?.temas[indice]) fakeTemario.temas[indice] = { ...fakeTemario.temas[indice], visto, auto: false }
    if (accion === 'borrar') fakeTemario = null
    fakeSettings = { ...fakeSettings, estudio: fakeStudy() }
    return { ...fakeSettings, mensaje: accion === 'guardar' ? `Anoté ${fakeTemario?.temas.length ?? 0} temas.` : null }
  },
  clearStudy: async () => {
    fakeSessions.length = 0
    fakeSettings = { ...fakeSettings, estudio: fakeStudy() }
    return { ...fakeSettings, mensaje: 'Borré tu historial de estudio.' }
  },
  pomodoroAdvice: async () => {
    await wait(700)
    return { ia: false, consejos: blockTips(buildPlan({ minutos: fakePomodoro.minutos, metodo: fakePomodoro.metodo, materia: fakePomodoro.materia || null })) }
  },
  searchApps: async () => {
    await wait(600)
    return { ...fakeSettings, mensaje: `Encontré ${fakeSettings.apps.lista.length} apps en tu compu.` }
  },
  readMails: async () => {
    await wait(700)
    fakeSettings = { ...fakeSettings, agenda: { ...fakeSettings.agenda, mails: { ...fakeSettings.agenda.mails, estado: 'ok', sinLeer: 4, cuentas: ['lauti@gmail.com'], leido: Date.now() } } }
    return { ...fakeSettings, mensaje: 'Miré tu Gmail: tenés 4 mails sin leer.' }
  },
  openExtensionFolder: async () => {},
  copyExtensionsAddress: async () => {},
  removeCalendar: async (id) => (fakeSettings = { ...fakeSettings, agenda: { ...fakeSettings.agenda, calendarios: fakeSettings.agenda.calendarios.filter((c) => c.id !== id) } }),
  calendarAlerts: async (id, on) =>
    (fakeSettings = { ...fakeSettings, agenda: { ...fakeSettings.agenda, calendarios: fakeSettings.agenda.calendarios.map((c) => (c.id === id ? { ...c, avisos: on } : c)) } }),
  openGoogleCalendar: async () => window.open('https://calendar.google.com/calendar/r/settings', '_blank'),
  openLinkedIn: async () => window.open('https://www.linkedin.com', '_blank'),
  previewNews: async () => (
    await wait(600),
    {
      ok: true,
      titulares: [
        { titulo: 'Así va a estar el tiempo en Buenos Aires este fin de semana', fuente: 'Infobae' },
        { titulo: 'Arrancó la inscripción a las becas para estudiantes secundarios', fuente: 'TN' },
        { titulo: 'Cómo ver el eclipse de esta semana sin dañarse la vista', fuente: 'Infobae' }
      ]
    }
  ),
  whatsapp: async ({ accion } = {}) => {
    if (accion === 'borrar') {
      fakeSettings = { ...fakeSettings, whatsapp: { ...fakeSettings.whatsapp, configurado: false, tieneNumero: false, termina: '', tieneClave: false } }
      return { ...fakeSettings, mensaje: 'Listo, borré tu número y la clave de WhatsApp de esta compu.' }
    }
    if (accion === 'activar') window.open('https://wa.me/34684770005', '_blank')
    if (accion === 'probar') {
      await wait(700)
      fakeSettings = { ...fakeSettings, whatsapp: { ...fakeSettings.whatsapp, ultimo: { ok: true, at: new Date().toISOString() } } }
      return { ...fakeSettings, mensaje: '¡Te lo mandé! Fijate en tu WhatsApp.' }
    }
    return { ...fakeSettings, mensaje: accion === 'portapapeles' ? 'No encontré la clave en lo que copiaste.' : null }
  },
  forgetMemory: async ({ que } = {}) => {
    fakeSettings = { ...fakeSettings, memoria: que === 'todo' ? { charlas: 0, personales: 0, datos: [], dias: [] } : { ...fakeSettings.memoria, charlas: 0, dias: [] } }
    return { ...fakeSettings, mensaje: que === 'todo' ? 'Listo, me olvidé de todo.' : 'Listo, me olvidé de nuestras charlas.' }
  },
  clearWork: async () => {
    fakeSettings = { ...fakeSettings, trabajo: { ...fakeSettings.trabajo, habilitado: false, trabaja: null, perfilesActivos: [], descripcionLibre: '', proyectos: [], fuentesConocimiento: [], buscandoTrabajo: false, deteccion: {} } }
    return { ...fakeSettings, mensaje: 'Borré los datos del Modo Trabajo.' }
  },
  onView: () => () => {}
}

// La ventanita en el navegador: los avisos de prueba van por acá (también los usa la demo de la isla)
const previewListeners = new Set()
const previewEmit = (event) => previewListeners.forEach((fn) => fn(event))
const previewParams = new URLSearchParams(location.search)

// Unas cosas agendadas de ejemplo para el calendario de la isla
function fakeAgenda(year, month) {
  const at = (day, h, m, texto) => ({ cuando: new Date(year, month, day, h ?? 0, m ?? 0).toISOString(), conHora: h != null, texto })
  const today = new Date()
  const t = today.getFullYear() === year && today.getMonth() === month ? today.getDate() : 12
  return [
    at(Math.max(1, t - 6), 18, 0, 'Clase de inglés'),
    at(t, 10, 30, 'Entregar el TP de Física'),
    at(t, 19, 0, 'Cumple de Sofi'),
    at(Math.min(28, t + 2), null, null, 'Parcial de Química'),
    at(Math.min(28, t + 5), 9, 0, 'Turno con el dentista'),
    at(Math.min(28, t + 9), 16, 0, 'Reunión del grupo')
  ]
}

// En la vista previa no hay ventana que se mueva: la Pixie de la esquina «vuela» desde donde la soltaste
// moviendo la página (con requestAnimationFrame, para que se pueda grabar cuadro por cuadro).
function previewFly(at) {
  const start = performance.now()
  const go = () => {
    const root = document.querySelector('.pixie.is-corner')
    const face = root?.querySelector('.face')
    if (!root || !face) return requestAnimationFrame(go)
    const r = face.getBoundingClientRect()
    const dx = at.x - (r.left + r.width / 2)
    const dy = at.y - (r.top + r.height / 2)
    const ms = 680
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / ms)
      const u = t - 1
      const k = 1 + 1.4 * u * u * u + 0.4 * u * u
      root.style.transform = t >= 1 ? '' : `translate(${dx * (1 - k)}px, ${dy * (1 - k)}px)`
      if (t < 1) requestAnimationFrame(step)
    }
    step()
  }
  go()
}

// Arrastrar la Pixie de la esquina en la vista previa: si la soltás arriba al medio, vuelve a la isla
function previewDrag() {
  let drag = null
  const near = (r) => r.top < 90 && Math.abs(r.left + r.width / 2 - window.innerWidth / 2) < Math.max(160, window.innerWidth * 0.14)
  document.addEventListener('pointerdown', (e) => {
    const face = e.target.closest?.('.pixie.is-corner .face')
    if (!face || e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY, root: face.closest('.pixie'), face, hint: false }
  })
  document.addEventListener('pointermove', (e) => {
    if (!drag) return
    drag.root.style.transform = `translate(${e.clientX - drag.x}px, ${e.clientY - drag.y}px)`
    const hint = near(drag.face.getBoundingClientRect())
    if (hint !== drag.hint) {
      drag.hint = hint
      previewEmit({ type: 'pegar', cerca: hint })
    }
  })
  document.addEventListener('pointerup', () => {
    if (!drag) return
    const { root, hint } = drag
    drag = null
    if (hint) {
      root.style.transform = ''
      previewEmit({ type: 'pegar', cerca: false })
      previewEmit({ type: 'forma', forma: 'isla' })
    } else {
      root.style.transform = ''
    }
  })
}
if (!window.pixie) {
  previewDrag()
  window.__pixieEmit = previewEmit // para las demos: simular avisos, la batería, etc.
}

const preview = {
  ask: async (text) => ({
    text: `Vista de prueba: en la app de escritorio haría «${text}».`,
    face: 'happy'
  }),
  confirm: async () => ({ text: 'Listo.', face: 'happy' }),
  // ?reposo=reloj o ?reposo=resumen para ver la pantalla de reposo al diseñar
  info: async () => ({
    shortcut: 'Ctrl+Espacio',
    version: 'navegador',
    pantallaReposo: previewParams.get('reposo') ?? 'cara',
    clima: { temp: 23, icon: 'sol' },
    // ?forma=esquina para ver la Pixie de la esquina; ?bateria=15 o ?bateria=no (compu de escritorio)
    forma: previewParams.get('forma') === 'esquina' ? 'esquina' : 'isla',
    bateria: previewParams.get('bateria') === 'no' ? null : { nivel: Number(previewParams.get('bateria') ?? 82), cargando: previewParams.has('cargando') },
    online: !previewParams.has('sinred')
  }),
  setMode: () => {},
  hit: () => {},
  forma: (forma, at) => {
    previewEmit({ type: 'forma', forma })
    if (forma === 'esquina' && at) previewFly(at)
  },
  agendaMes: async (year, month) => fakeAgenda(year, month),
  hide: () => {},
  show: () => {},
  menu: () => console.log('Acá aparece el menú de Pixie (en la app de escritorio).'),
  wakeLog: () => {},
  wakeLearn: () => {},
  gameResult: () => {},
  timerToggle: async () => null,
  reportError: (info) => console.error(info),
  onEvent: (fn) => {
    previewListeners.add(fn)
    return () => previewListeners.delete(fn)
  },
  // Para la demo: simular lo que manda la compu (avisos, batería…)
  emit: previewEmit,
  settings: previewSettings
}

export const api = window.pixie ?? preview
export const isPreview = !window.pixie
