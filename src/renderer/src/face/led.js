// La pantallita de LEDs, nítida: dibuja la grilla de 64x32 a la resolución real de la pantalla
// (devicePixelRatio), con cada LED en píxeles enteros para que no quede borroso, y una separación
// finita entre LEDs cuando hay lugar (como una matriz de verdad). El brillo alrededor lo pone el CSS
// (drop-shadow), así que el fondo del canvas queda transparente y solo brilla lo prendido.

// cellCss: cuánto mide cada LED en píxeles de CSS; dpr: devicePixelRatio
// whole: cada LED en una cantidad entera de píxeles (para los LEDs chiquitos de la isla)
export function ledGeometry(cols, rows, cellCss, dpr = 1, whole = cellCss < 1.5) {
  // En píxeles reales. Si los LEDs son chiquitos, cada uno ocupa píxeles enteros (1, 2…): con 1,5
  // unos saldrían más gruesos que otros y la carita se vería despareja. Los grandes (la esquina)
  // pueden medir 2,5: los bordes se redondean y la diferencia de 1 píxel no se nota.
  let cell = cellCss * dpr
  if (whole || cell < 2) cell = Math.max(1, Math.round(cell))
  const width = Math.round(cols * cell)
  const height = Math.round(rows * cell)
  // Separación entre LEDs: solo si cada LED tiene 4 píxeles reales o más (si no, se vería sucio)
  const gap = cell >= 4 ? Math.max(1, Math.round(cell * 0.14)) : 0
  // Bordes de cada columna y fila redondeados a píxeles enteros: todos los LEDs nítidos, sin difuminar
  const xs = Array.from({ length: cols + 1 }, (_, i) => Math.round(i * cell))
  const ys = Array.from({ length: rows + 1 }, (_, i) => Math.round(i * cell))
  return { width, height, gap, xs, ys, cssWidth: width / dpr, cssHeight: height / dpr }
}

// Pinta los LEDs. bits: qué color tiene cada uno (0 = apagado); glow: cuánto brilla (0…1, para que
// se apaguen de a poco); palette: color por índice
export function paintLeds(ctx, geo, cols, rows, bits, glow, palette, fallback) {
  ctx.clearRect(0, 0, geo.width, geo.height)
  let fill = null
  for (let y = 0; y < rows; y++) {
    const y0 = geo.ys[y]
    const h = geo.ys[y + 1] - y0 - geo.gap
    if (h <= 0) continue
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x
      const g = glow[i]
      if (!g) continue
      const c = palette[bits[i]] ?? fallback
      if (c !== fill) {
        ctx.fillStyle = c
        fill = c
      }
      ctx.globalAlpha = g
      const x0 = geo.xs[x]
      ctx.fillRect(x0, y0, geo.xs[x + 1] - x0 - geo.gap, h)
    }
  }
  ctx.globalAlpha = 1
}
