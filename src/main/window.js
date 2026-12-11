import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { noEmoji } from './speech-text.js'
import { sizesFor, islandBounds, cornerBounds, boundsAt, nearIsland, flight } from './shape.js'

// Pixie vive arriba como una isla flotante, o en la esquina de abajo a la derecha (ver shape.js).
// La ventana cambia de tamaño según lo que muestra: solo la cara, el globito, la charla, el reloj…
const SHRINK_DELAY_MS = 420 // en la isla, la ventana se achica cuando terminó la animación de adentro

let win = null
let mode = 'compact'
let forma = 'isla'
let shrinkTimer = null
let flying = null // el vuelo de la isla a la esquina
let afterFlight = null // un cambio de tamaño que llegó mientras volaba
let hitting = false // el mouse está sobre la isla (si no, los clics pasan de largo)
let onFormaChange = () => {}

export function getWindow() {
  return win
}

export function getMode() {
  return mode
}

export function getForma() {
  return forma
}

// Si la cara se cuelga o se cierra, se vuelve a cargar sola (como mucho 5 veces cada 10 minutos)
const RELOADS_ALLOWED = 5
const RELOAD_WINDOW_MS = 10 * 60 * 1000

// forma: 'isla' | 'esquina'; onForma(forma): cuando cambia sola (la despegaste o la volviste a pegar)
export function createPixieWindow({ onProblem = () => {}, forma: initial = 'isla', onForma = () => {} } = {}) {
  const { workArea } = screen.getPrimaryDisplay()
  forma = initial
  onFormaChange = onForma
  const size = sizesFor(forma).compact
  const start = forma === 'isla' ? islandBounds(workArea, size) : cornerBounds(workArea, size)
  win = new BrowserWindow({
    ...start,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    title: 'Pixie',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Pixie siempre está a la vista: que Windows no le frene las animaciones
      backgroundThrottling: false
    }
  })
  win.setAlwaysOnTop(true, 'floating')
  win.once('ready-to-show', () => win.showInactive())
  applyHit()
  watchDocking()
  // Si la cara se recarga, arranca dejando pasar los clics (hasta que el mouse entre a la isla)
  win.webContents.on('did-finish-load', () => {
    hitting = false
    applyHit()
  })

  const reloads = []
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return
    onProblem(`la cara se cerró de golpe (${details.reason})`)
    const now = Date.now()
    while (reloads.length && now - reloads[0] > RELOAD_WINDOW_MS) reloads.shift()
    if (reloads.length >= RELOADS_ALLOWED) return
    reloads.push(now)
    setTimeout(() => {
      if (!win.isDestroyed()) win.webContents.reload()
    }, 1000)
  })
  win.on('unresponsive', () => onProblem('la cara dejó de responder'))

  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

function place(bounds) {
  win.setResizable(true)
  win.setBounds(bounds)
  win.setResizable(false)
}

// Cambia de tamaño. En la esquina, mantiene fija la esquina de abajo a la derecha; en la isla, queda
// arriba al medio (crece enseguida y se achica cuando terminó la animación, para que no se corte).
export function setMode(next) {
  const sizes = sizesFor(forma)
  if (!win || !sizes[next] || next === mode) return
  if (flying) {
    afterFlight = next
    return
  }
  const before = sizes[mode] ?? sizes.compact
  mode = next
  const size = sizes[next]
  const b = win.getBounds()
  const { workArea } = screen.getDisplayMatching(b)
  if (forma === 'isla') {
    clearTimeout(shrinkTimer)
    const target = islandBounds(workArea, size)
    const grows = size.width >= before.width && size.height >= before.height
    if (grows) return place(target)
    // Mientras tanto, lo suficientemente grande para lo que se ve y lo que viene
    place(islandBounds(workArea, { width: Math.max(size.width, b.width), height: Math.max(size.height, b.height) }))
    shrinkTimer = setTimeout(() => {
      if (win && !win.isDestroyed() && mode === next && forma === 'isla') place(islandBounds(screen.getDisplayMatching(win.getBounds()).workArea, sizes[mode]))
    }, SHRINK_DELAY_MS)
    return
  }
  let x = b.x + b.width - size.width
  let y = b.y + b.height - size.height
  x = Math.min(Math.max(x, workArea.x), workArea.x + workArea.width - size.width)
  y = Math.min(Math.max(y, workArea.y), workArea.y + workArea.height - size.height)
  place({ x, y, ...size })
}

