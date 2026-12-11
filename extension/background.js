// Pixie para Chrome: se conecta con la app de Pixie (en la misma compu) y hace
// lo que Pixie le pide en YouTube, Gmail, Classroom o la página abierta. Solo actúa
// cuando Pixie se lo pide; lo que lee va solo a Pixie, en tu compu.
import { readLinkedInInvitationsPage } from './linkedin.js'

const PIXIE_URL = 'ws://127.0.0.1:47631'
let ws = null

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return
  try {
    ws = new WebSocket(PIXIE_URL)
  } catch {
    return
  }
  // Le cuenta a Pixie en qué navegador está (para abrir ese si hace falta)
  const navegador = /\bEdg\//.test(navigator.userAgent) ? 'edge' : 'chrome'
  ws.onopen = () => ws.send(JSON.stringify({ type: 'hola', version: chrome.runtime.getManifest().version, navegador }))
  ws.onmessage = async (event) => {
    let msg
    try {
      msg = JSON.parse(event.data)
    } catch {
      return
    }
    if (!msg.id) return
    try {
      const result = await handle(msg.cmd, msg.args || {})
      ws?.send(JSON.stringify({ id: msg.id, ok: true, result }))
    } catch (err) {
      ws?.send(JSON.stringify({ id: msg.id, ok: false, error: err.message }))
    }
  }
  ws.onclose = () => {
    ws = null
  }
  ws.onerror = () => {}
}

// Mantiene la conexión viva y reintenta si Pixie se abrió después que Chrome
setInterval(() => {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }))
  else connect()
}, 20000)
chrome.alarms.create('pixie', { periodInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener(connect)
chrome.runtime.onStartup.addListener(connect)
chrome.runtime.onInstalled.addListener(connect)
connect()

// ───────────── Pedidos de Pixie ─────────────

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  return tab
}

async function findTab(match, preferAudible = false) {
  const active = await activeTab()
  if (active && match(active.url || '')) return active
  const tabs = (await chrome.tabs.query({})).filter((t) => match(t.url || ''))
  return (preferAudible && tabs.find((t) => t.audible)) || tabs[0] || null
}

async function run(tabId, func, args = []) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func, args })
  return res?.result
}

const YOUTUBE = /^https:\/\/(www\.|m\.)?youtube\.com\//
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Espera a que la pestaña termine de cargar (o un máximo)
function loaded(tabId, timeout = 15000) {
  return new Promise((resolve) => {
    const done = () => {
      chrome.tabs.onUpdated.removeListener(listener)
      clearTimeout(timer)
      resolve()
    }
    const listener = (id, info) => id === tabId && info.status === 'complete' && done()
    const timer = setTimeout(done, timeout)
    chrome.tabs.onUpdated.addListener(listener)
  })
}

// Repite una función en la página hasta que devuelva algo (YouTube carga de a poco)
async function poll(tabId, func, args = [], tries = 25, every = 400, accept = (r) => r) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await run(tabId, func, args)
      if (accept(r)) return r
    } catch {
      // la página todavía está cambiando
    }
    await sleep(every)
  }
  return null
}

// Usa la pestaña de YouTube que ya tenés (si hay) en vez de abrir otra
async function youtubeTab(url) {
  const tab = await findTab((u) => YOUTUBE.test(u), true)
  if (!tab) return chrome.tabs.create({ url, active: true })
  await chrome.windows.update(tab.windowId, { focused: true })
  return chrome.tabs.update(tab.id, { url, active: true })
}

// Abre el video y se asegura de que suene
async function play(tabId, videoId) {
  await chrome.tabs.update(tabId, { url: `https://www.youtube.com/watch?v=${videoId}` })
  await loaded(tabId)
  return poll(tabId, ensurePlaying, [], 15, 500)
}

