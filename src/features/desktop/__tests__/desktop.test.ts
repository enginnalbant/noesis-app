import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { WidgetDefinition } from '../types.ts'
import { createWidgetRegistry } from '../widgets/registry.ts'
import {
  clampPosition,
  clampSize,
  computeInitialPlacement,
  computeResizedLayout,
  normalizeZOrder,
  reorderZOrder,
} from '../layout/geometry.ts'
import {
  addWidgetToWorkspace,
  clampWorkspaceLayoutsToViewport,
  createDefaultDesktopState,
  createWorkspaceInState,
  deleteWorkspaceInState,
  getWorkspaceWidgets,
  removeWidgetFromState,
  renameWorkspaceInState,
  setWidgetStackOrder,
  switchWorkspaceInState,
  updateWidgetConfigInState,
  updateWidgetLayoutInState,
} from '../state/desktopModel.ts'
import {
  DESKTOP_STORAGE_KEY,
  loadDesktopState,
  parseAndRecoverDesktopState,
  saveDesktopState,
  serializeDesktopState,
  type StorageLike,
} from '../persistence/storage.ts'

const mockNoteDef: WidgetDefinition<{ text: string }> = {
  type: 'note',
  name: 'Note',
  component: {} as WidgetDefinition['component'],
  defaultSize: { width: 280, height: 220 },
  minSize: { width: 180, height: 140 },
  maxSize: { width: 640, height: 560 },
  resizable: true,
  createDefaultConfig: () => ({ text: '' }),
}

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}

describe('WidgetRegistry', () => {
  it('registers, retrieves, and prevents duplicate or empty widget types', () => {
    const registry = createWidgetRegistry([mockNoteDef])
    assert.equal(registry.has('note'), true)
    assert.equal(registry.get('note')?.name, 'Note')
    assert.equal(registry.get('unknown'), undefined)

    assert.throws(() => registry.register(mockNoteDef), /already registered/)
    assert.throws(() => registry.register({ ...mockNoteDef, type: '   ' }), /cannot be empty/)
  })
})

describe('Layout Geometry', () => {
  const viewport = { width: 1440, height: 900 }
  const bounds = { minSize: mockNoteDef.minSize, maxSize: mockNoteDef.maxSize }

  it('clamps sizes and positions to keep widgets reachable', () => {
    assert.deepEqual(clampSize({ width: 50, height: 1000 }, bounds), { width: 180, height: 560 })
    const topClamped = clampPosition(-500, -100, 280, 220, viewport)
    assert.equal(topClamped.y, 0)
    assert.equal(topClamped.x, 48 - 280)

    const bottomRightClamped = clampPosition(5000, 5000, 280, 220, viewport)
    assert.equal(bottomRightClamped.x, 1440 - 48)
    assert.equal(bottomRightClamped.y, 900 - 36)
  })

  it('offsets initial placements incrementally', () => {
    const p0 = computeInitialPlacement([], mockNoteDef.defaultSize, viewport)
    const p1 = computeInitialPlacement(
      [{ widgetId: 'w1', x: p0.x, y: p0.y, width: 280, height: 220, zOrder: 1 }],
      mockNoteDef.defaultSize,
      viewport,
    )
    assert.equal(p1.x, p0.x + 28)
    assert.equal(p1.y, p0.y + 28)
  })

  it('resizes from corners and edges while honoring min/max bounds and anchors', () => {
    const start = { widgetId: 'w1', x: 200, y: 200, width: 280, height: 220, zOrder: 1 }

    const se = computeResizedLayout(start, 'se', 100, 80, bounds, viewport)
    assert.equal(se.width, 380)
    assert.equal(se.height, 300)
    assert.equal(se.x, 200)
    assert.equal(se.y, 200)

    const nwMin = computeResizedLayout(start, 'nw', 500, 500, bounds, viewport)
    assert.equal(nwMin.width, 180)
    assert.equal(nwMin.height, 140)
    assert.equal(nwMin.x, 200 + 280 - 180)
    assert.equal(nwMin.y, 200 + 220 - 140)
  })

  it('normalizes and reorders z-order cleanly', () => {
    const items = [
      { widgetId: 'a', x: 0, y: 0, width: 200, height: 200, zOrder: 10 },
      { widgetId: 'b', x: 0, y: 0, width: 200, height: 200, zOrder: 50 },
      { widgetId: 'c', x: 0, y: 0, width: 200, height: 200, zOrder: 90 },
    ]
    assert.deepEqual(normalizeZOrder(items), { a: 1, b: 2, c: 3 })
    assert.deepEqual(reorderZOrder(items, 'a', 'front'), { b: 1, c: 2, a: 3 })
    assert.deepEqual(reorderZOrder(items, 'c', 'back'), { c: 1, a: 2, b: 3 })
  })
})

