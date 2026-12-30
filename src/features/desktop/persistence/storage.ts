import type {
  DesktopState,
  LayoutItem,
  PersistedDesktopStateV1,
  WidgetInstance,
  Workspace,
} from '../types.ts'
import { createDefaultDesktopState } from '../state/desktopModel.ts'
import { normalizeZOrder } from '../layout/geometry.ts'

export const DESKTOP_STORAGE_KEY = 'noesis.desktop.v1'
export const CURRENT_SCHEMA_VERSION = 1

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function serializeDesktopState(state: DesktopState): string {
  const payload: PersistedDesktopStateV1 = {
    version: CURRENT_SCHEMA_VERSION,
    activeWorkspaceId: state.activeWorkspaceId,
    workspaces: state.workspaces,
    widgets: state.widgets,
    layouts: state.layouts,
  }
  return JSON.stringify(payload)
}

/**
 * Parses and validates persisted desktop state.
 * Safely recovers from corrupt JSON, unsupported schema versions, unknown widget
 * types, duplicate IDs, and missing/invalid layout entries.
 */
export function parseAndRecoverDesktopState(
  raw: string | null,
  knownWidgetTypes: ReadonlySet<string>,
): { state: DesktopState; recovered: boolean } {
  if (!raw) {
    return { state: createDefaultDesktopState(), recovered: false }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { state: createDefaultDesktopState(), recovered: true }
  }

  if (!isRecord(parsed) || parsed.version !== CURRENT_SCHEMA_VERSION) {
    return { state: createDefaultDesktopState(), recovered: true }
  }

  const rawWorkspaces = Array.isArray(parsed.workspaces) ? parsed.workspaces : []
  const seenWorkspaceIds = new Set<string>()
  const workspaces: Workspace[] = []

  for (const item of rawWorkspaces) {
    if (!isRecord(item)) continue
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (!id || !name || seenWorkspaceIds.has(id)) continue
    seenWorkspaceIds.add(id)
    workspaces.push({
      id,
      name,
      order: isFiniteNumber(item.order) ? item.order : workspaces.length,
    })
  }

  if (workspaces.length === 0) {
    return { state: createDefaultDesktopState(), recovered: true }
  }

  workspaces.sort((a, b) => a.order - b.order)
  workspaces.forEach((ws, idx) => {
    ws.order = idx
  })

  const rawActiveId = typeof parsed.activeWorkspaceId === 'string' ? parsed.activeWorkspaceId : ''
  const activeWorkspaceId = seenWorkspaceIds.has(rawActiveId) ? rawActiveId : workspaces[0]!.id

  const rawWidgets = Array.isArray(parsed.widgets) ? parsed.widgets : []
  const rawLayouts = isRecord(parsed.layouts) ? parsed.layouts : {}

  const seenWidgetIds = new Set<string>()
  const widgets: WidgetInstance[] = []
  const layouts: Record<string, LayoutItem> = {}

  for (const item of rawWidgets) {
    if (!isRecord(item)) continue
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    const type = typeof item.type === 'string' ? item.type.trim() : ''
    const workspaceId = typeof item.workspaceId === 'string' ? item.workspaceId.trim() : ''

    if (!id || !type || !seenWorkspaceIds.has(workspaceId)) continue
    if (seenWidgetIds.has(id)) continue
    if (!knownWidgetTypes.has(type)) continue

    const rawLayout = rawLayouts[id]
    if (!isRecord(rawLayout)) continue
    if (
      !isFiniteNumber(rawLayout.x) ||
      !isFiniteNumber(rawLayout.y) ||
      !isFiniteNumber(rawLayout.width) ||
      !isFiniteNumber(rawLayout.height)
    ) {
      continue
    }

    seenWidgetIds.add(id)
    widgets.push({
      id,
      type,
      workspaceId,
      config: isRecord(item.config) ? { ...item.config } : {},
    })

    layouts[id] = {
      widgetId: id,
      x: Math.round(rawLayout.x),
      y: Math.round(rawLayout.y),
      width: Math.max(80, Math.round(rawLayout.width)),
      height: Math.max(60, Math.round(rawLayout.height)),
      zOrder: isFiniteNumber(rawLayout.zOrder) ? rawLayout.zOrder : widgets.length,
    }
  }

  // Normalize z-order per workspace to guarantee valid 1..N ordering.
  for (const ws of workspaces) {
    const wsLayouts = widgets
      .filter((w) => w.workspaceId === ws.id)
      .map((w) => layouts[w.id])
      .filter((l): l is LayoutItem => l !== undefined)
    const normalized = normalizeZOrder(wsLayouts)
    for (const [id, zOrder] of Object.entries(normalized)) {
      const existing = layouts[id]
      if (existing) {
        layouts[id] = { ...existing, zOrder }
      }
    }
  }

  return {
    state: {
      activeWorkspaceId,
      workspaces,
      widgets,
      layouts,
    },
    recovered: false,
  }
}

export function loadDesktopState(
  storage: StorageLike | null,
  knownWidgetTypes: ReadonlySet<string>,
): DesktopState {
  if (!storage) return createDefaultDesktopState()
  try {
    const raw = storage.getItem(DESKTOP_STORAGE_KEY)
    return parseAndRecoverDesktopState(raw, knownWidgetTypes).state
  } catch {
    return createDefaultDesktopState()
  }
}

export function saveDesktopState(storage: StorageLike | null, state: DesktopState): boolean {
  if (!storage) return false
  try {
    storage.setItem(DESKTOP_STORAGE_KEY, serializeDesktopState(state))
    return true
  } catch {
    return false
  }
}
