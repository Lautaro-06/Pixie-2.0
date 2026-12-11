import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Face from './face/Face.jsx'
import PongGame from './games/PongGame.jsx'
import Island from './island/Island.jsx'
import IslandClock from './island/IslandClock.jsx'
import { api, isPreview } from './api.js'
import { speak, stopSpeaking, beep, hasSpanishVoice, onVoicesReady, setNaturalVoice, isSpeaking } from './voice.js'
import { playSound, hasSound } from './sounds.js'
import { listen } from './audio.js'
import { startWakeListener, HandsFreeError } from './wake-listener.js'

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  )
}

function SpeakerIcon({ on }) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
      {on ? (
        <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
      ) : (
        <path d="M17 9l5 6M22 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      )}
    </svg>
  )
}

function NoteIcon({ on }) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path d="M9 17V5l10-2v12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round" />
      <circle cx="6.5" cy="17.5" r="2.5" fill="currentColor" />
      <circle cx="16.5" cy="15.5" r="2.5" fill="currentColor" />
      {!on && <path d="M3 3l18 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="currentColor" />
    </svg>
  )
}

const STARTERS = ['buen día', '¿qué tengo esta semana?', 'anotá comprar cartuchos', 'contame un chiste']
const hhmm = (ms) => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const SLEEP_AFTER_MS = 2 * 60 * 1000 // se duerme si no lo usás un rato
const SLEEP_WHEN_TIRED_MS = 45 * 1000
const WAKE_DISTANCE = 140 // se despierta si acercás el mouse
const COLLAPSE_AFTER_BLUR_MS = 10 * 1000 // si usás otra ventana, se achica cuando termina y pasa este rato
// Qué tan ancha se abre la isla para cada cosa
const ISLAND_WIDTHS = { chat: 420, notice: 400, clock: 352, game: 380 }
const MAX_VOICE_TURNS = 8 // en una charla por voz, cuántas veces seguidas te escucha sin que la vuelvas a llamar

function loadPref(key) {
  try {
    return localStorage.getItem(key) !== 'no'
  } catch {
    return true
  }
}

function savePref(key, on) {
  try {
    localStorage.setItem(key, on ? 'si' : 'no')
  } catch {
    // sin almacenamiento: la preferencia dura hasta cerrar la app
  }
}

// ¿Es el mismo micrófono? Windows le agrega «Predeterminado -» o «Comunicaciones -» adelante y el código
// del aparato atrás. null: no se sabe
function sameMic(a, b) {
  const norm = (x) =>
    String(x ?? '')
      .toLowerCase()
      .replace(/^(default|predeterminado|communications|comunicaciones)\s*-\s*/, '')
      .replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/, '')
      .trim()
  if (!norm(a) || !norm(b)) return null
  return norm(a) === norm(b)
}