describe('Desktop Model — Widgets & Workspaces', () => {
  const viewport = { width: 1440, height: 900 }

  it('supports multiple independent instances and separates config from geometry', () => {
    let state = createDefaultDesktopState()
    const r1 = addWidgetToWorkspace(state, mockNoteDef, viewport, 'w1')
    state = r1.state
    const r2 = addWidgetToWorkspace(state, mockNoteDef, viewport, 'w2')
    state = r2.state

    state = updateWidgetConfigInState(state, 'w1', { text: 'Hello NOESIS' })
    state = updateWidgetLayoutInState(state, 'w1', { ...state.layouts['w1']!, x: 400, y: 300 })

    assert.equal(state.widgets.find((w) => w.id === 'w1')?.config.text, 'Hello NOESIS')
    assert.equal(state.widgets.find((w) => w.id === 'w2')?.config.text, '')
    assert.equal(state.layouts['w1']?.x, 400)
    assert.equal(state.layouts['w2']?.x, r2.layout.x)

    state = setWidgetStackOrder(state, 'w1', 'front')
    assert.equal(state.layouts['w1']?.zOrder, 2)
    assert.equal(state.layouts['w2']?.zOrder, 1)

    state = removeWidgetFromState(state, 'w1')
    assert.equal(state.widgets.length, 1)
    assert.equal(state.layouts['w1'], undefined)
    assert.equal(state.layouts['w2']?.zOrder, 1)
  })

  it('isolates widgets per workspace, renames, switches, and protects final workspace', () => {
    let state = createDefaultDesktopState()
    const ws1Id = state.activeWorkspaceId
    state = addWidgetToWorkspace(state, mockNoteDef, viewport, 'w-ws1').state

    // Cannot delete final remaining workspace
    state = deleteWorkspaceInState(state, ws1Id)
    assert.equal(state.workspaces.length, 1)

    // Create second workspace and add an isolated widget
    const created = createWorkspaceInState(state, 'Design', 'ws-2')
    state = created.state
    assert.equal(state.activeWorkspaceId, 'ws-2')
    state = addWidgetToWorkspace(state, mockNoteDef, viewport, 'w-ws2').state

    assert.equal(getWorkspaceWidgets(state, ws1Id).length, 1)
    assert.equal(getWorkspaceWidgets(state, 'ws-2').length, 1)

    // Rename validation
    state = renameWorkspaceInState(state, 'ws-2', '   ')
    assert.equal(state.workspaces.find((w) => w.id === 'ws-2')?.name, 'Design')
    state = renameWorkspaceInState(state, 'ws-2', 'Engineering')
    assert.equal(state.workspaces.find((w) => w.id === 'ws-2')?.name, 'Engineering')

    // Switch back and delete ws-2
    state = switchWorkspaceInState(state, ws1Id)
    assert.equal(state.activeWorkspaceId, ws1Id)
    state = deleteWorkspaceInState(state, 'ws-2')
    assert.equal(state.workspaces.length, 1)
    assert.equal(state.widgets.length, 1)
    assert.equal(state.layouts['w-ws2'], undefined)

    // Viewport shrink clamping
    state = updateWidgetLayoutInState(state, 'w-ws1', {
      ...state.layouts['w-ws1']!,
      x: 2000,
      y: 2000,
    })
    state = clampWorkspaceLayoutsToViewport(state, { width: 800, height: 600 })
    assert.ok((state.layouts['w-ws1']?.x ?? 9999) <= 800 - 48)
    assert.ok((state.layouts['w-ws1']?.y ?? 9999) <= 600 - 36)
  })
})

describe('Persistence & Recovery', () => {
  const knownTypes = new Set(['note'])

  it('round-trips valid state through storage', () => {
    const storage = createMemoryStorage()
    let state = createDefaultDesktopState()
    state = addWidgetToWorkspace(state, mockNoteDef, { width: 1440, height: 900 }, 'w1').state
    state = updateWidgetConfigInState(state, 'w1', { text: 'Persisted' })

    assert.equal(saveDesktopState(storage, state), true)
    assert.ok(storage.store.has(DESKTOP_STORAGE_KEY))

    const loaded = loadDesktopState(storage, knownTypes)
    assert.equal(loaded.activeWorkspaceId, state.activeWorkspaceId)
    assert.equal(loaded.widgets.length, 1)
    assert.equal(loaded.widgets[0]?.config.text, 'Persisted')
    assert.deepEqual(loaded.layouts['w1'], state.layouts['w1'])
  })

  it('recovers safely from corrupt JSON, unsupported version, and unknown widget types', () => {
    const corrupt = parseAndRecoverDesktopState('{not-json', knownTypes)
    assert.equal(corrupt.recovered, true)
    assert.equal(corrupt.state.workspaces.length, 1)

    const wrongVersion = parseAndRecoverDesktopState(JSON.stringify({ version: 99 }), knownTypes)
    assert.equal(wrongVersion.recovered, true)
    assert.equal(wrongVersion.state.workspaces.length, 1)

    const mixedPayload = serializeDesktopState({
      activeWorkspaceId: 'ws-1',
      workspaces: [{ id: 'ws-1', name: 'Main', order: 0 }],
      widgets: [
        { id: 'w-good', type: 'note', workspaceId: 'ws-1', config: { text: 'ok' } },
        { id: 'w-unknown', type: 'future-widget', workspaceId: 'ws-1', config: {} },
      ],
      layouts: {
        'w-good': { widgetId: 'w-good', x: 50, y: 60, width: 280, height: 220, zOrder: 5 },
        'w-unknown': { widgetId: 'w-unknown', x: 10, y: 10, width: 200, height: 200, zOrder: 2 },
      },
    })
    const recovered = parseAndRecoverDesktopState(mixedPayload, knownTypes)
    assert.equal(recovered.state.widgets.length, 1)
    assert.equal(recovered.state.widgets[0]?.id, 'w-good')
    assert.equal(recovered.state.layouts['w-good']?.zOrder, 1)
  })
})
