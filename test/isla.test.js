import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formaFrom, ISLAND_SIZES, CORNER_SIZES, islandBounds, cornerBounds, boundsAt, nearIsland, flight, easeOutBack } from '../src/main/shape.js'
import { ledGeometry } from '../src/renderer/src/face/led.js'
import { monthGrid, sameDay, dayKey } from '../src/renderer/src/island/calendar.js'
import { createSpring, stepSpring, pullDistance } from '../src/renderer/src/island/spring.js'
import { createSettings } from '../src/main/settings.js'

const area = { x: 0, y: 0, width: 1920, height: 1032 } // 1080 menos la barra de tareas

test('isla: vive arriba salvo que hayas elegido la esquina', () => {
  assert.equal(formaFrom({}), 'isla')
  assert.equal(formaFrom(null), 'isla')
  assert.equal(formaFrom({ forma: 'esquina' }), 'esquina')
  assert.equal(formaFrom({ forma: 'cualquiera' }), 'isla')
})

test('isla: arriba al medio de la pantalla, también en la segunda pantalla', () => {
  const b = islandBounds(area, ISLAND_SIZES.compact)
  assert.equal(b.y, 0)
  assert.equal(b.x + b.width / 2, 960)
  const second = islandBounds({ x: 1920, y: 0, width: 1280, height: 984 }, ISLAND_SIZES.expanded)
  assert.equal(second.x + second.width / 2, 1920 + 640)
  // Todos los tamaños de la isla son pares: así queda centrada sin medio píxel
  for (const s of Object.values(ISLAND_SIZES)) assert.equal(s.width % 2, 0)
})

test('isla: la Pixie de la esquina es un poco más chica que antes', () => {
  assert.ok(CORNER_SIZES.compact.width < 210 && CORNER_SIZES.compact.height < 164)
  const b = cornerBounds(area, CORNER_SIZES.compact)
  assert.equal(b.x + b.width, 1920 - 16)
  assert.equal(b.y + b.height, 1032 - 16)
})

test('isla: al despegarla aparece donde la soltaste, sin salirse de la pantalla', () => {
  const size = CORNER_SIZES.compact
  const mid = boundsAt({ x: 900, y: 300 }, size, area)
  assert.equal(mid.x + size.width / 2, 900)
  assert.equal(mid.y + size.height / 2, 300)
  const edge = boundsAt({ x: 5, y: 2000 }, size, area)
  assert.equal(edge.x, 0)
  assert.equal(edge.y, 1032 - size.height)
})

test('isla: si arrastrás la de la esquina hasta arriba al medio, se vuelve a pegar', () => {
  const size = CORNER_SIZES.compact
  assert.equal(nearIsland({ x: 960 - size.width / 2, y: 20, ...size }, area), true)
  assert.equal(nearIsland({ x: 1100 - size.width / 2, y: 40, ...size }, area), true)
  assert.equal(nearIsland({ x: 100, y: 10, ...size }, area), false) // arriba pero en la punta
  assert.equal(nearIsland({ x: 960 - size.width / 2, y: 400, ...size }, area), false) // al medio pero abajo
})

test('isla: el vuelo a la esquina va a 60 cuadros por segundo y termina justo en su lugar', () => {
  const steps = flight({ x: 900, y: 300 }, { x: 1700, y: 870 }, 680)
  assert.equal(steps.length, Math.round(0.68 * 60))
  assert.deepEqual(steps.at(-1), { x: 1700, y: 870 })
  assert.ok(Math.abs(easeOutBack(0)) < 1e-9 && Math.abs(easeOutBack(1) - 1) < 1e-9)
  // Se pasa apenas y vuelve (un rebotecito), sin pasarse de más
  const peak = Math.max(...steps.map((p) => p.x))
  assert.ok(peak > 1700 && peak < 1700 + 0.12 * 800)
})

