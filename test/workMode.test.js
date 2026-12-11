import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createMemory } from '../src/main/memory.js'
import { createWork } from '../src/main/work/index.js'

const fresh = () => createMemory(join(mkdtempSync(join(tmpdir(), 'pixie-modo-trabajo-')), 'memoria.json'))

test('Modo Trabajo: ofrece perfiles y arranca apagado', () => {
  const work = createWork({ memory: fresh() })
  assert.ok(work.listProfiles().length > 0)
  assert.equal(work.context().habilitado, false)
  assert.deepEqual(work.context().perfiles, [])
})

test('Modo Trabajo: activa y desactiva un perfil', () => {
  const work = createWork({ memory: fresh() })
  assert.equal(work.setActiveProfiles(['programador']).ok, true)
  work.setEnabled(true)
  assert.ok(work.context().perfiles.some((p) => p.id === 'programador'))
  work.setEnabled(false)
  assert.deepEqual(work.context().perfiles, [])
  assert.equal(work.setActiveProfiles(['no-existe']).ok, false)
})

test('Modo Trabajo: guarda y recupera su estado', () => {
  const memory = fresh()
  const work = createWork({ memory })
  work.setActiveProfiles(['programador'])
  work.setEnabled(true)
  const again = createWork({ memory })
  assert.equal(again.getState().habilitado, true)
  assert.deepEqual(again.getState().perfilesActivos, ['programador'])
})
