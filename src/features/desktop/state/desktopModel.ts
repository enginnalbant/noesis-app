import type {
  DesktopState,
  LayoutItem,
  ViewportSize,
  WidgetDefinition,
  WidgetInstance,
  Workspace,
} from '../types.ts'
import {
  clampPosition,
  clampSize,
  computeInitialPlacement,
  normalizeZOrder,
  reorderZOrder,
} from '../layout/geometry.ts'

let idCounter = 0

export function generateId(prefix: string): string {
  idCounter += 1
  const randomPart = Math.random().toString(36).slice(2, 8)
  return `${prefix}-${Date.now().toString(36)}-${idCounter}-${randomPart}`
}

export function createDefaultDesktopState(): DesktopState {
  const defaultWorkspace: Workspace = {
    id: 'workspace-default',
    name: 'Workspace 1',
    order: 0,
  }
  return {
    activeWorkspaceId: defaultWorkspace.id,
    workspaces: [defaultWorkspace],
    widgets: [],
    layouts: {},
  }
}

export function getWorkspaceWidgets(state: DesktopState, workspaceId: string): WidgetInstance[] {
  return state.widgets.filter((widget) => widget.workspaceId === workspaceId)
}

export function getWorkspaceLayouts(state: DesktopState, workspaceId: string): LayoutItem[] {
  const widgetIds = new Set(getWorkspaceWidgets(state, workspaceId).map((w) => w.id))
  const items: LayoutItem[] = []
  for (const id of widgetIds) {
    const layout = state.layouts[id]
    if (layout) items.push(layout)
  }
  return items
}

export function addWidgetToWorkspace(
  state: DesktopState,
  definition: WidgetDefinition,
  viewport: ViewportSize,
  widgetId: string = generateId('widget'),
): { state: DesktopState; widget: WidgetInstance; layout: LayoutItem } {
  const workspaceId = state.activeWorkspaceId
  const existingLayouts = getWorkspaceLayouts(state, workspaceId)

  const size = clampSize(definition.defaultSize, {
    minSize: definition.minSize,
    maxSize: definition.maxSize,
  })
  const pos = computeInitialPlacement(existingLayouts, size, viewport)
  const maxOrder = existingLayouts.reduce((max, item) => Math.max(max, item.zOrder), 0)

  const widget: WidgetInstance = {
    id: widgetId,
    type: definition.type,
    workspaceId,
    config: definition.createDefaultConfig(),
  }

  const layout: LayoutItem = {
    widgetId,
    x: pos.x,
    y: pos.y,
    width: size.width,
    height: size.height,
    zOrder: maxOrder + 1,
  }

  return {
    widget,
    layout,
    state: {
      ...state,
      widgets: [...state.widgets, widget],
      layouts: {
        ...state.layouts,
        [widgetId]: layout,
      },
    },
  }
}

export function removeWidgetFromState(state: DesktopState, widgetId: string): DesktopState {
  const target = state.widgets.find((w) => w.id === widgetId)
  if (!target) return state

  const nextWidgets = state.widgets.filter((w) => w.id !== widgetId)
  const nextLayouts: Record<string, LayoutItem> = { ...state.layouts }
  delete nextLayouts[widgetId]

  const remainingWorkspaceLayouts = nextWidgets
    .filter((w) => w.workspaceId === target.workspaceId)
    .map((w) => nextLayouts[w.id])
    .filter((l): l is LayoutItem => l !== undefined)

  const normalized = normalizeZOrder(remainingWorkspaceLayouts)
  for (const [id, zOrder] of Object.entries(normalized)) {
    const existing = nextLayouts[id]
    if (existing) {
      nextLayouts[id] = { ...existing, zOrder }
    }
  }

  return {
    ...state,
    widgets: nextWidgets,
    layouts: nextLayouts,
  }
}

export function updateWidgetConfigInState(
  state: DesktopState,
  widgetId: string,
  configPatch: Record<string, unknown>,
): DesktopState {
  let changed = false
  const nextWidgets = state.widgets.map((widget) => {
    if (widget.id !== widgetId) return widget
    changed = true
    return {
      ...widget,
      config: { ...widget.config, ...configPatch },
    }
  })

  if (!changed) return state
  return { ...state, widgets: nextWidgets }
}

export function updateWidgetLayoutInState(
  state: DesktopState,
  widgetId: string,
  nextLayout: LayoutItem,
): DesktopState {
  if (!state.layouts[widgetId]) return state
  return {
    ...state,
    layouts: {
      ...state.layouts,
      [widgetId]: { ...nextLayout, widgetId },
    },
  }
}