// En la isla, la ventana es más grande que lo que se ve: fuera de la isla los clics pasan a lo de atrás.
// La interfaz avisa cuando el mouse entra o sale de la isla (setHit).
function applyHit() {
  if (!win || win.isDestroyed()) return
  if (forma === 'isla' && !hitting) win.setIgnoreMouseEvents(true, { forward: true })
  else win.setIgnoreMouseEvents(false)
}

export function setHit(on) {
  if (Boolean(on) === hitting) return
  hitting = Boolean(on)
  applyHit()
}

// Cambia de forma. at: dónde soltaste la carita (al despegarla): la Pixie de la esquina aparece ahí
// y vuela sola hasta su lugar.
export function setForma(next, { at = null } = {}) {
  if (!win || win.isDestroyed() || (next !== 'isla' && next !== 'esquina') || next === forma) return false
  clearTimeout(shrinkTimer)
  afterFlight = null
  forma = next
  mode = 'compact'
  hitting = false
  applyHit()
  const display = at ? screen.getDisplayNearestPoint(at) : screen.getDisplayMatching(win.getBounds())
  const { workArea } = display
  const size = sizesFor(forma).compact
  sendEvent({ type: 'forma', forma })
  if (forma === 'isla') {
    stopFlight()
    place(islandBounds(workArea, size))
  } else {
    const to = cornerBounds(workArea, size)
    const from = at ? boundsAt(at, size, workArea) : to
    place(from)
    fly(from, to)
  }
  onFormaChange(forma)
  return true
}

function stopFlight() {
  if (flying) clearInterval(flying)
  flying = null
  const next = afterFlight
  afterFlight = null
  if (next) setMode(next)
}

// Vuela de un lugar a otro a 60 cuadros por segundo
function fly(from, to) {
  stopFlight()
  const steps = flight(from, to)
  if (!steps.length) return
  let i = 0
  flying = setInterval(() => {
    if (!win || win.isDestroyed()) return stopFlight()
    const p = steps[i++]
    win.setPosition(p.x, p.y)
    if (i >= steps.length) stopFlight()
  }, 1000 / 60)
}

// Si arrastrás la Pixie de la esquina hasta arriba al medio, se pega y vuelve a ser la isla.
// Mientras la arrastrás cerca, la cara avisa que si la soltás ahí se pega.
function watchDocking() {
  let hint = false
  win.on('move', () => {
    if (forma !== 'esquina' || flying) return
    const b = win.getBounds()
    const near = nearIsland(b, screen.getDisplayMatching(b).workArea)
    if (near !== hint) {
      hint = near
      sendEvent({ type: 'pegar', cerca: near })
    }
  })
  // 'moved' llega cuando soltás la ventana después de arrastrarla
  win.on('moved', () => {
    if (forma !== 'esquina' || flying) return
    const b = win.getBounds()
    if (hint) sendEvent({ type: 'pegar', cerca: false })
    hint = false
    if (nearIsland(b, screen.getDisplayMatching(b).workArea)) setForma('isla')
  })
}

export function showAndFocus() {
  if (!win) return
  if (!win.isVisible()) win.show()
  win.focus()
}

// Lo que dice Pixie por su cuenta (avisos y alarmas) sale sin emojis
export function sendEvent(event) {
  if (!win || win.isDestroyed()) return
  const clean = event && (event.type === 'notice' || event.type === 'alarm') ? { ...event, text: noEmoji(event.text), suggestions: event.suggestions?.map(noEmoji) } : event
  win.webContents.send('pixie:event', clean)
}
