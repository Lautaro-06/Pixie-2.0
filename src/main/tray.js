import { Tray, Menu, nativeImage, app, shell } from 'electron'
import trayIcon from '../../resources/tray.png?asset'
import { getWindow } from './window.js'
import { configPath } from './config.js'
import { quietText } from './notices.js'

let tray = null

const STANDBY = [
  ['cara', 'Mi carita'],
  ['reloj', 'La hora'],
  ['resumen', 'Carita, hora y clima']
]

const QUIET = [
  [30, '30 minutos'],
  [60, '1 hora'],
  [180, '3 horas'],
  ['manana', 'Hasta mañana a las 8']
]

const LEVELS = [
  ['poco', 'Poco: solo lo importante'],
  ['normal', 'Normal'],
  ['mucho', 'Mucho: charlo más seguido']
]

// El mismo menú sale del ícono al lado del reloj y de la ventanita de Pixie (botón ⋯ o clic derecho en la cara).
export function createMenus({
  onTalk,
  shortcutLabel,
  updates,
  checkUpdates,
  copyDiagnostics,
  openSettings,
  getConfig,
  setStandby,
  wake,
  hasAI,
  openHistory,
  pomodoro = null, // { status, run(accion) }: los botones del Pomodoro mientras anda
  quiet = null, // { until(), set(eleccion) }: «no molestar»
  talk = null, // { get() → { nivel, voz, sonidos }, set(patch) }: cuánto habla por su cuenta, la voz y los sonidos
  forma = null, // { get() → 'isla' | 'esquina', set(forma) }: arriba como una isla o en la esquina
  quit
}) {
  // En la app instalada, los íconos quedan fuera del paquete (app.asar.unpacked).
  tray = new Tray(nativeImage.createFromPath(trayIcon.replace('app.asar', 'app.asar.unpacked')))
  tray.setToolTip('Pixie')

  // Lo que dice el renglón de las actualizaciones según cómo vayan
  const updateItem = () => {
    const s = updates?.status()
    if (s?.state === 'ready') return { label: `Actualizar a la versión ${s.available} y reiniciar`, click: () => updates.install() }
    if (s?.state === 'downloading') return { label: `Bajando la versión ${s.available} (${s.progress} %)…`, enabled: false }
    if (s?.state === 'dev') return { label: 'Actualizaciones: solo en la app instalada', enabled: false }
    return { label: 'Buscar actualizaciones', click: () => checkUpdates?.() }
  }

  const wakeItem = () => {
    const w = wake?.status()
    if (!w?.grabada) return { label: 'Llamarme con la voz («Pixie, ¿estás?»)…', click: () => openSettings?.('ajustes/voz') }
    return { label: 'Escuchar «Pixie, ¿estás?»', type: 'checkbox', checked: w.activa, click: (item) => wake.setActive(item.checked) }
  }

  // Mientras hay un Pomodoro: pausar o seguir, saltar el descanso (o pasar a él) y terminar por hoy
  const pomodoroItems = () => {
    const st = pomodoro?.status()
    if (!st?.activo) return []
    return [
      { label: st.pausado ? 'Seguir el Pomodoro' : 'Pausar el Pomodoro', click: () => pomodoro.run(st.pausado ? 'seguir' : 'pausar') },
      { label: st.fase === 'estudio' ? 'Pasar al descanso' : 'Saltar el descanso', click: () => pomodoro.run('saltar') },
      { label: 'Terminar por hoy', click: () => pomodoro.run('terminar') },
      { type: 'separator' }
    ]
  }

  // «No molestar»: hasta cuándo, o volver a hablar
  const quietItem = () => {
    if (!quiet) return null
    const until = quiet.until()
    if (until) {
      return {
        label: `No molestar (${quietText(until)})`,
        submenu: [{ label: 'Volver a hablar', click: () => quiet.set(0) }]
      }
    }
    return { label: 'No molestar', submenu: QUIET.map(([value, label]) => ({ label, click: () => quiet.set(value) })) }
  }

  // Cuánto habla por su cuenta, y si lo dice en voz alta y con sonidos
  const talkItem = () => {
    if (!talk) return null
    const t = talk.get()
    return {
      label: 'Cuánto hablo por mi cuenta',
      submenu: [
        ...LEVELS.map(([id, label]) => ({ label, type: 'radio', checked: t.nivel === id, click: () => talk.set({ hablaPorSuCuenta: id }) })),
        { type: 'separator' },
        { label: 'Hablar en voz alta', type: 'checkbox', checked: t.voz, click: (item) => talk.set({ hablarEnVozAlta: item.checked }) },
        { label: 'Sonidos', type: 'checkbox', checked: t.sonidos, click: (item) => talk.set({ sonidos: item.checked }) },
        { type: 'separator' },
        { label: 'Elegir de qué te hablo…', click: () => openSettings?.('ajustes/avisos') }
      ]
    }
  }

  const template = (where) => {
    const win = getWindow()
    const standby = getConfig?.().pantallaReposo ?? 'cara'
    return [
      ...pomodoroItems(),
      where === 'tray' && { label: `Hablar con Pixie (${shortcutLabel()})`, click: onTalk },
      where === 'tray'
        ? { label: 'Mostrar u ocultar', click: () => (win?.isVisible() ? win.hide() : win?.showInactive()) }
        : { label: 'Esconderme un rato', click: () => win?.hide() },
      quietItem(),
      talkItem(),
      forma && (forma.get() === 'isla' ? { label: 'Llevarme a la esquina', click: () => forma.set('esquina') } : { label: 'Volver a la isla de arriba', click: () => forma.set('isla') }),
      { type: 'separator' },
      { label: 'Ajustes…', click: () => openSettings?.('ajustes') },
      { label: 'Mi estudio (seguimiento y temario)…', click: () => openSettings?.('ajustes/estudio') },
      {
        label: 'En reposo muestro',
        submenu: STANDBY.map(([id, label]) => ({ label, type: 'radio', checked: standby === id, click: () => setStandby?.(id) }))
      },
      wakeItem(),
      !hasAI?.() && { label: 'Activar la IA gratis (te explico paso a paso)…', click: () => openSettings?.('ajustes/ia') },
      { type: 'separator' },
      updateItem(),
      {
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked })
      },
      {
        label: 'Ayuda',
        submenu: [
          { label: 'Copiar informe de diagnóstico', click: () => copyDiagnostics?.() },
          { label: 'Ver lo que hice (historial)', click: () => openHistory?.() },
          { label: 'Abrir la carpeta de Pixie', click: () => shell.openPath(app.getPath('userData')) },
          { label: 'Abrir config.json', click: () => shell.openPath(configPath()) }
        ]
      },
      { label: `Pixie ${app.getVersion()}`, enabled: false },
      { type: 'separator' },
      { label: 'Cerrar Pixie', click: () => quit?.() }
    ].filter(Boolean)
  }

  const refresh = () => tray?.setContextMenu(Menu.buildFromTemplate(template('tray')))
  refresh()
  tray.on('click', onTalk)

  return {
    tray,
    refresh,
    // Desde la ventanita: aparece donde está el mouse
    popup: () => {
      const win = getWindow()
      if (win && !win.isDestroyed()) Menu.buildFromTemplate(template('window')).popup({ window: win })
    }
  }
}
