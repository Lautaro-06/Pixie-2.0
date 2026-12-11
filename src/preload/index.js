// Puente seguro: lo único que la interfaz (React) puede pedirle a la compu.
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('pixie', {
  ask: (text) => ipcRenderer.invoke('pixie:ask', String(text)),
  confirm: (yes) => ipcRenderer.invoke('pixie:confirm', Boolean(yes)),
  info: () => ipcRenderer.invoke('pixie:info'),
  setMode: (mode) => ipcRenderer.send('pixie:mode', mode),
  hide: () => ipcRenderer.send('pixie:hide'),
  show: () => ipcRenderer.send('pixie:show'),
  menu: () => ipcRenderer.send('pixie:menu'),
  // La isla: si el mouse está encima, despegarla a la esquina (o volverla) y el calendario del mes
  hit: (on) => ipcRenderer.send('pixie:hit', Boolean(on)),
  forma: (forma, at = null) => ipcRenderer.send('pixie:forma', { forma: String(forma), at: at && { x: Number(at.x), y: Number(at.y) } }),
  agendaMes: (year, month) => ipcRenderer.invoke('pixie:agenda-mes', Number(year), Number(month)),
  wakeLog: (line) => ipcRenderer.send('pixie:wake-log', String(line).slice(0, 200)),
  wakeLearn: (frames) => ipcRenderer.send('pixie:wake-learn', frames),
  gameResult: (result) => ipcRenderer.send('pixie:game-result', result),
  // Tocar el temporizador de la pantallita: pausa o sigue el Pomodoro (o el timer)
  timerToggle: () => ipcRenderer.invoke('pixie:timer-toggle'),
  // El globito: { kind, accion: 'cerrar' | 'apagar' } → lo que contesta Pixie (o null)
  noticeFeedback: (req) => ipcRenderer.invoke('pixie:notice-feedback', { kind: String(req?.kind ?? ''), accion: String(req?.accion ?? '') }),
  // Voz, sonidos y «no molestar» desde la ventanita: { voz?, sonidos?, silencio? }
  prefs: (patch) => ipcRenderer.invoke('pixie:prefs', patch),
  voice: (request) => ipcRenderer.invoke('pixie:voice', request),
  voiceStop: (id) => ipcRenderer.send('pixie:voice-stop', id),
  speaking: (on) => ipcRenderer.send('pixie:speaking', Boolean(on)),
  transcribe: (wav) => ipcRenderer.invoke('pixie:transcribe', wav instanceof Uint8Array ? wav : new Uint8Array(wav)),
  reportError: (info) =>
    ipcRenderer.send('pixie:error', { message: String(info?.message ?? info).slice(0, 500), stack: String(info?.stack ?? '').slice(0, 2000) }),
  onEvent: (callback) => {
    const handler = (_event, data) => callback(data)
    ipcRenderer.on('pixie:event', handler)
    return () => ipcRenderer.removeListener('pixie:event', handler)
  },
  // Solo responden si los pide la ventana de Ajustes (lo controla el proceso principal)
  settings: {
    get: () => ipcRenderer.invoke('ajustes:leer'),
    set: (patch) => ipcRenderer.invoke('ajustes:cambiar', patch),
    testKey: (key) => ipcRenderer.invoke('ajustes:probar-clave', key ?? null),
    saveKey: (key) => ipcRenderer.invoke('ajustes:guardar-clave', key ?? null),
    clipboardKey: () => ipcRenderer.invoke('ajustes:clave-portapapeles'),
    forgetKey: () => ipcRenderer.invoke('ajustes:borrar-clave'),
    openKeyPage: () => ipcRenderer.invoke('ajustes:abrir-ai-studio'),
    checkUpdates: () => ipcRenderer.invoke('ajustes:buscar-version'),
    installUpdate: () => ipcRenderer.invoke('ajustes:instalar-version'),
    copyReport: () => ipcRenderer.invoke('ajustes:copiar-informe'),
    openFolder: () => ipcRenderer.invoke('ajustes:abrir-carpeta'),
    testVoice: () => ipcRenderer.invoke('ajustes:probar-voz'),
    finishWelcome: () => ipcRenderer.invoke('ajustes:bienvenida-lista'),
    saveWake: (plantillas, extra) => ipcRenderer.invoke('ajustes:palabra-guardar', plantillas, extra),
    forgetWake: () => ipcRenderer.invoke('ajustes:palabra-borrar'),
    testingWake: (on) => ipcRenderer.invoke('ajustes:palabra-probando', Boolean(on)),
    wakeTemplates: () => ipcRenderer.invoke('ajustes:palabra-plantillas'),
    speak: (text) => ipcRenderer.invoke('ajustes:decir', String(text).slice(0, 400)),
    addCalendar: (url) => ipcRenderer.invoke('ajustes:calendario-agregar', url ?? null),
    clipboardCalendar: () => ipcRenderer.invoke('ajustes:calendario-portapapeles'),
    removeCalendar: (id) => ipcRenderer.invoke('ajustes:calendario-quitar', String(id)),
    calendarAlerts: (id, on) => ipcRenderer.invoke('ajustes:calendario-avisos', String(id), Boolean(on)),
    openGoogleCalendar: () => ipcRenderer.invoke('ajustes:abrir-google-calendar'),
    openLinkedIn: () => ipcRenderer.invoke('ajustes:abrir-linkedin'),
    previewNews: () => ipcRenderer.invoke('ajustes:noticias-probar'),
    readClassroom: () => ipcRenderer.invoke('ajustes:classroom-leer'),
    readMails: () => ipcRenderer.invoke('ajustes:mails-leer'),
    searchApps: () => ipcRenderer.invoke('ajustes:apps-buscar'),
    pomodoro: (accion) => ipcRenderer.invoke('ajustes:pomodoro', String(accion)),
    pomodoroAdvice: () => ipcRenderer.invoke('ajustes:pomodoro-consejos'),
    syllabus: (req) => ipcRenderer.invoke('ajustes:temario', req),
    clearStudy: () => ipcRenderer.invoke('ajustes:estudio-borrar'),
    whatsapp: (req) => ipcRenderer.invoke('ajustes:whatsapp', req),
    forgetMemory: (req) => ipcRenderer.invoke('ajustes:memoria-borrar', req),
    clearWork: () => ipcRenderer.invoke('ajustes:trabajo-borrar'),
    openExtensionFolder: () => ipcRenderer.invoke('ajustes:abrir-carpeta-extension'),
    copyExtensionsAddress: () => ipcRenderer.invoke('ajustes:copiar-direccion-extensiones'),
    onView: (callback) => {
      const handler = (_event, view) => callback(view)
      ipcRenderer.on('ajustes:vista', handler)
      return () => ipcRenderer.removeListener('ajustes:vista', handler)
    }
  }
})
