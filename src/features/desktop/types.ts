import type { Component } from 'vue'

export interface WidgetSize {
  width: number
  height: number
}

export interface ViewportSize {
  width: number
  height: number
}

export interface WidgetDefinition<
  TConfig extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly type: string
  readonly name: string
  readonly component: Component
  readonly defaultSize: WidgetSize
  readonly minSize: WidgetSize
  readonly maxSize: WidgetSize
  readonly resizable: boolean
  readonly createDefaultConfig: () => TConfig
}

export interface WidgetInstance {
  id: string
  type: string
  workspaceId: string
  config: Record<string, unknown>
}

export interface LayoutItem {
  widgetId: string
  x: number
  y: number
  width: number
  height: number
  zOrder: number
}

export interface Workspace {
  id: string
  name: string
  order: number
}

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export interface ContextMenuState {
  widgetId: string
  x: number
  y: number
}

export interface DesktopState {
  activeWorkspaceId: string
  workspaces: Workspace[]
  widgets: WidgetInstance[]
  layouts: Record<string, LayoutItem>
}

export interface PersistedDesktopStateV1 {
  version: 1
  activeWorkspaceId: string
  workspaces: Workspace[]
  widgets: WidgetInstance[]
  layouts: Record<string, LayoutItem>
}
