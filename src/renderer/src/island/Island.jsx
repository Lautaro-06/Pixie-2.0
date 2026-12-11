import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Face from '../face/Face.jsx'
import { WIDTH, HEIGHT } from '../face/draw.js'
import { ledGeometry } from '../face/led.js'
import { createSpring, stepSpring, clamp, lerp, smooth, pullDistance } from './spring.js'
import { BatteryIcon, WifiIcon, MoonIcon } from './icons.jsx'

// La isla flotante: una pastilla negra arriba al medio de la pantalla, con la batería y la conexión
// a la izquierda, la hora a la derecha y los ojitos de Pixie en el medio. Se abre hacia abajo como
// un líquido para los avisos, la charla, el reloj con el calendario y el juego.
// Si mantenés apretada la carita y tirás para abajo, se estira como una gota y se despega: Pixie
// pasa a la esquina de la pantalla.

export const BAR_H = 40 // alto de la pastilla
export const ISLAND_TOP = 8 // cuánto lugar deja arriba (dentro de la ventana)
export const ISLAND_CELL = 0.8 // cada LED de la carita, en píxeles de CSS (se redondea a píxeles enteros)
export const COMPACT_W = 264
const OPEN_RADIUS = 26
const HOLD_MS = 170 // cuánto mantener apretado antes de poder tirar
const DETACH_AT = 104 // cuánto tirar para que se despegue
const FACE_PAD_X = 8 // un poco de lugar alrededor de la carita para tocarla fácil
const FACE_PAD_Y = 3
// La Pixie de la esquina (con su marco), para que la gota se vaya pareciendo a ella mientras tirás
const CORNER = { w: 146, h: 82, r: 16, face: 128 }

const hhmm = (d) => d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

// La hora, que se actualiza justo cuando cambia el minuto
function useMinute() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer
    const schedule = () => {
      const d = new Date()
      timer = setTimeout(() => {
        setNow(new Date())
        schedule()
      }, 60000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 40)
    }
    schedule()
    return () => clearTimeout(timer)
  }, [])
  return now
}

function batteryText(b) {
  if (!b) return null
  return `Batería: ${b.nivel} %${b.cargando ? ' (cargando)' : b.nivel <= 20 ? ' (enchufala pronto)' : ''}`
}

