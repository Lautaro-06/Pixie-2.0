export const LINKEDIN_URL = 'https://www.linkedin.com'
export const LINKEDIN_INVITATIONS_URL = 'https://www.linkedin.com/mynetwork/invitation-manager/'

export function normalizeLinkedInResult(result) {
  if (result?.estado === 'sin_sesion') return { estado: 'sin_sesion', invitaciones: [] }
  if (result?.estado !== 'ok' || !Array.isArray(result.invitaciones)) {
    return { estado: 'no_disponible', invitaciones: [] }
  }
  const seen = new Set()
  const invitaciones = []
  for (const item of result.invitaciones) {
    const nombre = String(item?.nombre ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
    if (!nombre || seen.has(nombre.toLocaleLowerCase())) continue
    seen.add(nombre.toLocaleLowerCase())
    invitaciones.push(nombre)
    if (invitaciones.length === 10) break
  }
  return { estado: 'ok', invitaciones }
}
