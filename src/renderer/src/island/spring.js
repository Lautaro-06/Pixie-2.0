// Resortes para que la isla se mueva como un líquido: se acerca al valor nuevo con un rebotecito
// en vez de ir en línea recta. k: rigidez (más = más rápido); c: freno (menos = rebota más).

export function createSpring(value, k = 420, c = 34) {
  return { x: value, v: 0, target: value, k, c }
}

// Avanza dt milisegundos. Devuelve true si todavía se está moviendo.
export function stepSpring(s, dt) {
  let left = Math.min(dt, 64) / 1000
  while (left > 0) {
    const h = Math.min(left, 1 / 240) // pasitos cortos: estable aunque un cuadro tarde
    const a = -s.k * (s.x - s.target) - s.c * s.v
    s.v += a * h
    s.x += s.v * h
    left -= h
  }
  if (Math.abs(s.x - s.target) < 0.02 && Math.abs(s.v) < 0.2) {
    s.x = s.target
    s.v = 0
    return false
  }
  return true
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
export const lerp = (a, b, t) => a + (b - a) * t
// 0 → 1 suave entre a y b
export function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

// Cuánto se estira al tirar: libre al principio y cada vez más duro (como una gota que cuelga)
export function pullDistance(dy, max = 260) {
  if (dy <= 0) return dy * 0.15
  const d = dy < 150 ? dy : 150 + (dy - 150) * 0.55
  return Math.min(d, max)
}
