// Dónde vive Pixie en la pantalla: arriba como una isla flotante (con la batería, la conexión,
// la hora y sus ojitos) o en la esquina de abajo a la derecha, como siempre. Acá están las cuentas
// (tamaños, posiciones y cuándo se pega de vuelta a la isla), sin nada de Electron, para probarlas.

export const FORMAS = ['isla', 'esquina']

export function formaFrom(cfg) {
  return cfg?.forma === 'esquina' ? 'esquina' : 'isla'
}

// La ventana de la isla es más grande que la isla en sí (lo que sobra es transparente y los clics
// pasan de largo): así la sombra y el resorte de la animación tienen lugar.
export const ISLAND_SIZES = {
  compact: { width: 320, height: 76 },
  notice: { width: 460, height: 300 },
  clock: { width: 400, height: 470 },
  expanded: { width: 460, height: 440 },
  game: { width: 420, height: 330 },
  pull: { width: 400, height: 330 } // mientras la arrastrás para despegarla
}

// En la esquina: un poquito más chica que antes (la cara mide 128x64 en vez de 160x80)
export const CORNER_SIZES = {
  compact: { width: 176, height: 142 },
  notice: { width: 400, height: 290 },
  game: { width: 380, height: 300 },
  expanded: { width: 420, height: 400 },
  clock: { width: 420, height: 400 },
  pull: { width: 176, height: 142 }
}

export const CORNER_MARGIN = 16
export const ISLAND_TOP = 0 // la isla se dibuja 8 px más abajo dentro de la ventana

export function sizesFor(forma) {
  return forma === 'esquina' ? CORNER_SIZES : ISLAND_SIZES
}

// Arriba al medio de la pantalla
export function islandBounds(area, size) {
  return {
    x: Math.round(area.x + (area.width - size.width) / 2),
    y: area.y + ISLAND_TOP,
    width: size.width,
    height: size.height
  }
}

// Abajo a la derecha
export function cornerBounds(area, size, margin = CORNER_MARGIN) {
  return {
    x: area.x + area.width - size.width - margin,
    y: area.y + area.height - size.height - margin,
    width: size.width,
    height: size.height
  }
}

// La esquina chiquita, centrada donde la soltaste (sin salirse de la pantalla)
export function boundsAt(point, size, area) {
  const x = Math.round(point.x - size.width / 2)
  const y = Math.round(point.y - size.height / 2)
  return {
    x: Math.min(Math.max(x, area.x), area.x + area.width - size.width),
    y: Math.min(Math.max(y, area.y), area.y + area.height - size.height),
    width: size.width,
    height: size.height
  }
}

// Si arrastrás la Pixie de la esquina hasta arriba al medio, vuelve a ser la isla.
// bounds: dónde quedó la ventana; area: la zona de trabajo de esa pantalla
export function nearIsland(bounds, area) {
  const cx = bounds.x + bounds.width / 2
  const top = bounds.y
  return top - area.y < 90 && Math.abs(cx - (area.x + area.width / 2)) < Math.max(160, area.width * 0.14)
}

// Un vuelo suave de un lugar a otro: frena al llegar con un rebotecito apenas
export function easeOutBack(t, s = 0.4) {
  const u = t - 1
  return 1 + (s + 1) * u * u * u + s * u * u
}

// Los pasos del vuelo (uno por cuadro, a 60 por segundo)
export function flight(from, to, ms = 680, fps = 60) {
  const steps = Math.max(2, Math.round((ms / 1000) * fps))
  const out = []
  for (let i = 1; i <= steps; i++) {
    const k = easeOutBack(i / steps)
    out.push({ x: Math.round(from.x + (to.x - from.x) * k), y: Math.round(from.y + (to.y - from.y) * k) })
  }
  return out
}