export function setWidgetStackOrder(
  state: DesktopState,
  widgetId: string,
  position: 'front' | 'back',
): DesktopState {
  const widget = state.widgets.find((w) => w.id === widgetId)
  if (!widget) return state

  const workspaceLayouts = getWorkspaceLayouts(state, widget.workspaceId)
  const reordered = reorderZOrder(workspaceLayouts, widgetId, position)

  const nextLayouts: Record<string, LayoutItem> = { ...state.layouts }
  for (const [id, zOrder] of Object.entries(reordered)) {
    const existing = nextLayouts[id]
    if (existing) {
      nextLayouts[id] = { ...existing, zOrder }
    }
  }

  return { ...state, layouts: nextLayouts }
}

export function clampWorkspaceLayoutsToViewport(
  state: DesktopState,
  viewport: ViewportSize,
): DesktopState {
  const activeWidgets = getWorkspaceWidgets(state, state.activeWorkspaceId)
  let changed = false
  const nextLayouts: Record<string, LayoutItem> = { ...state.layouts }

  for (const widget of activeWidgets) {
    const layout = nextLayouts[widget.id]
    if (!layout) continue
    const clamped = clampPosition(layout.x, layout.y, layout.width, layout.height, viewport)
    if (clamped.x !== layout.x || clamped.y !== layout.y) {
      changed = true
      nextLayouts[widget.id] = { ...layout, x: clamped.x, y: clamped.y }
    }
  }

  return changed ? { ...state, layouts: nextLayouts } : state
}

export function createWorkspaceInState(
  state: DesktopState,
  name?: string,
  workspaceId: string = generateId('workspace'),
): { state: DesktopState; workspace: Workspace } {
  const nextOrder = state.workspaces.reduce((max, ws) => Math.max(max, ws.order), -1) + 1
  const trimmed = name?.trim()
  const workspace: Workspace = {
    id: workspaceId,
    name: trimmed && trimmed.length > 0 ? trimmed : `Workspace ${state.workspaces.length + 1}`,
    order: nextOrder,
  }

  return {
    workspace,
    state: {
      ...state,
      activeWorkspaceId: workspace.id,
      workspaces: [...state.workspaces, workspace],
    },
  }
}

export function renameWorkspaceInState(
  state: DesktopState,
  workspaceId: string,
  nextName: string,
): DesktopState {
  const trimmed = nextName.trim()
  if (!trimmed) return state

  let changed = false
  const nextWorkspaces = state.workspaces.map((ws) => {
    if (ws.id !== workspaceId) return ws
    if (ws.name === trimmed) return ws
    changed = true
    return { ...ws, name: trimmed }
  })

  return changed ? { ...state, workspaces: nextWorkspaces } : state
}

export function deleteWorkspaceInState(state: DesktopState, workspaceId: string): DesktopState {
  // Always keep at least one workspace.
  if (state.workspaces.length <= 1) return state

  const targetIndex = state.workspaces.findIndex((ws) => ws.id === workspaceId)
  if (targetIndex === -1) return state

  const nextWorkspaces = state.workspaces
    .filter((ws) => ws.id !== workspaceId)
    .map((ws, index) => ({ ...ws, order: index }))

  const removedWidgetIds = new Set(
    state.widgets.filter((w) => w.workspaceId === workspaceId).map((w) => w.id),
  )
  const nextWidgets = state.widgets.filter((w) => w.workspaceId !== workspaceId)
  const nextLayouts: Record<string, LayoutItem> = {}
  for (const [id, layout] of Object.entries(state.layouts)) {
    if (!removedWidgetIds.has(id)) {
      nextLayouts[id] = layout
    }
  }

  let nextActiveId = state.activeWorkspaceId
  if (nextActiveId === workspaceId) {
    const fallback = nextWorkspaces[Math.min(targetIndex, nextWorkspaces.length - 1)]
    nextActiveId = fallback ? fallback.id : nextWorkspaces[0]!.id
  }

  return {
    activeWorkspaceId: nextActiveId,
    workspaces: nextWorkspaces,
    widgets: nextWidgets,
    layouts: nextLayouts,
  }
}

export function switchWorkspaceInState(state: DesktopState, workspaceId: string): DesktopState {
  if (state.activeWorkspaceId === workspaceId) return state
  if (!state.workspaces.some((ws) => ws.id === workspaceId)) return state
  return {
    ...state,
    activeWorkspaceId: workspaceId,
  }
}
