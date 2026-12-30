import { markRaw } from 'vue'
import type { WidgetDefinition } from '../types.ts'
import { createWidgetRegistry } from './registry.ts'
import NoteWidget from './NoteWidget.vue'

export const noteWidgetDefinition: WidgetDefinition<{ text: string }> = {
  type: 'note',
  name: 'Note',
  component: markRaw(NoteWidget),
  defaultSize: { width: 280, height: 220 },
  minSize: { width: 180, height: 140 },
  maxSize: { width: 640, height: 560 },
  resizable: true,
  createDefaultConfig: () => ({ text: '' }),
}

export function createDefaultWidgetRegistry() {
  return createWidgetRegistry([noteWidgetDefinition])
}