async function handle(cmd, args) {
  // "poné goteo de duki": busca, elige el primer video y lo reproduce
  if (cmd === 'reproducir') {
    const q = String(args.consulta ?? '').slice(0, 200)
    const tab = await youtubeTab(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D`)
    await loaded(tab.id)
    const videos = await poll(tab.id, listVideos)
    if (!videos?.length) throw new Error(`No encontré videos de «${q}».`)
    const first = videos[0]
    const playing = await play(tab.id, first.videoId)
    return { ok: true, title: first.title, channel: first.channel, playing: Boolean(playing) }
  }
  // "poné el segundo": el video número N de la lista que estás viendo
  if (cmd === 'youtube_click') {
    const tab = await findTab((u) => YOUTUBE.test(u), true)
    if (!tab) throw new Error('No tenés YouTube abierto en Chrome.')
    const videos = await poll(tab.id, listVideos, [], 5)
    const n = Math.max(1, Math.round(Number(args.n) || 1))
    const video = videos?.[n - 1]
    if (!video) throw new Error(videos?.length ? `En la lista hay ${videos.length} videos.` : 'No veo videos en la página de YouTube.')
    const playing = await play(tab.id, video.videoId)
    return { ok: true, title: video.title, channel: video.channel, playing: Boolean(playing) }
  }
  if (cmd === 'youtube') {
    const tab = await findTab((url) => /^https:\/\/(www\.|m\.)?youtube\.com\/(watch|shorts)/.test(url), true)
    if (!tab) throw new Error('No encontré un video de YouTube abierto en Chrome.')
    return run(tab.id, youtubeAction, [args.accion, args.valor ?? null])
  }
  // Tus Pendientes de Classroom (para la agenda de Pixie)
  if (cmd === 'classroom') return readClassroom({ visible: Boolean(args.visible) })
  // Solo abre esta página cuando la persona lo pide y lee las tarjetas visibles.
  if (cmd === 'linkedin_invitations') return readLinkedInInvitations()
  // Pixie trae una versión nueva de la extensión: se recarga sola desde la carpeta
  if (cmd === 'recargar') {
    setTimeout(() => chrome.runtime.reload(), 300)
    return { ok: true }
  }
  // Tus mails sin leer (quién y el asunto), para avisarte cuando llega uno
  if (cmd === 'mails') return readMails()
  // «Leeme el mail de la profe»: lo abre en Chrome y lo lee entero
  if (cmd === 'abrir_mail') return openMail(String(args.link ?? ''))
  if (cmd === 'leer') {
    if (args.que === 'mail') {
      const tab = await findTab((url) => url.startsWith('https://mail.google.com/'))
      if (!tab) throw new Error('No encontré Gmail abierto en Chrome.')
      const r = await run(tab.id, readGmail)
      if (!r?.ok) throw new Error(r?.text || 'No pude leer el mail.')
      return r
    }
    const tab = await activeTab()
    if (!tab || !/^https?:/.test(tab.url || '')) throw new Error('No hay una página web abierta que pueda leer.')
    const r = await run(tab.id, readPage)
    if (!r?.ok) throw new Error(r?.text || 'No pude leer la página.')
    return r
  }
  throw new Error(`Pedido desconocido: ${cmd}`)
}

async function readLinkedInInvitations() {
  const invitationPage = (url) => /^https:\/\/(?:www\.)?linkedin\.com\/mynetwork\/invitation-manager\/?(?:[?#]|$)/i.test(url)
  let tab = await findTab(invitationPage)
  if (!tab) {
    tab = await chrome.tabs.create({ url: 'https://www.linkedin.com/mynetwork/invitation-manager/', active: true })
  } else {
    await chrome.windows.update(tab.windowId, { focused: true })
    await chrome.tabs.update(tab.id, { active: true })
  }
  const current = await chrome.tabs.get(tab.id)
  if (current.status !== 'complete') await loaded(tab.id, 20000)
  const result = await poll(
    tab.id,
    readLinkedInInvitationsPage,
    [],
    15,
    500,
    (value) => value && value.estado !== 'no_disponible'
  )
  // LinkedIn cambia el diseño con frecuencia; si ya no encontramos las tarjetas, no intentamos nada más.
  return result ?? { estado: 'no_disponible' }
}

// Abre tus Pendientes de Classroom en una pestaña de fondo, los lee y la cierra. Usa la sesión
// que ya tenés en Chrome. Prueba tus cuentas de Google (la primera puede ser la personal, sin clases):
// se queda con la primera que tenga tareas, o con una que se haya podido leer.
// visible: la abre a la vista un momento (Classroom a veces no arma la lista en una pestaña de fondo);
// solo cuando se lo pedís, y después vuelve a la pestaña donde estabas.
async function readClassroom({ visible = false } = {}) {
  const [before] = visible ? await chrome.tabs.query({ active: true, lastFocusedWindow: true }) : []
  const tab = await chrome.tabs.create({ url: 'about:blank', active: visible })
  const seen = [] // qué encontró en cada cuenta (para el informe si no anda)
  try {
    let best = null
    let login = false
    for (let u = 0; u < 4; u++) {
      await chrome.tabs.update(tab.id, { url: `https://classroom.google.com/u/${u}/a/not-turned-in/all` })
      await loaded(tab.id, 20000)
      const where = await run(tab.id, classroomWhere).catch(() => null)
      // Te mandó a iniciar sesión, o esa cuenta no existe (te devolvió a otra): no hay más cuentas
      if (where && where.host !== 'classroom.google.com') {
        seen.push(`u${u}: ${where.host}`)
        if (u === 0) login = true
        break
      }
      if (where?.u != null && where.u !== u) {
        seen.push(`u${u}: no existe`)
        break
      }
      await sleep(1500) // la lista aparece un rato después de cargar
      await poll(tab.id, expandClassroomSections, [], 3, 400)
      const r = await poll(tab.id, readClassroomTodo, [], 15, 600)
      if (r?.login) {
        if (u === 0) login = true
        break
      }
      if (!r) {
        const peek = await run(tab.id, classroomPeek).catch(() => null)
        seen.push(peek ? `u${u}: ${peek}` : `u${u}: sin respuesta`)
        continue // esta no se pudo leer: prueba la siguiente cuenta
      }
      const found = { ...r, cuenta: u }
      if (r.items.length) return found
      seen.push(`u${u}: ${r.sinClases ? 'sin clases' : 'sin tareas'}`)
      best ??= found
    }
    if (best) return best
    const why = login ? 'Entrá a Classroom en Chrome con tu cuenta y probá de nuevo.' : 'No encontré la lista de tareas en Classroom. ¿Se abre bien classroom.google.com en Chrome?'
    throw new Error(`${why} [${seen.join('; ')}${visible ? '; a la vista' : ''}]`)
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {})
    if (before?.id) chrome.tabs.update(before.id, { active: true }).catch(() => {})
  }
}

