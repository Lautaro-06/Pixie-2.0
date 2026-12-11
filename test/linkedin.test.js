import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readLinkedInInvitationsPage } from '../extension/linkedin.js'
import { normalizeLinkedInResult } from '../src/main/linkedin.js'
import { browserActions } from '../src/main/actions/browser.js'
import { runAction } from '../src/main/actions/index.js'
import { AI_TOOLS } from '../src/main/ai-tools.js'
import { interpretAll } from '../src/main/brain.js'
import { NoExtensionError } from '../src/main/browser.js'

const visibleNode = (values = {}) => ({
  offsetParent: {},
  innerText: values.text ?? '',
  textContent: values.text ?? '',
  getAttribute: (name) => values[name] ?? null,
  getBoundingClientRect: () => ({ width: 100, height: 24, top: 10, bottom: 34 })
})

test('LinkedIn solo extrae nombres de invitaciones visibles con botones esperados', () => {
  const buttons = [visibleNode({ text: 'Accept' }), visibleNode({ text: 'Ignore' })]
  const profile = visibleNode({ text: 'Ada Lovelace', href: '/in/ada-lovelace' })
  const card = {
    ...visibleNode(),
    querySelectorAll: (selector) => selector.includes('button') ? buttons : [profile]
  }
  const page = {
    location: { hostname: 'www.linkedin.com', pathname: '/mynetwork/invitation-manager/' },
    document: { querySelectorAll: () => [card], body: { innerText: '' } },
    innerHeight: 900
  }
  assert.deepEqual(readLinkedInInvitationsPage(page), { estado: 'ok', invitaciones: [{ nombre: 'Ada Lovelace' }] })
})

test('LinkedIn diferencia sesión ausente, lista vacía y página incompatible', () => {
  const page = (hostname, pathname, text = '') => ({
    location: { hostname, pathname },
    document: { querySelectorAll: () => [], body: { innerText: text } },
    innerHeight: 900
  })
  assert.deepEqual(readLinkedInInvitationsPage(page('www.linkedin.com', '/login')), { estado: 'sin_sesion' })
  assert.deepEqual(readLinkedInInvitationsPage(page('www.linkedin.com', '/mynetwork/invitation-manager/', 'No pending invitations')), { estado: 'ok', invitaciones: [] })
  assert.deepEqual(readLinkedInInvitationsPage(page('www.linkedin.com', '/feed/')), { estado: 'no_disponible' })
})

test('normaliza la respuesta de LinkedIn, elimina duplicados y limita a diez nombres', () => {
  const result = normalizeLinkedInResult({
    estado: 'ok',
    invitaciones: [...Array.from({ length: 12 }, (_, i) => ({ nombre: `Persona ${i}` })), { nombre: 'persona 0' }]
  })
  assert.equal(result.invitaciones.length, 10)
  assert.equal(result.invitaciones[0], 'Persona 0')
  assert.deepEqual(normalizeLinkedInResult({ estado: 'sin_sesion', invitaciones: [{ nombre: 'No mostrar' }] }), { estado: 'sin_sesion', invitaciones: [] })
})

test('lee invitaciones solo a pedido y no guarda su contenido en el historial', async () => {
  assert.ok(!AI_TOOLS.some(({ name }) => name === 'linkedin_invitations'), 'los nombres de invitaciones no deben enviarse al proveedor de IA')
  assert.deepEqual(interpretAll('revisá mis invitaciones de LinkedIn')?.map(({ action }) => action), ['linkedin_invitations'])
  assert.deepEqual(interpretAll('abrí LinkedIn')?.map(({ action }) => action), ['abrir'])

  const logs = []
  const action = browserActions.find(({ name }) => name === 'linkedin_invitations')
  const result = await runAction('linkedin_invitations', {}, {
    browser: { need: async (cmd) => {
      assert.equal(cmd, 'linkedin_invitations')
      return { estado: 'ok', invitaciones: [{ nombre: 'Ada Lovelace' }] }
    } },
    log: (line) => logs.push(line)
  })
  assert.match(result.text, /Ada Lovelace/)
  assert.equal(action.logLine({}, result), 'LinkedIn: abrió o consultó la página de invitaciones (sin guardar su contenido)')
  assert.ok(logs.every((line) => !line.includes('Ada Lovelace')))
})

test('sin la extensión abre LinkedIn pero no intenta acceder a la cuenta', async () => {
  const opened = []
  const result = await runAction('linkedin_invitations', {}, {
    browser: { need: async () => { throw new NoExtensionError() } },
    openExternal: async (url) => opened.push(url),
    log: () => {}
  })
  assert.deepEqual(opened, ['https://www.linkedin.com/mynetwork/invitation-manager/'])
  assert.match(result.text, /instalar la extensión/)
})

test('la extensión empaquetada quedó en la versión del producto', () => {
  const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'))
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.version, pkg.version)
  assert.equal(manifest.background.type, 'module')
})
