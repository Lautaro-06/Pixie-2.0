export function readLinkedInInvitationsPage(page = { location: globalThis.location, document: globalThis.document, innerHeight: globalThis.innerHeight }) {
  const { location, document } = page
  const host = String(location?.hostname ?? '').toLowerCase()
  const path = String(location?.pathname ?? '')
  if (!/(^|\.)linkedin\.com$/.test(host)) return { estado: 'no_disponible' }
  if (/\/(login|authwall|checkpoint|uas\/login)(\/|$)/i.test(path)) return { estado: 'sin_sesion' }
  if (!/^\/mynetwork\/invitation-manager\/?$/.test(path)) return { estado: 'no_disponible' }

  const visible = (element) => {
    if (!element || element.offsetParent === null) return false
    const rect = element.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < (page.innerHeight || 0)
  }
  const label = (element) => `${element.getAttribute('aria-label') || ''} ${element.innerText || element.textContent || ''}`.trim()
  const candidates = [...document.querySelectorAll('[data-view-name*="invitation"], li.mn-invitation-card, li')]
  const seen = new Set()
  const invitations = []

  for (const card of candidates) {
    if (!visible(card)) continue
    const buttons = [...card.querySelectorAll('button, [role="button"]')].filter(visible).map(label)
    const hasAccept = buttons.some((text) => /\b(accept|aceptar)\b/i.test(text))
    const hasIgnore = buttons.some((text) => /\b(ignore|ignorar|omitir|rechazar|decline)\b/i.test(text))
    if (!hasAccept || !hasIgnore) continue

    const profile = [...card.querySelectorAll('a[href*="/in/"], h3, h2')].find(visible)
    const nombre = String(profile?.innerText || profile?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100)
    if (!nombre || seen.has(nombre.toLocaleLowerCase())) continue
    seen.add(nombre.toLocaleLowerCase())
    invitations.push({ nombre })
    if (invitations.length === 10) break
  }

  if (invitations.length) return { estado: 'ok', invitaciones: invitations }
  const bodyText = String(document.body?.innerText ?? '')
  if (/\b(no (?:pending )?invitations|no invitations|don.t have any (?:pending )?invitations|no hay invitaciones|no tienes invitaciones|no ten[eé]s invitaciones)\b/i.test(bodyText)) {
    return { estado: 'ok', invitaciones: [] }
  }
  return { estado: 'no_disponible' }
}