// face: lo que se le pasa a la cara (mood, reaction, speech…); faceRef: el lugar de la carita
// estado: { bateria: { nivel, cargando } | null, online }; quiet / quietUntil: «no molestar»
// body: lo que se ve abierta (o null); bodyKey: qué es; bodyWidth: qué tan ancha se abre
// active: 'clock' si está abierto el reloj; onFace: tocar la carita; onTime: tocar la hora
// onPull(on): empezó o terminó de tirar; onDetach({ x, y }): la despegaste (dónde la soltaste)
// onHit(on): el mouse entró o salió de la isla (afuera, los clics pasan a lo de atrás)
export default function Island({ face, faceRef, estado, quiet, quietUntil, body, bodyKey, bodyWidth = 380, active, onFace, onTime, onPull, onDetach, onHit }) {
  const now = useMinute()
  const rootRef = useRef(null)
  const shapeRef = useRef(null)
  const bodyRef = useRef(null)
  const faceBox = useRef(null)
  const goo = useRef({})
  const [pulling, setPulling] = useState(false)
  const [held, setHeld] = useState(false)
  const [, redraw] = useState(0)
  const gesture = useRef(null)
  const detaching = useRef(false)
  const lastBody = useRef(null) // lo último que mostró abierta (para que se vea mientras se cierra)
  const raf = useRef(0)
  const callbacks = useRef({})
  callbacks.current = { onPull, onDetach, onHit }

  if (body) lastBody.current = { node: body, key: bodyKey, width: bodyWidth }
  const shown = lastBody.current
  const shownRef = useRef(null)
  shownRef.current = shown
  const pullingRef = useRef(false)

  // Los resortes: el ancho y el alto de la isla, el tirón, y el «pop» de la carita al agarrarla.
  // Arranca como una gotita redonda y se abre (al prender la compu o al volver de la esquina).
  const sim = useRef(null)
  if (!sim.current) {
    sim.current = {
      w: createSpring(BAR_H, 520, 36),
      h: createSpring(BAR_H, 380, 29),
      d: createSpring(0, 340, 24),
      dx: createSpring(0, 340, 24),
      pop: createSpring(0.6, 640, 24),
      bodyH: 0,
      lastOpen: 0,
      last: 0,
      open: false
    }
    sim.current.w.target = COMPACT_W
    sim.current.pop.target = 1
  }

  const paint = useCallback(() => {
    const s = sim.current
    const root = rootRef.current
    const shape = shapeRef.current
    const box = faceBox.current
    if (!root || !shape || !box) return
    const dpr = window.devicePixelRatio || 1
    const snap = (v) => Math.round(v * dpr) / dpr
    const geo = ledGeometry(WIDTH, HEIGHT, ISLAND_CELL, dpr)
    const W = snap(Math.max(BAR_H, s.w.x))
    const H = snap(Math.max(BAR_H - 3, s.h.x))
    const left = snap((root.clientWidth - W) / 2)
    const radius = Math.min(H / 2, s.open ? OPEN_RADIUS : BAR_H / 2)
    shape.style.width = `${W}px`
    shape.style.height = `${H}px`
    shape.style.transform = `translateX(${left}px)`
    shape.style.borderRadius = `${radius}px`

    // Lo de adentro aparece a medida que se abre (y se va mientras se cierra)
    const b = bodyRef.current
    if (b) {
      const full = s.open ? s.bodyH : s.lastOpen
      const o = full > 0 ? clamp((H - BAR_H) / full, 0, 1) : 0
      const bw = shownRef.current?.width ?? W
      b.style.opacity = String(smooth(0.5, 1, o))
      b.style.transform = `translate(${snap((W - bw) / 2)}px, ${snap((1 - o) * -10)}px)`
    }

    // La carita: en el medio de la pastilla; mientras tirás, baja con la gota y crece
    const d = s.d.x
    const t = smooth(16, 170, d)
    const fw = geo.cssWidth
    const fh = geo.cssHeight
    const cx = left + W / 2 + s.dx.x
    const cy = ISLAND_TOP + BAR_H / 2 + d
    const scale = lerp(1, CORNER.face / fw, t) * s.pop.x
    box.style.transform = `translate(${snap(cx - fw / 2 - FACE_PAD_X)}px, ${snap(cy - fh / 2 - FACE_PAD_Y)}px) scale(${scale})`

    // La gota (detrás de todo): la pastilla, un cuello que se estira y se corta, y la gota con la carita
    const g = goo.current
    const visible = d > 0.5 || Math.abs(s.dx.x) > 0.5
    if (g.svg) {
      g.svg.style.display = visible ? 'block' : 'none'
      if (visible) {
        const dw = lerp(fw + 26, CORNER.w, t)
        const dh = lerp(BAR_H, CORNER.h, t)
        const neck = Math.max(0, 30 - d * 0.23)
        g.pill.setAttribute('x', left)
        g.pill.setAttribute('y', ISLAND_TOP)
        g.pill.setAttribute('width', W)
        g.pill.setAttribute('height', BAR_H)
        g.pill.setAttribute('rx', BAR_H / 2)
        g.drop.setAttribute('x', cx - dw / 2)
        g.drop.setAttribute('y', cy - dh / 2)
        g.drop.setAttribute('width', dw)
        g.drop.setAttribute('height', dh)
        g.drop.setAttribute('rx', lerp(BAR_H / 2, CORNER.r, t))
        g.neck.setAttribute('x1', left + W / 2)
        g.neck.setAttribute('y1', ISLAND_TOP + BAR_H / 2)
        g.neck.setAttribute('x2', cx)
        g.neck.setAttribute('y2', cy)
        g.neck.setAttribute('stroke-width', neck)
        g.neck.style.display = neck > 0 ? '' : 'none'
      }
    }
  }, [])

  const frame = useCallback(
    (time) => {
      const s = sim.current
      const dt = s.last ? Math.min(64, time - s.last) : 16
      s.last = time
      const g = gesture.current
      let moving = false
      if (g?.pulling) {
        const max = Math.max(60, (rootRef.current?.clientHeight ?? 300) - ISLAND_TOP - BAR_H / 2 - CORNER.h / 2 - 6)
        s.d.x = s.d.target = pullDistance(g.dy, max)
        s.dx.x = s.dx.target = clamp(g.dx * 0.6, -90, 90)
        s.d.v = s.dx.v = 0
        moving = true
      } else {
        if (stepSpring(s.d, dt)) moving = true
        if (stepSpring(s.dx, dt)) moving = true
      }
      if (stepSpring(s.w, dt)) moving = true
      const hMoving = stepSpring(s.h, dt)
      if (hMoving) moving = true
      if (stepSpring(s.pop, dt)) moving = true
      paint()
      // Terminó de cerrarse: ya no hace falta lo de adentro
      if (!s.open && lastBody.current && !hMoving && s.h.x === BAR_H) {
        lastBody.current = null
        redraw((n) => n + 1)
      }
      // Volvió a su lugar después de tirar (sin despegarse)
      if (!g && !detaching.current && s.d.x === 0 && s.dx.x === 0 && pullingRef.current) {
        pullingRef.current = false
        setPulling(false)
        callbacks.current.onPull?.(false)
      }
      s.last = moving ? time : 0
      raf.current = moving ? requestAnimationFrame(frame) : 0
    },
    [paint]
  )

  const kick = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame(frame)
  }, [frame])

  // Abrir o cerrar según lo que tiene que mostrar
  useLayoutEffect(() => {
    const s = sim.current
    if (body) {
      s.open = true
      s.w.target = bodyWidth
      s.h.target = BAR_H + s.bodyH
    } else {
      if (s.open) s.lastOpen = s.bodyH
      s.open = false
      s.w.target = COMPACT_W
      s.h.target = BAR_H
    }
    paint()
    kick()
  }, [Boolean(body), bodyKey, bodyWidth, paint, kick]) // eslint-disable-line react-hooks/exhaustive-deps

  // Lo de adentro cambia de alto (un aviso más largo, otra vista): la isla lo sigue
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const measure = () => {
      const s = sim.current
      const h = el.offsetHeight
      if (h === s.bodyH) return
      s.bodyH = h
      if (s.open) s.h.target = BAR_H + h
      kick()
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [shown?.key, kick])

  // Si cambia el tamaño de la ventana o el zoom de Windows, se vuelve a acomodar
  useEffect(() => {
    const onResize = () => {
      paint()
      kick()
    }
    window.addEventListener('resize', onResize)
    kick()
    return () => {
      window.removeEventListener('resize', onResize)
      cancelAnimationFrame(raf.current)
      raf.current = 0
    }
  }, [paint, kick])

  // Afuera de la isla los clics pasan a lo de atrás: avisa cuando el mouse entra o sale
  useEffect(() => {
    let hit = null
    const set = (on) => {
      if (on === hit) return
      hit = on
      callbacks.current.onHit?.(on)
    }
    const move = (e) => set(Boolean(gesture.current) || Boolean(e.target?.closest?.('[data-hit]')))
    const leave = () => !gesture.current && set(false)
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseleave', leave)
    set(false)
    return () => {
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseleave', leave)
      callbacks.current.onHit?.(true)
    }
  }, [])

  // ── Tocar, mantener apretado y tirar ──
  function startPull() {
    const g = gesture.current
    if (!g || g.pulling) return
    g.pulling = true
    clearTimeout(g.hold)
    sim.current.pop.target = 1
    pullingRef.current = true
    setPulling(true)
    callbacks.current.onPull?.(true)
  }

  function onPointerDown(e) {
    if (e.button !== 0 || detaching.current) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const g = { id: e.pointerId, x0: e.screenX, y0: e.screenY, dx: 0, dy: 0, armed: false, pulling: false }
    g.hold = setTimeout(() => {
      g.armed = true
      setHeld(true)
      sim.current.pop.target = 1.14
      kick()
    }, HOLD_MS)
    gesture.current = g
    callbacks.current.onHit?.(true)
  }

  function onPointerMove(e) {
    const g = gesture.current
    if (!g || e.pointerId !== g.id) return
    g.dx = e.screenX - g.x0
    g.dy = e.screenY - g.y0
    if (!g.pulling && (g.armed ? Math.hypot(g.dx, g.dy) > 3 : g.dy > 10)) startPull()
    if (g.pulling) kick()
  }

  function finish(e, cancelled) {
    const g = gesture.current
    if (!g || e.pointerId !== g.id) return
    clearTimeout(g.hold)
    gesture.current = null
    setHeld(false)
    const s = sim.current
    s.pop.target = 1
    if (g.pulling) {
      if (!cancelled && s.d.x > DETACH_AT) {
        detaching.current = true
        callbacks.current.onDetach?.({ x: e.screenX, y: e.screenY })
        // Si por algo no se despegó, vuelve a su lugar
        setTimeout(() => {
          detaching.current = false
          kick()
        }, 1500)
      }
    } else if (!cancelled && !g.armed && Math.hypot(g.dx, g.dy) < 6) {
      onFace?.()
    }
    kick()
  }

  const b = estado?.bateria
  const online = estado?.online !== false
  return (
    <div className={`island-root${pulling ? ' is-pulling' : ''}`} ref={rootRef}>
      <svg className="island-goo" ref={(el) => (goo.current.svg = el)} aria-hidden="true">
        <defs>
          <filter id="island-goo" x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation="7" />
            <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 24 -10" />
          </filter>
        </defs>
        <g filter="url(#island-goo)">
          <rect ref={(el) => (goo.current.pill = el)} />
          <line ref={(el) => (goo.current.neck = el)} strokeLinecap="round" />
          <rect ref={(el) => (goo.current.drop = el)} />
        </g>
      </svg>

      <div className={`island-shape${shown ? ' is-open' : ''}`} ref={shapeRef} data-hit="">
        <div className="island-bar">
          {/* A la izquierda la batería (en una compu de escritorio, la conexión); a la derecha la conexión y la hora */}
          <div className="island-status" title={b ? batteryText(b) : online ? 'Conectada a internet' : 'Sin conexión a internet'}>
            {b ? (
              <span className="island-battery-wrap">
                <BatteryIcon nivel={b.nivel} cargando={b.cargando} />
                <span className="island-num">{b.nivel}%</span>
              </span>
            ) : (
              <WifiIcon online={online} />
            )}
          </div>
          <div className="island-right">
            {b && (
              <span className="island-net" title={online ? 'Conectada a internet' : 'Sin conexión a internet'}>
                <WifiIcon online={online} />
              </span>
            )}
          <button
            type="button"
            className={`island-time${active === 'clock' ? ' is-on' : ''}`}
            onClick={onTime}
            title={quiet ? `No molestar hasta las ${hhmm(new Date(quietUntil))} · tocá para ver el reloj y el calendario` : 'Ver el reloj y el calendario'}
            aria-expanded={active === 'clock'}
          >
            {quiet && (
              <span className="island-quiet">
                <MoonIcon />
              </span>
            )}
            <span className="island-num">{hhmm(now)}</span>
          </button>
          </div>
        </div>
        <div className="island-body" ref={bodyRef} style={{ width: shown?.width }}>
          {shown?.node}
        </div>
      </div>

      <div
        className={`island-face${held ? ' is-held' : ''}${pulling ? ' is-pulling' : ''}`}
        ref={(el) => {
          faceBox.current = el
          if (faceRef) faceRef.current = el
        }}
        data-hit=""
        style={{ padding: `${FACE_PAD_Y}px ${FACE_PAD_X}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
        title="Tocame para hablar · mantené apretado y tirá para abajo para despegarme"
      >
        <Face {...face} cell={ISLAND_CELL} className="island-screen" />
      </div>
    </div>
  )
}
