import { computed, ref } from 'vue'
import type { ContextMenuState, DesktopState, LayoutItem, ViewportSize } from '../types.ts'
import { createDefaultWidgetRegistry } from '../widgets/builtinWidgets.ts'
import {
  addWidgetToWorkspace,
  clampWorkspaceLayoutsToViewport,
  createWorkspaceInState,
  deleteWorkspaceInState,
  getWorkspaceWidgets,
  removeWidgetFromState,
  renameWorkspaceInState,
  setWidgetStackOrder,
  switchWorkspaceInState,
  updateWidgetConfigInState,
  updateWidgetLayoutInState,
} from './desktopModel.ts'
import { loadDesktopState, saveDesktopState, type StorageLike } from '../persistence/storage.ts'

function getBrowserStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function useDesktopStore(storage: StorageLike | null = getBrowserStorage()) {
  const registry = createDefaultWidgetRegistry()
  const knownTypes = new Set(registry.list().map((d) => d.type))

  const state = ref<DesktopState>(loadDesktopState(storage, knownTypes))
  const selectedWidgetId = ref<string | null>(null)
  const contextMenu = ref<ContextMenuState | null>(null)

  const activeWorkspace = computed(
    () =>
      state.value.workspaces.find((ws) => ws.id === state.value.activeWorkspaceId) ??
      state.value.workspaces[0],
  )

  const activeWidgets = computed(() =>
    getWorkspaceWidgets(state.value, state.value.activeWorkspaceId),
  )

  function persist(): void {
    saveDesktopState(storage, state.value)
  }

  function clearTransientState(): void {
    selectedWidgetId.value = null
    contextMenu.value = null
  }

  function selectWidget(widgetId: string | null): void {
    selectedWidgetId.value = widgetId
    if (widgetId) {
      const next = setWidgetStackOrder(state.value, widgetId, 'front')
      if (next !== state.value) {
        state.value = next
        persist()
      }
    }
  }

  function openContextMenu(widgetId: string, x: number, y: number): void {
    selectWidget(widgetId)
    contextMenu.value = { widgetId, x, y }
  }

  function closeContextMenu(): void {
    contextMenu.value = null
  }

  function addWidget(type: string, viewport: ViewportSize): string | null {
    const def = registry.get(type)
    if (!def) return null
    const result = addWidgetToWorkspace(state.value, def, viewport)
    state.value = result.state
    selectedWidgetId.value = result.widget.id
    contextMenu.value = null
    persist()
    return result.widget.id
  }

  function removeWidget(widgetId: string): void {
    state.value = removeWidgetFromState(state.value, widgetId)
    if (selectedWidgetId.value === widgetId) {
      selectedWidgetId.value = null
    }
    if (contextMenu.value?.widgetId === widgetId) {
      contextMenu.value = null
    }
    persist()
  }

  function updateWidgetConfig(widgetId: string, patch: Record<string, unknown>): void {
    const next = updateWidgetConfigInState(state.value, widgetId, patch)
    if (next !== state.value) {
      state.value = next
      persist()
    }
  }

  function commitWidgetLayout(widgetId: string, layout: LayoutItem): void {
    const next = updateWidgetLayoutInState(state.value, widgetId, layout)
    if (next !== state.value) {
      state.value = next
      persist()
    }
  }

  function bringToFront(widgetId: string): void {
    const next = setWidgetStackOrder(state.value, widgetId, 'front')
    if (next !== state.value) {
      state.value = next
      persist()
    }
    contextMenu.value = null
  }

  function sendToBack(widgetId: string): void {
    const next = setWidgetStackOrder(state.value, widgetId, 'back')
    if (next !== state.value) {
      state.value = next
      persist()
    }
    contextMenu.value = null
  }

  function clampToViewport(viewport: ViewportSize): void {
    const next = clampWorkspaceLayoutsToViewport(state.value, viewport)
    if (next !== state.value) {
      state.value = next
    }
  }

  function createWorkspace(name?: string): void {
    const result = createWorkspaceInState(state.value, name)
    state.value = result.state
    clearTransientState()
    persist()
  }

  function renameWorkspace(workspaceId: string, name: string): void {
    const next = renameWorkspaceInState(state.value, workspaceId, name)
    if (next !== state.value) {
      state.value = next
      persist()
    }
  }

  function deleteWorkspace(workspaceId: string): void {
    const next = deleteWorkspaceInState(state.value, workspaceId)
    if (next !== state.value) {
      state.value = next
      clearTransientState()
      persist()
    }
  }

  function switchWorkspace(workspaceId: string): void {
    const next = switchWorkspaceInState(state.value, workspaceId)
    if (next !== state.value) {
      state.value = next
      clearTransientState()
      persist()
    }
  }

  return {
    registry,
    state,
    activeWorkspace,
    activeWidgets,
    selectedWidgetId,
    contextMenu,
    selectWidget,
    openContextMenu,
    closeContextMenu,
    addWidget,
    removeWidget,
    updateWidgetConfig,
    commitWidgetLayout,
    bringToFront,
    sendToBack,
    clampToViewport,
    createWorkspace,
    renameWorkspace,
    deleteWorkspace,
    switchWorkspace,
  }
}
