// El Modo Trabajo de punta a punta con la API real (createWork): los perfiles se prenden y se apagan,
// y lo elegido queda guardado en la memoria de Pixie.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMemory } from '../src/main/memory.js'
import { createWork } from '../src/main/work/index.js'

const tempMemory = () => createMemory(join(mkdtempSync(join(tmpdir(), 'pixie-trabajo-')), 'memoria.json'))

test('trae los perfiles de trabajo', () => {
  const ids = createWork().listProfiles().map((p) => p.id)
  assert.ok(ids.length > 0)
  assert.ok(ids.includes('programador'))
})

test('prende y apaga el perfil Programador', () => {
  const work = createWork()
  work.setEnabled(true)
  assert.equal(work.setActiveProfiles(['programador']).ok, true)
  assert.ok(work.context().perfiles.some((p) => p.id === 'programador'))
  assert.equal(work.setActiveProfiles([]).ok, true)
  assert.ok(!work.context().perfiles.some((p) => p.id === 'programador'))
})

test('no acepta un perfil que no existe', () => {
  assert.equal(createWork().setActiveProfiles(['astronauta']).ok, false)
})

test('lo elegido queda guardado en la memoria y vuelve al abrir Pixie de nuevo', () => {
  const memory = tempMemory()
  const work = createWork({ memory })
  work.setEnabled(true)
  work.setActiveProfiles(['programador'])
  const again = createWork({ memory })
  assert.equal(again.getState().habilitado, true)
  assert.deepEqual(again.getState().perfilesActivos, ['programador'])
})