export default function App() {
  const [expanded, setExpanded] = useState(false)
  const [reply, setReply] = useState(null) // { text, confirm, suggestions }
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [reaction, setReaction] = useState(null)
  const [speech, setSpeech] = useState(null)
  const [cursor, setCursor] = useState(null)
  const [asleep, setAsleep] = useState(false)
  const [voiceOn, setVoiceOn] = useState(() => loadPref('pixie.voz'))
  const [soundsOn, setSoundsOn] = useState(() => loadPref('pixie.sonidos'))
  const [booting, setBooting] = useState(true) // animación al arrancar
  const [voiceAvailable, setVoiceAvailable] = useState(hasSpanishVoice)
  const [shortcut, setShortcut] = useState('Ctrl+Espacio')
  const [notice, setNotice] = useState(null) // aviso que Pixie da por su cuenta: { text, suggestions, kind, apagable }
  const [quietUntil, setQuietUntil] = useState(0) // «no molestar» hasta esta hora (ms)
  const [clock, setClock] = useState(Date.now()) // para que «no molestar» se apague solo a su hora
  const [feeling, setFeeling] = useState('normal')
  const [standbyMode, setStandbyMode] = useState('cara') // qué muestra en reposo: cara | reloj | resumen
  const [weather, setWeather] = useState(null) // { temp, icon } para el resumen
  const [game, setGame] = useState(null) // 'pong' mientras se juega
  const [listening, setListening] = useState(false) // grabando lo que decís
  const [micLevel, setMicLevel] = useState(0)
  const [youSaid, setYouSaid] = useState(null) // lo que Pixie entendió de tu voz
  const [voiceShortcut, setVoiceShortcut] = useState(null)
  const [scene, setScene] = useState(null) // el disfraz según lo que estás haciendo: { escena, auris }
  const sceneRef = useRef(null)
  const [pomo, setPomo] = useState(null) // el Pomodoro que está andando: { fase, bloque, bloques, finAt, restanteMs, totalMs, pausado }
  const pomoRef = useRef(null)
  const [timers, setTimers] = useState([]) // los timers comunes: [{ etiqueta, finAt, restanteMs, totalMs, pausado }]
  const [wakeCfg, setWakeCfg] = useState(null) // «Pixie, ¿estás?»: { activa, plantillas, sensibilidad, pausada }
  const [wakeRestart, setWakeRestart] = useState(0)
  // Dónde vive: arriba como una isla flotante, o en la esquina. Y lo que muestra la isla.
  const [forma, setForma] = useState('isla')
  const [estado, setEstado] = useState({ bateria: null, online: true }) // la batería y la conexión
  const [clockOpen, setClockOpen] = useState(false) // tocaste la hora: el reloj y el calendario
  const [pulling, setPulling] = useState(false) // la estás tirando para despegarla
  const [dockHint, setDockHint] = useState(false) // la estás arrastrando cerca de arriba: si la soltás, vuelve a la isla
  const inputRef = useRef(null)
  const faceRef = useRef(null)
  const history = useRef([])
  const historyPos = useRef(-1)
  const lastActivity = useRef(Date.now())
  const asleepRef = useRef(false)
  const expandedRef = useRef(false)
  const gameRef = useRef(null)
  const noticeTimer = useRef(null)
  const recording = useRef(null)
  const busyRef = useRef(false)
  const listeningRef = useRef(false)
  const replyRef = useRef(null)
  busyRef.current = busy
  listeningRef.current = listening
  replyRef.current = reply
  const startListeningRef = useRef(() => {})
  const wakeRef = useRef(null) // el que escucha la palabra mágica
  const wakePaused = useRef(false) // mientras la probás en Ajustes
  const lastMic = useRef(null) // con qué micrófono escucha (para el historial)
  const wakeMic = useRef(null) // con qué micrófono grabaste tu voz
  const micWarned = useRef(null) // ya avisó que grabaste con otro micrófono
  const farLogAt = useRef(0)
  const silentRestarts = useRef(0) // veces seguidas que lo reabrió porque estaba mudo
  const away = useRef(false)
  const voiceSession = useRef(null) // charla que empezó con «Pixie, ¿estás?»: { turns }
  const onWakeRef = useRef(() => {})
  const handsFreeWarned = useRef(false)
  const micFailures = useRef(0)

  const soundsRef = useRef(soundsOn)
  soundsRef.current = soundsOn
  const sound = useCallback((name) => {
    if (soundsRef.current && hasSound(name)) playSound(name)
  }, [])

  // Reacción de la cara, con su sonido
  const react = useCallback((type) => {
    setReaction({ type, id: Date.now() + Math.random() })
    sound(type)
  }, [sound])

  // Al arrancar: aparece con un salto, abre los ojos y hace su sonidito
  useEffect(() => {
    const wakeUp = setTimeout(() => react('boot'), 250)
    const done = setTimeout(() => setBooting(false), 1000)
    return () => {
      clearTimeout(wakeUp)
      clearTimeout(done)
    }
  }, [react])

  const wake = useCallback(() => {
    lastActivity.current = Date.now()
    if (asleepRef.current) {
      asleepRef.current = false
      setAsleep(false)
      react('wake')
    }
  }, [react])

  const show = useCallback((result) => {
    if (result.game) {
      // Pixie transforma su cara en el juego
      setExpanded(false)
      setNotice(null)
      setGame(result.game)
    }
    setReply(result)
    if (result.face && result.face !== 'idle') react(result.face)
    const talkingVoice = voiceOn && voiceAvailable && result.speak !== false
    const perChar = talkingVoice ? 62 : 28
    // Mientras habla mueve la boca (con voz, todo lo que dure la frase, aunque sea larga)
    setSpeech({ id: Date.now(), ms: Math.min(talkingVoice ? 90000 : 6000, Math.max(500, result.text.length * perChar)) })
    if (result.speak === false) stopSpeaking()
    else if (voiceOn) speak(result.text, result.face)
  }, [react, voiceOn, voiceAvailable])

  const open = useCallback(() => {
    wake()
    clearTimeout(noticeTimer.current)
    setNotice(null)
    setClockOpen(false)
    setExpanded(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [wake])

  // Se achica pero sigue hablando; la última respuesta queda en el globito de arriba
  const minimize = useCallback(() => {
    lastActivity.current = Date.now()
    setExpanded(false)
    const last = replyRef.current
    if (last?.text) {
      setNotice({ text: last.text, suggestions: last.confirm ? ['sí', 'no'] : last.suggestions })
      clearTimeout(noticeTimer.current)
      noticeTimer.current = setTimeout(() => setNotice(null), Math.max(8000, last.text.length * 90))
    }
  }, [])

  const close = useCallback(() => {
    lastActivity.current = Date.now()
    setExpanded(false)
    stopSpeaking()
  }, [])

  // Con frases largas, la boca deja de moverse cuando termina de hablar (o si la cortaste)
  useEffect(() => {
    if (!speech || speech.ms <= 6000 || speech.stop) return
    let heard = false
    const started = Date.now()
    const id = setInterval(() => {
      if (isSpeaking()) heard = true
      else if (heard || Date.now() - started > 8000) {
        clearInterval(id)
        setSpeech({ id: Date.now(), ms: 0, stop: true })
      }
    }, 400)
    return () => clearInterval(id)
  }, [speech])

  // La ventana cambia de tamaño según el modo.
  const island = forma === 'isla'
  useEffect(() => {
    expandedRef.current = expanded
    api.setMode(game ? 'game' : expanded ? 'expanded' : island && clockOpen ? 'clock' : notice ? 'notice' : island && pulling ? 'pull' : 'compact')
    if (expanded) inputRef.current?.focus()
  }, [expanded, notice, game, island, clockOpen, pulling])

  // Mensajes de Pixie durante el juego (con voz si está activada)
  const sayInGame = useCallback((text) => {
    if (voiceOn) speak(text)
  }, [voiceOn])

  const endGame = useCallback((winner) => {
    setGame(null)
    lastActivity.current = Date.now()
    if (winner) api.gameResult?.({ juego: 'pong', ganador: winner })
    react(winner === 'user' ? 'love' : 'happy')
  }, [react])

  useEffect(() => {
    api.info().then((info) => {
      setShortcut(info.shortcut)
      setVoiceShortcut(info.voiceShortcut ?? null)
      setNaturalVoice(info.naturalVoice)
      setVoiceAvailable(hasSpanishVoice())
      if (info.feeling) setFeeling(info.feeling)
      if (info.pantallaReposo) setStandbyMode(info.pantallaReposo)
      if (info.clima) setWeather(info.clima)
      if (info.palabra) setWakeCfg(info.palabra)
      if (info.escena) {
        sceneRef.current = info.escena
        setScene(info.escena)
      }
      if (info.pomodoro?.activo) {
        pomoRef.current = info.pomodoro
        setPomo(info.pomodoro)
      }
      if (info.timers) setTimers(info.timers)
      if (info.silencioHasta) setQuietUntil(info.silencioHasta)
      if (info.forma) setForma(info.forma)
      if ('online' in info) setEstado({ bateria: info.bateria ?? null, online: info.online !== false })
      // La voz y los sonidos ahora viven en config.json (también se eligen en Ajustes y en el menú).
      // Si nunca se eligieron ahí, pasa lo que esta ventanita tenía guardado.
      const p = info.preferencias
      if (p?.elegidas) {
        setVoiceOn(p.voz)
        setSoundsOn(p.sonidos)
      } else if (p && (!loadPref('pixie.voz') || !loadPref('pixie.sonidos'))) {
        api.prefs?.({ voz: loadPref('pixie.voz'), sonidos: loadPref('pixie.sonidos') })
      }
    }).catch(() => {})
    const stopVoices = onVoicesReady(() => setVoiceAvailable(hasSpanishVoice()))
    const stopEvents = api.onEvent((event) => {
      if (event.type === 'open' && !gameRef.current) open()
      if (event.type === 'listen' && !gameRef.current) startListeningRef.current()
      if (event.type === 'cursor') {
        setCursor({ x: event.x, y: event.y, at: Date.now() })
        const r = faceRef.current?.getBoundingClientRect()
        if (r && asleepRef.current) {
          const dx = event.x - (window.screenX + r.left + r.width / 2)
          const dy = event.y - (window.screenY + r.top + r.height / 2)
          if (Math.hypot(dx, dy) < WAKE_DISTANCE) wake()
        }
      }
      if (event.type === 'feeling') setFeeling(event.feeling)
      if (event.type === 'ajustes' && event.pantallaReposo) setStandbyMode(event.pantallaReposo)
      if (event.type === 'ajustes' && typeof event.voz === 'boolean') {
        setVoiceOn(event.voz)
        savePref('pixie.voz', event.voz)
        if (!event.voz) stopSpeaking()
      }
      if (event.type === 'ajustes' && typeof event.sonidos === 'boolean') {
        setSoundsOn(event.sonidos)
        savePref('pixie.sonidos', event.sonidos)
      }
      if (event.type === 'silencio') setQuietUntil(event.hasta ?? 0)
      // La despegaste a la esquina o la volviste a pegar arriba
      if (event.type === 'forma') {
        setForma(event.forma === 'esquina' ? 'esquina' : 'isla')
        setClockOpen(false)
        setPulling(false)
        setDockHint(false)
      }
      if (event.type === 'estado') setEstado({ bateria: event.bateria ?? null, online: event.online !== false })
      if (event.type === 'pegar') setDockHint(Boolean(event.cerca))
      if (event.type === 'clima') setWeather({ temp: event.temp, icon: event.icon })
      // Volviste de suspender o desbloqueaste la compu: el micrófono suele quedar muerto, se reabre
      if (event.type === 'microfono') {
        if (!listeningRef.current) {
          api.wakeLog?.(`${event.motivo ?? 'volviste'}: vuelvo a abrir el micrófono`)
          setWakeRestart((n) => n + 1)
        }
      }
      // Cambió lo que estás haciendo: anteojos 3D, auriculares, la compu…
      if (event.type === 'escena') {
        const next = { escena: event.escena ?? null, auris: Boolean(event.auris) }
        sceneRef.current = next
        setScene(next)
      }
      // El Pomodoro cambió de fase, se pausó o terminó: termina un bloque → sonido de victoria
      if (event.type === 'pomodoro') {
        const prev = pomoRef.current
        const next = event.activo ? event : null
        if (next && prev?.fase === 'estudio' && next.fase !== 'estudio') sound('victory')
        else if (next?.fase === 'estudio' && (!prev || prev.fase !== 'estudio')) sound('focus')
        else if (next && prev && next.pausado !== prev.pausado) sound('pause')
        pomoRef.current = next
        setPomo(next)
        if (next) wake()
      }
      if (event.type === 'pomodoro-fin' && event.completo) sound('victory')
      if (event.type === 'timers') setTimers(event.timers ?? [])
      if (event.type === 'palabra') {
        wakePaused.current = Boolean(event.pausada)
        // Si es la misma voz grabada, no vuelve a abrir el micrófono
        setWakeCfg((old) => (old && old.activa === event.activa && old.sensibilidad === event.sensibilidad && old.huella === event.huella ? old : event))
      }
      // "Probar voz" desde los ajustes: habla aunque la voz esté apagada
      if (event.type === 'prueba-voz') speak(event.text, 'happy')
      if (event.type === 'presence') {
        // Solo deja de esperar «Pixie, ¿estás?» con la compu bloqueada: si no tocás el teclado
        // (mirando un video, desde la cama) igual la tenés que poder llamar
        away.current = Boolean(event.away && event.bloqueada)
        // Mirando una peli, escuchando música o estudiando no tocás el teclado: igual te acompaña despierto
        if (event.away && (event.bloqueada || (!sceneRef.current?.escena && !pomoRef.current))) {
          asleepRef.current = true
          setAsleep(true)
        } else {
          wake()
        }
      }
      // Pixie habla por su cuenta: aparece arriba de la cara sin sacarte el teclado
      if (event.type === 'notice') {
        wake()
        setClockOpen(false)
        const about = { kind: event.kind, apagable: Boolean(event.apagable) }
        if (expandedRef.current) {
          setReply({ text: event.text, suggestions: event.suggestions, ...about })
        } else {
          setNotice({ text: event.text, suggestions: event.suggestions, ...about })
          clearTimeout(noticeTimer.current)
          noticeTimer.current = setTimeout(() => setNotice(null), Math.max(8000, event.text.length * 90))
        }
        if (event.face && event.face !== 'idle') react(event.face)
        else sound('notice')
        const withVoice = voiceOn && event.voice !== false
        setSpeech({ id: Date.now(), ms: Math.min(withVoice ? 90000 : 6000, Math.max(600, event.text.length * (withVoice ? 62 : 45))) })
        if (voiceOn && event.voice !== false) speak(event.text, event.face)
      }
      if (event.type === 'alarm') {
        open()
        setReply({ text: event.text, suggestions: event.suggestions })
        react('alarm')
        beep()
        setSpeech({ id: Date.now(), ms: 2500 })
        if (voiceOn) setTimeout(() => speak(event.text), 900)
      }
    })
    return () => {
      stopVoices()
      stopEvents()
    }
  }, [open, react, sound, voiceOn, wake])

  // Si no lo usás por un rato, se duerme.
  useEffect(() => {
    const id = setInterval(() => {
      const after = feeling === 'cansado' ? SLEEP_WHEN_TIRED_MS : SLEEP_AFTER_MS
      // Si estás viendo algo, trabajando o jugando, te acompaña despierto (con su disfraz)
      const company = Boolean(sceneRef.current?.escena || sceneRef.current?.auris || pomoRef.current) && !away.current
      if (!expanded && !notice && !game && !clockOpen && !company && !asleepRef.current && Date.now() - lastActivity.current > after) {
        asleepRef.current = true
        setAsleep(true)
      }
    }, 5000)
    return () => clearInterval(id)
  }, [expanded, notice, feeling, game, clockOpen])

  // El reloj de la isla se cierra solo si te vas a otra ventana
  useEffect(() => {
    if (!clockOpen || isPreview) return
    let timer = null
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(() => !document.hasFocus() && setClockOpen(false), 1500)
    }
    const back = () => clearTimeout(timer)
    window.addEventListener('blur', later)
    window.addEventListener('focus', back)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', later)
      window.removeEventListener('focus', back)
    }
  }, [clockOpen])

  // «No molestar» se apaga solo a su hora: mira el reloj cada medio minuto mientras está prendido
  useEffect(() => {
    if (!quietUntil) return
    const id = setInterval(() => setClock(Date.now()), 30000)
    return () => clearInterval(id)
  }, [quietUntil])
  const quiet = quietUntil > clock

  async function toggleQuiet() {
    lastActivity.current = Date.now()
    const r = await api.prefs?.({ silencio: quiet ? 0 : 60 })
    setClock(Date.now())
    if (r) setQuietUntil(r.silencioHasta ?? 0)
  }

  // El globito: cerrarlo le dice a Pixie que ese aviso no te sirvió; «No me digas más esto» lo apaga
  function dismissNotice() {
    if (notice?.kind) api.noticeFeedback?.({ kind: notice.kind, accion: 'cerrar' })
    setNotice(null)
  }

  async function muteTopic(kind, where = 'notice') {
    let r = null
    try {
      r = await api.noticeFeedback?.({ kind, accion: 'apagar' })
    } catch {
      // si no se pudo, el aviso queda como estaba
    }
    if (!r) return
    if (where === 'reply') {
      setReply({ text: r.text })
    } else {
      setNotice({ text: r.text })
      clearTimeout(noticeTimer.current)
      noticeTimer.current = setTimeout(() => setNotice(null), 7000)
    }
    react(r.face ?? 'wink')
  }

  useEffect(() => {
    gameRef.current = game
  }, [game])

  // Si hacés clic en otra ventana, Pixie no se calla: termina lo que está haciendo
  // (pensar, escuchar o hablar) y recién un rato después se achica.
  useEffect(() => {
    if (isPreview) return
    let timer = null
    const later = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (document.hasFocus() || gameRef.current || !expandedRef.current) return
        if (busyRef.current || listeningRef.current || isSpeaking()) return later()
        minimize()
      }, COLLAPSE_AFTER_BLUR_MS)
    }
    const onFocus = () => clearTimeout(timer)
    window.addEventListener('blur', later)
    window.addEventListener('focus', onFocus)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('blur', later)
      window.removeEventListener('focus', onFocus)
    }
  }, [minimize])

  // «Pixie, ¿estás?»: escucha todo el tiempo (en la compu) mientras esté prendido
  const wakeTemplates = wakeCfg?.activa ? wakeCfg.plantillas : null
  const wakeLearned = wakeCfg?.aprendidas
  const wakeSensitivity = wakeCfg?.sensibilidad ?? 'normal'
  wakeMic.current = wakeCfg?.micro ?? null
  useEffect(() => {
    if (isPreview || !wakeTemplates) return
    let stopped = false
    let listener = null
    let watchdog = null
    let devicesTimer = null
    // Si el micrófono se murió sin avisar, lo vuelve a abrir (antes se quedaba escuchando «nada»)
    const restart = (why) => {
      if (stopped || listeningRef.current) return
      api.wakeLog?.(why)
      setWakeRestart((n) => n + 1)
    }
    const onDevices = () => {
      clearTimeout(devicesTimer)
      devicesTimer = setTimeout(() => restart('cambiaron los micrófonos de la compu: vuelvo a abrir el que corresponde'), 1500)
    }
    navigator.mediaDevices?.addEventListener?.('devicechange', onDevices)
    startWakeListener({
      templates: wakeTemplates,
      learned: wakeLearned ?? [],
      sensibilidad: wakeSensitivity,
      onCandidate: ({ distance, limit, almost, match }) => {
        if (almost) api.wakeLog?.(`casi te escuché (distancia ${distance.total.toFixed(3)} de ${limit.total.toFixed(3)}); si lo repetís, me despierto`)
        // Algo parecido pero no tanto: queda anotado (como mucho cada 20 s) para entender por qué no te reconoce
        else if (!match && distance.total < limit.total * 2.2 && Date.now() - farLogAt.current > 20000) {
          farLogAt.current = Date.now()
          api.wakeLog?.(`oí algo parecido pero no te reconocí (distancia ${distance.total.toFixed(3)}, nombre ${distance.nombre.toFixed(3)}; necesito menos de ${limit.total.toFixed(3)} y ${limit.nombre.toFixed(3)})`)
        }
      },
      onWake: (info) => onWakeRef.current(info),
      onLost: () => !stopped && setTimeout(() => setWakeRestart((n) => n + 1), 3000)
    })
      .then((l) => {
        if (stopped) return l.stop()
        micFailures.current = 0
        listener = l
        wakeRef.current = l
        const first = l.health()
        if (first.micro !== lastMic.current) {
          lastMic.current = first.micro
          api.wakeLog?.(`escucho «Pixie, ¿estás?» con ${first.micro}`)
        }
        // Si grabaste tu voz con otro micrófono, la huella no se parece: avisa una vez por micrófono
        const recorded = wakeMic.current
        if (recorded && sameMic(recorded, first.micro) === false && micWarned.current !== first.micro) {
          micWarned.current = first.micro
          api.wakeLog?.(`grabaste tu voz con ${recorded} y ahora escucho con ${first.micro}: si no te reconozco, hay que grabarla de nuevo`)
          setNotice({ text: 'Grabaste «Pixie, ¿estás?» con otro micrófono. Si no te escucho, grabá tu voz de nuevo con este en Ajustes → Voz y escucha (son tres veces).' })
        } else if (!recorded && !micWarned.current) {
          micWarned.current = 'sin-dato'
          api.wakeLog?.('no sé con qué micrófono grabaste tu voz (se grabó antes de la 0.16.3)')
        }
        const started = performance.now()
        let statsAt = started
        watchdog = setInterval(() => {
          // Cada 15 minutos, lo que oyó (para el informe): cuántas frases, la más parecida y el volumen
          if (performance.now() - statsAt > 15 * 60 * 1000) {
            statsAt = performance.now()
            const st = l.takeStats?.()
            if (st?.frases) {
              const best = st.mejor && Number.isFinite(st.mejor.total) ? `${st.mejor.total.toFixed(3)} (te reconozco con menos de ${st.mejor.limite.toFixed(3)})` : 'ninguna (duraban muy distinto)'
              api.wakeLog?.(`en 15 min oí ${st.frases} ${st.frases === 1 ? 'frase' : 'frases'}; la más parecida a tu voz: ${best}; volumen máximo ${st.pico.toFixed(3)}`)
            } else if (st && st.pico > 0 && st.pico < 0.02) api.wakeLog?.(`en 15 min no oí ninguna frase: el micrófono llega muy bajito (máximo ${st.pico.toFixed(3)})`)
          }
          if (listeningRef.current) return // te está escuchando con este mismo audio
          const h = l.health()
          // Llega sonido de verdad: el micrófono anda
          if (performance.now() - started > 10000 && h.silencioMs === 0 && h.sinAudioMs < 1000) silentRestarts.current = 0
          const silenceLimit = 45000 * Math.min(8, 2 ** silentRestarts.current)
          if (h.terminado) restart(`${h.micro} se desconectó: lo vuelvo a abrir`)
          else if (h.sinAudioMs > 8000) restart(`no me llega audio de ${h.micro}: lo vuelvo a abrir`)
          else if (h.silencioMs > silenceLimit) {
            silentRestarts.current++
            restart(`${h.micro} está en silencio total${h.muteado ? ' (parece silenciado en Windows)' : ''}: lo vuelvo a abrir`)
          }
        }, 5000)
      })
      .catch((err) => {
        if (err instanceof HandsFreeError) {
          api.wakeLog?.(`no escucho todo el tiempo con el micrófono de los auriculares (${err.message})`)
          if (!handsFreeWarned.current) {
            handsFreeWarned.current = true
            setNotice({
              text: 'Con el micrófono de tus auriculares Bluetooth no me quedo escuchando «Pixie, ¿estás?»: tu música sonaría como una llamada. Llamame con el atajo o conectá otro micrófono.'
            })
          }
        } else {
          // Sin permiso o sin micrófono: prueba de nuevo cada vez más espaciado (hasta cada 10 minutos)
          const fails = micFailures.current++
          if (fails % 5 === 0) api.wakeLog?.(`no pude abrir el micrófono: ${err.message}`)
          if (!stopped) setTimeout(() => setWakeRestart((n) => n + 1), Math.min(30000 * 2 ** fails, 10 * 60 * 1000))
        }
      })
    return () => {
      stopped = true
      clearInterval(watchdog)
      clearTimeout(devicesTimer)
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDevices)
      listener?.stop()
      wakeRef.current = null
    }
  }, [wakeTemplates, wakeLearned, wakeSensitivity, wakeRestart])

  // No busca la frase mientras habla (para no escucharse a sí misma), te escucha, piensa o jugás
  useEffect(() => {
    if (!wakeTemplates) return
    let quietSince = 0
    let state = { listener: null, paused: null }
    const id = setInterval(() => {
      const l = wakeRef.current
      if (!l) return
      if (l !== state.listener) state = { listener: l, paused: null }
      const speaking = isSpeaking()
      if (speaking) quietSince = Date.now()
      const pause =
        listeningRef.current || busyRef.current || speaking || Date.now() - quietSince < 800 || wakePaused.current || away.current || Boolean(gameRef.current)
      if (pause !== state.paused) {
        state.paused = pause
        if (pause) l.pause()
        else l.resume()
      }
    }, 200)
    return () => clearInterval(id)
  }, [wakeTemplates])

  onWakeRef.current = (info) => {
    if (listeningRef.current || busyRef.current || gameRef.current) return
    api.wakeLog?.(`me llamaste (distancia ${info.distance.total.toFixed(3)} de ${info.limit.total.toFixed(3)}${info.repeated ? ', a la segunda' : ''})`)
    api.show?.()
    voiceSession.current = { turns: 0, frames: info.frames }
    startListeningRef.current({ byVoice: true })
  }

  // Terminó la charla por voz (no dijiste nada más): se achica y vuelve a esperar «Pixie, ¿estás?».
  // Si te habló, la última respuesta queda un rato en el globito de arriba.
  function endVoiceSession(talked) {
    voiceSession.current = null
    if (talked) minimize()
    else setExpanded(false) // la llamaste sin querer (o era la tele): se achica sin decir nada
  }

  // En una charla por voz, cuando termina de contestar te vuelve a escuchar un ratito.
  // Si no decís nada, vuelve a esperar «Pixie, ¿estás?».
  function keepListening() {
    const session = voiceSession.current
    if (!session) return
    session.turns++
    if (session.turns >= MAX_VOICE_TURNS) {
      voiceSession.current = null
      return
    }
    const started = Date.now()
    const check = () => {
      if (voiceSession.current !== session) return
      if (isSpeaking() && Date.now() - started < 30000) return setTimeout(check, 250)
      setTimeout(() => voiceSession.current === session && startListeningRef.current({ followUp: true }), 400)
    }
    setTimeout(check, 600)
  }

  const mood = busy ? 'thinking' : expanded ? 'listening' : asleep ? 'sleeping' : 'idle'
  // El temporizador de la pantallita: el del Pomodoro, o si no el timer que termina primero
  const screenTimer = useMemo(() => {
    if (pomo) {
      const { fase, bloque, bloques, finAt, restanteMs, totalMs, pausado, indice, plan } = pomo
      return { kind: 'pomodoro', fase, bloque, bloques, finAt, restanteMs, totalMs, pausado, indice, plan }
    }
    const t = timers[0]
    return t ? { kind: 'timer', etiqueta: t.etiqueta, finAt: t.finAt, restanteMs: t.restanteMs, totalMs: t.totalMs, pausado: t.pausado } : null
  }, [pomo, timers])
  // En el bloque de estudio, sin disfraces; en el descanso, anteojos de sol y un mate
  const shownScene = useMemo(() => (pomo ? (pomo.fase === 'estudio' ? null : { escena: 'descanso', auris: false }) : scene), [pomo, scene])
  // En reposo puede mostrar la hora o el resumen; mientras la usás (o hay un temporizador), siempre la cara
  const resting = !expanded && !notice && !game && !listening && !busy && !screenTimer
  const standby = useMemo(
    () => (resting && standbyMode !== 'cara' ? { mode: standbyMode, weather } : null),
    [resting, standbyMode, weather]
  )
  // Se puede tocar el temporizador cuando se ve (no mientras le hablás)
  const timerTouchable = Boolean(screenTimer) && !(pomo && pomo.fase !== 'estudio') && !expanded && !busy && !listening

  async function toggleTimer() {
    lastActivity.current = Date.now()
    try {
      await api.timerToggle?.()
    } catch {
      // si no se pudo, queda como estaba
    }
  }

  async function send(text, { spoken = false } = {}) {
    const clean = text.trim()
    if (!clean || busy) return
    if (!spoken) {
      setYouSaid(null)
      voiceSession.current = null // si escribís, deja de escucharte sola
    }
    lastActivity.current = Date.now()
    history.current = [clean, ...history.current.filter((h) => h !== clean)].slice(0, 30)
    historyPos.current = -1
    setInput('')
    setBusy(true)
    try {
      const result = await api.ask(clean)
      show(result)
      if (spoken && !result.game) keepListening()
      else voiceSession.current = null
    } catch {
      voiceSession.current = null
      show({ text: 'Algo falló adentro mío. Probá de nuevo.', face: 'confused' })
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  async function answer(yes) {
    setBusy(true)
    try {
      show(await api.confirm(yes))
    } finally {
      setBusy(false)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }

  // Hablarle: graba hasta que dejás de hablar, la IA lo pasa a texto y se manda solo.
  // byVoice: la llamaste con «Pixie, ¿estás?»; followUp: sigue la charla por voz.
  async function startListening({ byVoice = false, followUp = false } = {}) {
    if (listening || busy) return
    const quietly = byVoice || followUp // si no decís nada, no te reta: vuelve a esperar
    if (!quietly) voiceSession.current = null
    open()
    stopSpeaking()
    if (!api.transcribe) {
      show({ text: 'La voz anda en la app de escritorio.', face: 'confused' })
      return
    }
    let rec
    let loudest = 0 // para el historial: si no te escuchó, cuánto volumen llegó
    try {
      rec = await listen({
        onLevel: (l) => {
          loudest = Math.max(loudest, l)
          setMicLevel(l)
        },
        waitMs: followUp ? 5000 : 6000,
        tap: wakeRef.current
      })
    } catch {
      voiceSession.current = null
      show({ text: 'No pude usar el micrófono. Fijate en Configuración de Windows → Privacidad → Micrófono que las apps de escritorio tengan permiso.', face: 'confused' })
      return
    }
    recording.current = rec
    setListening(true)
    sound('wake')
    const { wav, heard } = await rec.done
    recording.current = null
    setListening(false)
    setMicLevel(0)
    if (!wav) {
      if (byVoice && !heard) api.wakeLog?.(`me llamaste pero después no te escuché (volumen máximo ${loudest.toFixed(3)})`)
      if (quietly) endVoiceSession(followUp)
      else if (!heard) show({ text: 'No te escuché. Tocá el micrófono y hablame.', face: 'confused' })
      return
    }
    setBusy(true)
    let result
    try {
      result = await api.transcribe(wav)
    } catch {
      result = { error: 'Algo falló adentro mío. Probá de nuevo.' }
    }
    setBusy(false)
    if (result.error) {
      voiceSession.current = null
      return show({ text: result.error, face: 'confused' })
    }
    if (!result.text) {
      if (followUp) return endVoiceSession(true)
      return show({ text: 'No te entendí bien. ¿Me lo repetís?', face: 'confused' })
    }
    setYouSaid(result.text)
    // Te despertó y entendió el pedido: era tu voz llamándola. Aprende esa forma de decirlo.
    const session = voiceSession.current
    if (session?.frames && session.turns === 0) {
      api.wakeLearn?.(session.frames.map((f) => Array.from(f)))
      session.frames = null
    }
    send(result.text, { spoken: true })
  }
  startListeningRef.current = startListening

  function stopListening(keep = true) {
    if (keep) recording.current?.stop()
    else recording.current?.cancel()
  }

  function onKeyDown(e) {
    if (game) return // el juego maneja sus teclas
    if (e.key === 'Escape' && listening) {
      e.preventDefault()
      voiceSession.current = null
      stopListening(false)
    } else if (e.key === 'Escape' && clockOpen) {
      e.preventDefault()
      setClockOpen(false)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const list = history.current
      if (!list.length) return
      e.preventDefault()
      const next = e.key === 'ArrowUp'
        ? Math.min(historyPos.current + 1, list.length - 1)
        : Math.max(historyPos.current - 1, -1)
      historyPos.current = next
      setInput(next === -1 ? '' : list[next])
    }
  }

  function toggleVoice() {
    const next = !voiceOn
    setVoiceOn(next)
    if (!next) stopSpeaking()
    savePref('pixie.voz', next)
    api.prefs?.({ voz: next })
  }

  function toggleSounds() {
    const next = !soundsOn
    setSoundsOn(next)
    savePref('pixie.sonidos', next)
    api.prefs?.({ sonidos: next })
    if (next) playSound('happy')
  }

  const chips = reply?.suggestions ?? (reply ? null : STARTERS)

  // Clic derecho en cualquier parte de Pixie: el mismo menú que el ícono al lado del reloj
  const onContextMenu = (e) => {
    if (e.target.closest('input')) return
    e.preventDefault()
    api.menu?.()
  }

  // La charla (con la barra para escribir) y el globito de los avisos: los mismos en la isla y en la esquina
  const panelEl = expanded && (
    <section className="panel" aria-label="Hablar con Pixie">
      <button type="button" className="menu-button" aria-label="Menú (ajustes, actualizaciones, cerrar)" title="Menú: ajustes, actualizaciones, cerrar" onClick={() => api.menu?.()}>
        ⋯
      </button>
      <button type="button" className="close" aria-label="Achicar (sigue hablando)" title="Achicar" onClick={minimize}>
        ×
      </button>
      <div className="bubble" aria-live="polite">
        {youSaid && !listening && <p className="said">«{youSaid}»</p>}
        {listening ? (
          <div className="listening">
            <p>{voiceSession.current?.turns === 0 ? 'Acá estoy, te escucho…' : 'Te escucho…'}</p>
            <div className="meter" aria-hidden="true">
              <span style={{ transform: `scaleX(${Math.min(1, micLevel * 12)})` }} />
            </div>
          </div>
        ) : busy ? (
          <p className="muted">Pensando…</p>
        ) : (
          <p>{reply?.text ?? 'Hola, soy Pixie. ¿Qué necesitás?'}</p>
        )}
        {reply?.confirm && !busy && !listening && (
          <div className="confirm">
            <button type="button" className="primary" onClick={() => answer(true)}>Sí, dale</button>
            <button type="button" onClick={() => answer(false)}>No</button>
          </div>
        )}
        {chips && !busy && !listening && (
          <div className="chips">
            {chips.map((c) => (
              <button key={c} type="button" className="chip" onClick={() => send(c)}>{c}</button>
            ))}
          </div>
        )}
        {reply?.apagable && !busy && !listening && (
          <button type="button" className="mute-topic" onClick={() => muteTopic(reply.kind, 'reply')}>
            No me digas más esto
          </button>
        )}
      </div>
      <form
        className="ask"
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
        }}
      >
        <input
          ref={inputRef}
          id="pixie-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Pedile algo a Pixie…"
          autoComplete="off"
          spellCheck="false"
          maxLength={500}
        />
        <button
          type="button"
          className={`mic${listening ? ' on' : ''}`}
          onClick={() => (listening ? stopListening() : startListening())}
          disabled={busy}
          aria-label={listening ? 'Dejar de escuchar' : 'Hablarle'}
          title={listening ? 'Listo' : voiceShortcut ? `Hablarle (${voiceShortcut})` : 'Hablarle'}
        >
          <MicIcon />
        </button>
        <button type="submit" disabled={busy || !input.trim()}>Enviar</button>
      </form>
      <div className="footer">
        <div className="toggles">
          <button
            type="button"
            className={`pill${voiceOn && voiceAvailable ? ' on' : ''}`}
            onClick={toggleVoice}
            aria-pressed={voiceOn}
            title={voiceAvailable ? (voiceOn ? 'Te contesto en voz alta. Tocá para que sea solo escrito.' : 'Te contesto solo escrito. Tocá para que hable.') : 'Windows no tiene una voz en español instalada'}
          >
            <SpeakerIcon on={voiceOn && voiceAvailable} />
            {voiceAvailable ? 'Voz' : 'Sin voz'}
          </button>
          <button type="button" className={`pill${soundsOn ? ' on' : ''}`} onClick={toggleSounds} aria-pressed={soundsOn} title={soundsOn ? 'Hago soniditos. Tocá para apagarlos.' : 'Sin sonidos. Tocá para prenderlos.'}>
            <NoteIcon on={soundsOn} />
            Sonidos
          </button>
          <button
            type="button"
            className={`pill${quiet ? ' on quiet' : ''}`}
            onClick={toggleQuiet}
            aria-pressed={quiet}
            title={quiet ? `No te hablo por mi cuenta hasta las ${hhmm(quietUntil)}. Tocá para que vuelva a hablar.` : 'No te hablo por mi cuenta durante 1 hora (los recordatorios, igual).'}
          >
            <MoonIcon />
            {quiet ? `Hasta ${hhmm(quietUntil)}` : 'No molestar'}
          </button>
        </div>
        <span className="hint">{wakeTemplates ? 'Decí «Pixie, ¿estás?»' : voiceShortcut ? `${voiceShortcut}: hablar` : 'Esc: cerrar'}</span>
      </div>
    </section>
  )

  const noticeEl = !expanded && notice && (
    <section className="notice" aria-live="polite" onClick={open}>
      <p>{notice.text}</p>
      {notice.suggestions && (
        <div className="chips">
          {notice.suggestions.map((c) => (
            <button
              key={c}
              type="button"
              className="chip"
              onClick={(e) => {
                e.stopPropagation()
                open()
                send(c)
              }}
            >
              {c}
            </button>
          ))}
        </div>
      )}
      {notice.apagable && (
        <button
          type="button"
          className="mute-topic"
          onClick={(e) => {
            e.stopPropagation()
            muteTopic(notice.kind)
          }}
        >
          No me digas más esto
        </button>
      )}
      <button
        type="button"
        className="close"
        aria-label="Cerrar aviso"
        title="Cerrar (lo voy a decir menos seguido)"
        onClick={(e) => {
          e.stopPropagation()
          dismissNotice()
        }}
      >
        ×
      </button>
    </section>
  )

  if (island) {
    const view = game === 'pong' ? 'game' : expanded ? 'chat' : clockOpen ? 'clock' : notice ? 'notice' : null
    const body =
      view === 'game' ? (
        <div className="island-game">
          <PongGame say={sayInGame} onExit={endGame} />
        </div>
      ) : view === 'chat' ? panelEl : view === 'clock' ? <IslandClock /> : view === 'notice' ? noticeEl : null
    return (
      <div className={`pixie is-island${expanded ? ' is-expanded' : ''}`} onKeyDown={onKeyDown} onContextMenu={onContextMenu}>
        <Island
          face={{ mood, reaction, speech, cursor, feeling, scene: shownScene, timer: screenTimer }}
          faceRef={faceRef}
          estado={estado}
          quiet={quiet}
          quietUntil={quietUntil}
          body={body}
          bodyKey={view}
          bodyWidth={ISLAND_WIDTHS[view] ?? 400}
          active={clockOpen ? 'clock' : null}
          onFace={() => {
            lastActivity.current = Date.now()
            if (game) return
            if (clockOpen) setClockOpen(false)
            else if (expanded) minimize()
            else open()
          }}
          onTime={() => {
            wake()
            if (game) return
            if (expanded) setExpanded(false)
            clearTimeout(noticeTimer.current)
            setNotice(null)
            setClockOpen((on) => !on)
          }}
          onPull={setPulling}
          onDetach={(at) => api.forma?.('esquina', at)}
          onHit={(on) => api.hit?.(on)}
        />
      </div>
    )
  }

  if (game === 'pong') {
    return (
      <div className="pixie is-corner is-game">
        <PongGame say={sayInGame} onExit={endGame} />
      </div>
    )
  }

  return (
    <div
      className={`pixie is-corner ${expanded ? 'is-expanded' : 'is-compact'}${booting ? ' is-booting' : ''}${dockHint ? ' is-docking' : ''}`}
      onKeyDown={onKeyDown}
      onContextMenu={onContextMenu}
    >
      {panelEl}
      {noticeEl}

      <div className="face" ref={faceRef} title="Arrastrame para moverme · clic derecho: menú">
        <Face mood={mood} reaction={reaction} speech={speech} cursor={cursor} feeling={feeling} standby={standby} scene={shownScene} timer={screenTimer} cell={2} />
        {timerTouchable && (
          <button
            type="button"
            className="timer-touch"
            onClick={toggleTimer}
            aria-label={screenTimer.pausado ? 'Seguir el temporizador' : 'Pausar el temporizador'}
            title={screenTimer.pausado ? 'Tocá para seguir' : 'Tocá para pausar'}
          />
        )}
      </div>

      {dockHint && !expanded && !notice && <p className="dock-hint">Soltame y vuelvo arriba</p>}
      {!expanded && !notice && !dockHint && (
        <button
          type="button"
          className={`talk${quiet ? ' is-quiet' : ''}`}
          onClick={open}
          title={quiet ? `No molestar hasta las ${hhmm(quietUntil)}: no te hablo por mi cuenta (los recordatorios, igual). Llamame con ${shortcut}.` : wakeTemplates ? `O con ${shortcut}` : undefined}
        >
          {quiet && <MoonIcon />}
          {quiet ? `Silencio hasta ${hhmm(quietUntil)}` : wakeTemplates ? '«Pixie, ¿estás?»' : shortcut}
        </button>
      )}
    </div>
  )
}
