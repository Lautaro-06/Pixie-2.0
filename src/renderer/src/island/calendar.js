// Las cuentas del calendario de la isla (la semana empieza el lunes, como en Argentina)

export const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

export const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

// Las semanas del mes (de lunes a domingo), con los días del mes anterior y el siguiente para
// completar. Siempre 6 semanas: así el calendario no cambia de alto de un mes a otro.
export function monthGrid(year, month) {
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7 // cuántos días del mes anterior van antes del 1
  const weeks = []
  for (let w = 0; w < 6; w++) {
    const week = []
    for (let i = 0; i < 7; i++) week.push(new Date(year, month, 1 - offset + w * 7 + i))
    weeks.push(week)
  }
  return weeks
}
