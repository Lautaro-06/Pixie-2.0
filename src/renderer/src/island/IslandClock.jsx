import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api.js'
import { renderStandby } from '../face/standby.js'
import { WIDTH, HEIGHT } from '../face/draw.js'
import { ledGeometry, paintLeds } from '../face/led.js'
import { Chevron } from './icons.jsx'
import { monthGrid, sameDay, dayKey } from './calendar.js'

// Lo que aparece al tocar la hora en la isla: el reloj grande (con LEDs, como la carita) y el
// calendario del mes, con un puntito en los días que tenés algo y lo de ese día abajo.

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const WEEK = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const hhmm = (d) => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// El reloj con LEDs: la misma pantallita de Pixie mostrando la hora y la fecha
function LedClock({ cell = 2.5 }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas.getContext('2d')
    const on = getComputedStyle(canvas).getPropertyValue('--pixel').trim() || '#9cd3ff'
    const palette = ['transparent', on]
    const glow = new Float32Array(WIDTH * HEIGHT).fill(1)
    let key = ''
    let timer
    const draw = () => {
      const dpr = window.devicePixelRatio || 1
      const geo = ledGeometry(WIDTH, HEIGHT, cell, dpr)
      if (canvas.width !== geo.width || canvas.height !== geo.height) {
        canvas.width = geo.width
        canvas.height = geo.height
        canvas.style.width = `${geo.cssWidth}px`
        canvas.style.height = `${geo.cssHeight}px`
        key = ''
      }
      const now = new Date()
      const k = `${now.getHours()}:${now.getMinutes()}:${now.getSeconds() % 2}`
      if (k !== key) {
        key = k
        const bits = renderStandby('reloj', null, now)
        for (let i = 0; i < bits.length; i++) if (bits[i]) bits[i] = 1
        paintLeds(ctx, geo, WIDTH, HEIGHT, bits, glow, palette, on)
      }
      timer = setTimeout(draw, 1000 - (now.getMilliseconds() % 1000) + 5)
    }
    draw()
    return () => clearTimeout(timer)
  }, [cell])
  return <canvas ref={ref} className="island-led-clock" style={{ width: WIDTH * cell, height: HEIGHT * cell }} role="img" aria-label={`Son las ${hhmm(new Date())}`} />
}

export default function IslandClock() {
  const today = new Date()
  const [month, setMonth] = useState(() => ({ y: today.getFullYear(), m: today.getMonth() }))
  const [selected, setSelected] = useState(() => new Date(today.getFullYear(), today.getMonth(), today.getDate()))
  const [events, setEvents] = useState([])

  // Lo agendado en el mes que estás mirando
  useEffect(() => {
    let alive = true
    Promise.resolve(api.agendaMes?.(month.y, month.m))
      .then((list) => alive && setEvents(Array.isArray(list) ? list : []))
      .catch(() => alive && setEvents([]))
    return () => {
      alive = false
    }
  }, [month.y, month.m])

  const byDay = useMemo(() => {
    const map = new Map()
    for (const e of events) {
      const k = dayKey(new Date(e.cuando))
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(e)
    }
    return map
  }, [events])

  const weeks = useMemo(() => monthGrid(month.y, month.m), [month.y, month.m])
  const dayEvents = byDay.get(dayKey(selected)) ?? []
  const move = (delta) =>
    setMonth(({ y, m }) => {
      const d = new Date(y, m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  const isToday = sameDay(selected, today)

  return (
    <div className="island-clock">
      <LedClock />
      <div className="cal" role="group" aria-label="Calendario">
        <div className="cal-head">
          <button type="button" className="cal-nav" onClick={() => move(-1)} aria-label="Mes anterior">
            <Chevron dir="left" />
          </button>
          <span className="cal-title">
            {MONTHS[month.m]} {month.y}
          </span>
          <button type="button" className="cal-nav" onClick={() => move(1)} aria-label="Mes siguiente">
            <Chevron dir="right" />
          </button>
        </div>
        <div className="cal-grid">
          {WEEK.map((w, i) => (
            <span key={`w${i}`} className="cal-week">
              {w}
            </span>
          ))}
          {weeks.flat().map((d) => {
            const k = dayKey(d)
            const out = d.getMonth() !== month.m
            const has = byDay.has(k)
            const cls = ['cal-day', out && 'is-out', sameDay(d, today) && 'is-today', sameDay(d, selected) && 'is-selected', has && 'has-events'].filter(Boolean).join(' ')
            return (
              <button
                key={k}
                type="button"
                className={cls}
                onClick={() => {
                  setSelected(d)
                  if (out) setMonth({ y: d.getFullYear(), m: d.getMonth() })
                }}
                aria-label={`${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}${has ? ', tenés algo agendado' : ''}`}
                aria-pressed={sameDay(d, selected)}
              >
                {d.getDate()}
              </button>
            )
          })}
        </div>
      </div>
      <div className="cal-day-list" aria-live="polite">
        <p className="cal-day-title">{isToday ? 'Hoy' : `${DAYS[selected.getDay()]} ${selected.getDate()} de ${MONTHS[selected.getMonth()]}`}</p>
        {dayEvents.length ? (
          <ul>
            {dayEvents.slice(0, 3).map((e, i) => (
              <li key={i}>
                <span className="cal-hour">{e.conHora ? hhmm(new Date(e.cuando)) : 'Todo el día'}</span>
                <span className="cal-text">{e.texto}</span>
              </li>
            ))}
            {dayEvents.length > 3 && <li className="cal-more">y {dayEvents.length - 3} más</li>}
          </ul>
        ) : (
          <p className="cal-empty">{isToday ? 'No tenés nada agendado para hoy.' : 'Nada agendado ese día.'}</p>
        )}
      </div>
    </div>
  )
}