// Qué se ve en la página cuando no encuentra la lista (sin los textos de tus tareas): la dirección,
// el título y cuántos links y renglones tiene, para saber qué cambió en Classroom
function classroomPeek() {
  const links = document.querySelectorAll('a[href]').length
  const course = [...document.querySelectorAll('a[href]')].filter((a) => /\/c\//.test(a.getAttribute('href') || '')).length
  const items = document.querySelectorAll('li, [role="listitem"]').length
  const words = (document.body?.innerText || '').split(/\s+/).filter(Boolean).length
  const hidden = document.visibilityState
  return `${location.pathname.replace(/\/c\/[^/]+/g, '/c/…')} «${(document.title || '').slice(0, 40)}» ${links} links (${course} de clases), ${items} renglones, ${words} palabras, ${hidden}`
}

// En qué página quedó (para saber si te mandó a iniciar sesión o a otra cuenta)
function classroomWhere() {
  const m = /\/u\/(\d+)(\/|$)/.exec(location.pathname)
  return { host: location.hostname, u: m ? Number(m[1]) : null }
}

// Los mails sin leer de Gmail: el aviso de Gmail (el que usan los avisadores de mails) con la sesión
// que ya tenés en Chrome. No abre los mails ni los marca como leídos. Mira hasta 3 cuentas.
async function readMails() {
  const cuentas = []
  const seen = new Set()
  let problem = null
  for (let u = 0; u < 3; u++) {
    let res
    try {
      res = await fetch(`https://mail.google.com/mail/u/${u}/feed/atom`, { credentials: 'include', cache: 'no-store' })
    } catch {
      if (u === 0) problem = 'No pude conectarme con Gmail. ¿Hay internet?'
      break
    }
    const xml = res.ok ? (await res.text()).slice(0, 300000) : ''
    if (!/<feed[\s>]/i.test(xml)) {
      // Sin sesión, Gmail contesta 401 o manda a la página para entrar
      if (u === 0) problem = res.status === 401 || res.status === 403 || /accounts\.google\.com/.test(res.url) || /<html/i.test(xml) ? 'login' : `Gmail no respondió (${res.status}).`
      break
    }
    const title = /<title>([^<]*)<\/title>/i.exec(xml)?.[1] ?? ''
    const email = /[\w.+-]+@[\w-]+(\.[\w-]+)+/.exec(title)?.[0] ?? `cuenta ${u}`
    if (seen.has(email)) break // esa cuenta no existe: Gmail mostró otra vez la primera
    seen.add(email)
    cuentas.push({ cuenta: u, xml })
  }
  if (cuentas.length) return { cuentas }
  // Si el aviso no anduvo, lee la bandeja de entrada si la tenés abierta
  const tab = await findTab((url) => url.startsWith('https://mail.google.com/mail/'))
  if (tab) {
    const r = await poll(tab.id, readGmailInbox, [], 10, 500)
    if (r) return { cuentas: [{ cuenta: r.cuenta, filas: r.filas, total: r.filas.length }] }
  }
  throw new Error(problem === 'login' || !problem ? 'Entrá a Gmail en Chrome con tu cuenta y probá de nuevo.' : problem)
}

async function openMail(link) {
  if (!/^https:\/\/mail\.google\.com\//.test(link)) throw new Error('Ese mail no es de Gmail.')
  const tab = await chrome.tabs.create({ url: link, active: true })
  await loaded(tab.id, 20000)
  const r = await poll(tab.id, readGmail, [], 40, 500, (x) => x?.ok)
  if (!r) throw new Error('Abrí el mail, pero no lo pude leer.')
  return r
}

// ───────────── Funciones que corren dentro de la página ─────────────
// (Chrome las copia a la pestaña: no pueden usar nada de afuera.)

function youtubeAction(accion, valor) {
  const video = document.querySelector('video.html5-main-video') || document.querySelector('video')
  const title =
    document.querySelector('h1.ytd-watch-metadata yt-formatted-string, #title h1, h1.title')?.textContent?.trim() ||
    document.title.replace(/ - YouTube$/, '')
  const channel = document.querySelector('#owner #channel-name a, ytd-channel-name a')?.textContent?.trim() || ''
  const visible = (el) => el && el.offsetParent !== null
  const buttons = () => [...document.querySelectorAll('button')].filter(visible)
  const byLabel = (re) => buttons().find((b) => re.test(b.getAttribute('aria-label') || ''))
  const pressed = (b) => b?.getAttribute('aria-pressed') === 'true'
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

  switch (accion) {
    case 'like': {
      const b = document.querySelector('like-button-view-model button, #segmented-like-button button') || byLabel(/(gusta este video|like this video)/i)
      if (!visible(b)) return { ok: false, text: 'No encontré el botón de Me gusta. ¿Iniciaste sesión en YouTube?' }
      if (pressed(b)) return { ok: true, text: `Ya le habías dado like a «${title}».` }
      b.click()
      return { ok: true, text: `¡Listo! Le di like a «${title}».` }
    }
    case 'dislike': {
      const b = document.querySelector('dislike-button-view-model button, #segmented-dislike-button button') || byLabel(/(no me gusta|dislike)/i)
      if (!visible(b)) return { ok: false, text: 'No encontré el botón de No me gusta.' }
      if (!pressed(b)) b.click()
      return { ok: true, text: 'Listo, no me gusta.' }
    }
    case 'suscribir': {
      const b = document.querySelector('#subscribe-button button, ytd-subscribe-button-renderer button')
      if (!visible(b)) return { ok: false, text: 'No encontré el botón para suscribirse.' }
      const label = `${b.getAttribute('aria-label') || ''} ${b.textContent || ''}`
      if (/suscripto|suscrito|subscribed/i.test(label)) return { ok: true, text: `Ya estás suscripto a ${channel || 'ese canal'}.` }
      b.click()
      return { ok: true, text: `¡Te suscribí a ${channel || 'ese canal'}!` }
    }
    case 'saltar_anuncio': {
      const skip = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern')
      if (visible(skip)) {
        skip.click()
        return { ok: true, text: 'Anuncio salteado.' }
      }
      const ad = document.querySelector('#movie_player.ad-showing')
      return { ok: false, text: ad ? 'Todavía no se puede saltar el anuncio. Esperá unos segundos.' : 'No hay ningún anuncio ahora.' }
    }
    case 'subtitulos': {
      const b = document.querySelector('.ytp-subtitles-button')
      if (!visible(b)) return { ok: false, text: 'Este video no tiene subtítulos.' }
      const wasOn = pressed(b)
      b.click()
      return { ok: true, text: wasOn ? 'Subtítulos desactivados.' : 'Subtítulos activados.' }
    }
    case 'velocidad':
    case 'mas_rapido':
    case 'mas_lento': {
      if (!video) return { ok: false, text: 'No encontré el video.' }
      let rate = accion === 'mas_rapido' ? video.playbackRate + 0.25 : accion === 'mas_lento' ? video.playbackRate - 0.25 : Number(valor) || 1
      rate = Math.min(3, Math.max(0.25, Math.round(rate * 100) / 100))
      video.playbackRate = rate
      return { ok: true, text: rate === 1 ? 'Velocidad normal.' : `Velocidad ${String(rate).replace('.', ',')}x.` }
    }
    case 'adelantar':
    case 'atrasar': {
      if (!video) return { ok: false, text: 'No encontré el video.' }
      const secs = Math.abs(Number(valor) || 10)
      video.currentTime = Math.max(0, video.currentTime + (accion === 'adelantar' ? secs : -secs))
      return { ok: true, text: `${accion === 'adelantar' ? 'Adelanté' : 'Atrasé'} ${secs} segundos.` }
    }
    case 'siguiente': {
      const b = document.querySelector('.ytp-next-button')
      if (!visible(b)) return { ok: false, text: 'No hay un video siguiente.' }
      b.click()
      return { ok: true, text: 'Pasando al siguiente video.' }
    }
    case 'pausa': {
      if (!video) return { ok: false, text: 'No encontré el video.' }
      const wasPaused = video.paused
      if (wasPaused) video.play()
      else video.pause()
      return { ok: true, text: wasPaused ? 'Sigue el video.' : 'Pausado.' }
    }
    case 'que_veo': {
      if (!video) return { ok: true, text: `Estás en «${title}».` }
      return { ok: true, text: `Estás viendo «${title}»${channel ? ` de ${channel}` : ''}, vas por el minuto ${fmt(video.currentTime)} de ${fmt(video.duration || 0)}.` }
    }
    default:
      return { ok: false, text: 'Eso todavía no lo sé hacer en YouTube.' }
  }
}

// Los videos de la página de YouTube abierta (búsqueda, inicio o sugeridos), sin Shorts ni anuncios
function listVideos() {
  const cards = document.querySelectorAll(
    'ytd-video-renderer, ytd-rich-item-renderer, ytd-compact-video-renderer, yt-lockup-view-model'
  )
  const out = []
  const seen = new Set()
  for (const card of cards) {
    if (card.offsetParent === null) continue
    if (card.closest('ytd-reel-shelf-renderer, ytd-rich-shelf-renderer[is-shorts], ytd-ad-slot-renderer')) continue
    const link = [...card.querySelectorAll('a[href*="watch?v="]')][0]
    const id = link?.getAttribute('href')?.match(/[?&]v=([\w-]{11})/)?.[1]
    if (!id || seen.has(id)) continue
    seen.add(id)
    const title =
      card.querySelector('#video-title')?.textContent?.trim() ||
      card.querySelector('h3, [title]')?.getAttribute('title') ||
      card.querySelector('h3')?.textContent?.trim() ||
      ''
    const channel = card.querySelector('ytd-channel-name a, #channel-name a, ytd-channel-name #text')?.textContent?.trim() || ''
    out.push({ videoId: id, title, channel })
    if (out.length >= 10) break
  }
  return out.length ? out : null
}

// Si el video quedó en pausa (Chrome a veces no deja que arranque solo), le da play
function ensurePlaying() {
  const video = document.querySelector('video.html5-main-video') || document.querySelector('video')
  if (!video) return null
  if (document.querySelector('#movie_player.ad-showing')) return 'anuncio'
  if (video.paused) {
    video.muted = false
    video.play().catch(() => document.querySelector('.ytp-play-button')?.click())
    return null
  }
  return 'sonando'
}

function readGmail() {
  const visible = (el) => el && el.offsetParent !== null
  const subject = document.querySelector('h2.hP')?.innerText?.trim()
  const bodies = [...document.querySelectorAll('div.a3s')].filter(visible)
  if (!subject || !bodies.length) return { ok: false, text: 'Abrí un mail en Gmail y pedímelo de nuevo.' }
  const senders = [...document.querySelectorAll('span.gD')].map((s) => s.getAttribute('name') || s.innerText)
  const MAX = 30000
  let text = bodies[bodies.length - 1].innerText.trim()
  const truncated = text.length > MAX
  if (truncated) text = text.slice(0, MAX)
  return { ok: true, kind: 'mail', subject, sender: senders[senders.length - 1] || '', text, truncated }
}

// La bandeja de entrada abierta: los mails sin leer que se ven (si el aviso de Gmail no anduvo)
function readGmailInbox() {
  const rows = [...document.querySelectorAll('tr.zA')].filter((r) => r.offsetParent !== null)
  if (!rows.length) return null
  const filas = []
  for (const row of rows) {
    if (!row.classList.contains('zE')) continue // solo los que no leíste
    const who = row.querySelector('.yX [email], .yW [email], [email]')
    const asunto = (row.querySelector('.bog')?.innerText || '').trim()
    const resumen = (row.querySelector('.y2')?.innerText || '').trim()
    const thread = row.querySelector('[data-legacy-thread-id]')?.getAttribute('data-legacy-thread-id') || ''
    filas.push({
      id: thread || `${who?.getAttribute('email') || ''}|${asunto}`,
      de: who?.getAttribute('name') || (who?.innerText || '').trim(),
      email: who?.getAttribute('email') || '',
      asunto,
      resumen,
      link: thread ? `${location.origin}${location.pathname}#inbox/${thread}` : ''
    })
    if (filas.length >= 30) break
  }
  const cuenta = (document.title.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [])[0] || null
  return { filas, cuenta }
}

function readPage() {
  const root = document.querySelector('article, main, [role=main]') || document.body
  const MAX = 30000
  let text = (root.innerText || '').replace(/\n{3,}/g, '\n\n').trim()
  const truncated = text.length > MAX
  if (truncated) text = text.slice(0, MAX)
  if (!text) return { ok: false, text: 'Esta página no tiene texto para leer.' }
  return { ok: true, kind: 'pagina', title: document.title, url: location.href, text, truncated }
}

// Abre las secciones cerradas de Pendientes («Esta semana», «Más adelante»…) para ver todas las tareas
function expandClassroomSections() {
  const names = /^(sin fecha|esta semana|la (pr[oó]xima )?semana|la semana que viene|m[aá]s adelante|m[aá]s tarde|anteriores|no due date|this week|next week|later|earlier)/i
  let clicked = 0
  for (const el of document.querySelectorAll('[aria-expanded="false"]')) {
    if (names.test((el.innerText || '').trim())) {
      el.click()
      clicked++
    }
  }
  return { clicked }
}

// Lee la lista de Pendientes: cada tarea con sus renglones (título, materia, fecha) y la sección donde está
function readClassroomTodo() {
  if (location.hostname !== 'classroom.google.com') return { login: true }
  const text = document.body?.innerText || ''
  const links = [...document.querySelectorAll('a[href]')].filter((a) => /\/c\/[^/]+\/[a-z]{1,3}\/[^/]+/.test(a.getAttribute('href') || ''))
  if (!links.length) {
    // Sin tareas: la página lo dice (o todavía está cargando)
    if (/no hay (trabajos?|tareas|nada)|no ten[eé]s (trabajos?|tareas|nada)|no tienes (trabajos?|tareas|nada)|sin tareas|nada pendiente|todo (al d[ií]a|listo)|bien hecho|no work|nothing to do|all caught up|no assigned work|woohoo/i.test(text)) return { items: [], vacio: true }
    // Una cuenta sin clases
    if (/[uú]nete a una clase|unite a una clase|join a class|no (tienes|ten[eé]s) clases|no est[aá]s inscript/i.test(text)) return { items: [], sinClases: true }
    return null
  }
  const headings = [...document.querySelectorAll('h1, h2, h3, h4, [role="heading"]')]
  const sectionOf = (el) => {
    let found = ''
    for (const h of headings) if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) found = (h.innerText || '').trim()
    return found.slice(0, 60)
  }
  const seen = new Set()
  const items = []
  for (const a of links) {
    const href = new URL(a.getAttribute('href'), location.href).href
    if (seen.has(href)) continue
    seen.add(href)
    const box = a.closest('li') || a
    const lineas = (box.innerText || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 8)
    items.push({ link: href, lineas, seccion: sectionOf(box) })
  }
  return { items: items.slice(0, 80) }
}