test('luces nítidas: cada LED cae en píxeles enteros', () => {
  // La esquina en una pantalla común: 2 píxeles por LED (128x64), sin separación
  const a = ledGeometry(64, 32, 2, 1)
  assert.equal(a.width, 128)
  assert.equal(a.gap, 0)
  // En una pantalla con zoom 200 %: 4 píxeles reales por LED y una rayita entre LEDs
  const b = ledGeometry(64, 32, 2, 2)
  assert.equal(b.width, 256)
  assert.equal(b.gap, 1)
  assert.equal(b.cssWidth, 128)
  // Con zoom 125 % los bordes se redondean: todos los LEDs miden 2 o 3 píxeles, ninguno queda a medias
  const c = ledGeometry(64, 32, 2, 1.25)
  for (let i = 0; i < 64; i++) {
    const w = c.xs[i + 1] - c.xs[i]
    assert.ok(w === 2 || w === 3, `columna ${i}: ${w}`)
    assert.ok(Number.isInteger(c.xs[i]))
  }
  // La isla: LEDs chiquitos, siempre de 1 o 2 píxeles enteros (nunca 1,5: la carita se vería despareja)
  for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
    const g = ledGeometry(64, 32, 0.8, dpr)
    const w = g.xs[1] - g.xs[0]
    assert.ok(Number.isInteger(g.width / 64), `zoom ${dpr}`)
    for (let i = 0; i < 64; i++) assert.equal(g.xs[i + 1] - g.xs[i], w)
  }
})

test('calendario: semanas de lunes a domingo, siempre 6 filas', () => {
  const weeks = monthGrid(2026, 11) // diciembre 2026: el 1 es martes
  assert.equal(weeks.length, 6)
  assert.ok(weeks.every((w) => w.length === 7))
  assert.equal(weeks[0][0].getDay(), 1) // lunes
  assert.equal(weeks[0][0].getDate(), 30) // 30 de noviembre
  assert.ok(sameDay(weeks[0][1], new Date(2026, 11, 1)))
  const feb = monthGrid(2027, 1) // febrero 2027 empieza el lunes 1
  assert.ok(sameDay(feb[0][0], new Date(2027, 1, 1)))
  assert.equal(dayKey(new Date(2026, 11, 25)), '2026-12-25')
})

test('isla: los resortes llegan a su lugar y el tirón se pone duro', () => {
  const s = createSpring(40)
  s.target = 264
  let frames = 0
  while (stepSpring(s, 1000 / 60) && frames < 600) frames++
  assert.equal(s.x, 264)
  assert.ok(frames < 90, `tardó ${frames} cuadros`) // menos de un segundo y medio
  assert.equal(pullDistance(80), 80)
  assert.ok(pullDistance(300) < 300 - 50)
  assert.ok(pullDistance(-50) > -10) // para arriba casi no se mueve
  assert.equal(pullDistance(5000, 240), 240)
})

test('isla: Ajustes guarda dónde vive Pixie', async () => {
  let cfg = {}
  const changed = []
  const settings = createSettings({
    getConfig: () => cfg,
    saveConfig: (patch) => {
      cfg = { ...cfg, ...patch }
    },
    memory: { getName: () => '', setName() {} },
    voices: { status: () => 'Uso la voz de Windows.', use() {}, install() {} },
    updates: { status: () => ({ state: 'idle', current: '0.18.0' }), describe: () => 'Tengo la versión 0.18.0.' },
    ai: { ping: async () => ({}) },
    loginItem: { get: () => false, set() {} },
    changeShortcut: () => ({ ok: true }),
    shortcutLabel: () => 'Ctrl+Espacio',
    setCity: async () => '',
    version: '0.18.0',
    onForma: (f) => changed.push(f)
  })
  assert.equal(settings.snapshot().apariencia.forma, 'isla')
  await settings.apply({ forma: 'esquina' })
  assert.equal(cfg.forma, 'esquina')
  assert.deepEqual(changed, ['esquina'])
  assert.equal(settings.snapshot().apariencia.forma, 'esquina')
  await settings.apply({ forma: 'por ahí' })
  assert.deepEqual(changed, ['esquina'])
})
