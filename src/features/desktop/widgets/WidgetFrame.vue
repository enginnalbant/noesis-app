<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type {
  LayoutItem,
  ResizeDirection,
  ViewportSize,
  WidgetDefinition,
  WidgetInstance,
} from '../types.ts'
import { clampPosition, computeResizedLayout } from '../layout/geometry.ts'

const props = defineProps<{
  widget: WidgetInstance
  definition: WidgetDefinition | undefined
  layout: LayoutItem
  selected: boolean
  viewport: ViewportSize
}>()

const emit = defineEmits<{
  select: [widgetId: string]
  commitLayout: [widgetId: string, layout: LayoutItem]
  updateConfig: [widgetId: string, patch: Record<string, unknown>]
  openContextMenu: [widgetId: string, x: number, y: number]
  remove: [widgetId: string]
}>()

const RESIZE_DIRECTIONS: readonly ResizeDirection[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

const interactionMode = ref<'idle' | 'dragging' | 'resizing'>('idle')
const draftLayout = ref<LayoutItem | null>(null)

let activePointerId: number | null = null
let startClientX = 0
let startClientY = 0
let startLayout: LayoutItem | null = null
let activeResizeDir: ResizeDirection | null = null
let captureEl: HTMLElement | null = null

const displayLayout = computed(() => draftLayout.value ?? props.layout)

const frameStyle = computed(() => ({
  transform: `translate3d(${displayLayout.value.x}px, ${displayLayout.value.y}px, 0)`,
  width: `${displayLayout.value.width}px`,
  height: `${displayLayout.value.height}px`,
  zIndex: `calc(var(--z-surface) + ${displayLayout.value.zOrder})`,
}))

function cleanupPointerSession(): void {
  if (captureEl && activePointerId !== null && captureEl.hasPointerCapture(activePointerId)) {
    captureEl.releasePointerCapture(activePointerId)
  }
  activePointerId = null
  startLayout = null
  activeResizeDir = null
  captureEl = null
  interactionMode.value = 'idle'
  draftLayout.value = null
}

function onFramePointerDown(): void {
  emit('select', props.widget.id)
}

function onHeaderPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  const target = event.target
  if (target instanceof HTMLElement && target.closest('button')) return

  emit('select', props.widget.id)

  const handle = event.currentTarget
  if (!(handle instanceof HTMLElement)) return

  interactionMode.value = 'dragging'
  activePointerId = event.pointerId
  startClientX = event.clientX
  startClientY = event.clientY
  startLayout = { ...props.layout }
  draftLayout.value = { ...props.layout }
  captureEl = handle
  handle.setPointerCapture(event.pointerId)
}

function onHeaderPointerMove(event: PointerEvent): void {
  if (interactionMode.value !== 'dragging' || event.pointerId !== activePointerId || !startLayout) {
    return
  }
  const dx = event.clientX - startClientX
  const dy = event.clientY - startClientY
  const nextPos = clampPosition(
    startLayout.x + dx,
    startLayout.y + dy,
    startLayout.width,
    startLayout.height,
    props.viewport,
  )
  draftLayout.value = {
    ...startLayout,
    x: nextPos.x,
    y: nextPos.y,
  }
}

function onHeaderPointerUp(event: PointerEvent): void {
  if (interactionMode.value !== 'dragging' || event.pointerId !== activePointerId) return
  const committed = draftLayout.value
  cleanupPointerSession()
  if (committed) {
    emit('commitLayout', props.widget.id, committed)
  }
}

function onPointerCancel(event: PointerEvent): void {
  if (event.pointerId !== activePointerId) return
  cleanupPointerSession()
}

function onResizePointerDown(direction: ResizeDirection, event: PointerEvent): void {
  if (event.button !== 0 || !props.definition?.resizable) return
  event.stopPropagation()

  emit('select', props.widget.id)

  const handle = event.currentTarget
  if (!(handle instanceof HTMLElement)) return

  interactionMode.value = 'resizing'
  activePointerId = event.pointerId
  activeResizeDir = direction
  startClientX = event.clientX
  startClientY = event.clientY
  startLayout = { ...props.layout }
  draftLayout.value = { ...props.layout }
  captureEl = handle
  handle.setPointerCapture(event.pointerId)
}

function onResizePointerMove(event: PointerEvent): void {
  if (
    interactionMode.value !== 'resizing' ||
    event.pointerId !== activePointerId ||
    !startLayout ||
    !activeResizeDir ||
    !props.definition
  ) {
    return
  }
  const dx = event.clientX - startClientX
  const dy = event.clientY - startClientY
  draftLayout.value = computeResizedLayout(
    startLayout,
    activeResizeDir,
    dx,
    dy,
    {
      minSize: props.definition.minSize,
      maxSize: props.definition.maxSize,
    },
    props.viewport,
  )
}

function onResizePointerUp(event: PointerEvent): void {
  if (interactionMode.value !== 'resizing' || event.pointerId !== activePointerId) return
  const committed = draftLayout.value
  cleanupPointerSession()
  if (committed) {
    emit('commitLayout', props.widget.id, committed)
  }
}

function onContextMenu(event: MouseEvent): void {
  event.preventDefault()
  event.stopPropagation()
  emit('openContextMenu', props.widget.id, event.clientX, event.clientY)
}

function onMenuButtonClick(event: MouseEvent): void {
  event.stopPropagation()
  const button = event.currentTarget
  if (button instanceof HTMLElement) {
    const rect = button.getBoundingClientRect()
    emit('openContextMenu', props.widget.id, rect.left, rect.bottom + 4)
  }
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && interactionMode.value !== 'idle') {
    event.preventDefault()
    cleanupPointerSession()
    return
  }

  // Only handle frame-level keyboard shortcuts when focus is on the frame itself,
  // not inside interactive widget content such as textareas or inputs.
  if (event.target !== event.currentTarget) return

  const step = event.shiftKey ? 24 : 8

  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    emit('remove', props.widget.id)
    return
  }

  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
  event.preventDefault()

  const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0
  const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0

  if (event.altKey && props.definition?.resizable) {
    const dir: ResizeDirection = dx !== 0 ? 'e' : 's'
    const resized = computeResizedLayout(
      props.layout,
      dir,
      dx,
      dy,
      { minSize: props.definition.minSize, maxSize: props.definition.maxSize },
      props.viewport,
    )
    emit('commitLayout', props.widget.id, resized)
    return
  }

  const moved = clampPosition(
    props.layout.x + dx,
    props.layout.y + dy,
    props.layout.width,
    props.layout.height,
    props.viewport,
  )
  emit('commitLayout', props.widget.id, { ...props.layout, x: moved.x, y: moved.y })
}

onBeforeUnmount(() => {
  cleanupPointerSession()
})
</script>

<template>
  <section
    class="widget-frame"
    :data-selected="selected ? 'true' : undefined"
    :data-interaction="interactionMode !== 'idle' ? interactionMode : undefined"
    :data-widget-id="widget.id"
    :data-widget-type="widget.type"
    :style="frameStyle"
    :aria-label="`${definition?.name ?? 'Unknown'} widget`"
    tabindex="0"
    @pointerdown="onFramePointerDown"
    @contextmenu="onContextMenu"
    @keydown="onKeyDown"
  >
    <header
      class="widget-frame__header"
      data-testid="widget-drag-handle"
      @pointerdown="onHeaderPointerDown"
      @pointermove="onHeaderPointerMove"
      @pointerup="onHeaderPointerUp"
      @pointercancel="onPointerCancel"
    >
      <span class="widget-frame__title">{{ definition?.name ?? 'Unknown Widget' }}</span>
      <div class="widget-frame__actions">
        <button
          type="button"
          class="widget-frame__action-btn"
          aria-label="Widget actions"
          @click="onMenuButtonClick"
        >
          ⋯
        </button>
        <button
          type="button"
          class="widget-frame__action-btn"
          aria-label="Remove widget"
          @click.stop="emit('remove', widget.id)"
        >
          ×
        </button>
      </div>
    </header>

    <div class="widget-frame__body">
      <component
        :is="definition.component"
        v-if="definition"
        :instance-id="widget.id"
        :config="widget.config"
        @update:config="(patch: Record<string, unknown>) => emit('updateConfig', widget.id, patch)"
      />
      <div v-else class="widget-frame__fallback" role="status">
        Widget type "{{ widget.type }}" is unavailable.
      </div>
    </div>

    <template v-if="definition?.resizable">
      <div
        v-for="dir in RESIZE_DIRECTIONS"
        :key="dir"
        class="widget-frame__resize-handle"
        :data-resize-dir="dir"
        aria-hidden="true"
        @pointerdown="onResizePointerDown(dir, $event)"
        @pointermove="onResizePointerMove"
        @pointerup="onResizePointerUp"
        @pointercancel="onPointerCancel"
      />
    </template>
  </section>
</template>

<style>
@layer blocks {
  .widget-frame {
    position: absolute;
    inset-block-start: 0;
    inset-inline-start: 0;
    display: flex;
    flex-direction: column;
    background-color: var(--surface-base);
    color: var(--text-primary);
    border: var(--border-width-thin) solid var(--border-subtle);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-md);
    overflow: visible;
    user-select: none;
  }

  .widget-frame[data-selected='true'] {
    border-color: var(--accent-primary);
    box-shadow: var(--shadow-lg);
  }

  .widget-frame[data-interaction='dragging'] {
    cursor: grabbing;
  }

  .widget-frame__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    block-size: 2.25rem;
    padding-inline: var(--space-3);
    background-color: var(--surface-subtle);
    border-block-end: var(--border-width-thin) solid var(--border-subtle);
    border-start-start-radius: calc(var(--radius-lg) - var(--border-width-thin));
    border-start-end-radius: calc(var(--radius-lg) - var(--border-width-thin));
    cursor: grab;
    touch-action: none;
  }

  .widget-frame[data-interaction='dragging'] .widget-frame__header {
    cursor: grabbing;
  }

  .widget-frame__title {
    font-size: var(--text-xs);
    font-weight: var(--weight-semibold);
    color: var(--text-secondary);
    letter-spacing: var(--tracking-wide);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .widget-frame__actions {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }

  .widget-frame__action-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 1.5rem;
    block-size: 1.5rem;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-sm);
    line-height: 1;
    cursor: pointer;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard);
  }

  .widget-frame__action-btn:hover {
    background-color: var(--border-subtle);
    color: var(--text-primary);
  }

  .widget-frame__body {
    flex: 1 1 auto;
    min-block-size: 0;
    overflow: hidden;
    user-select: text;
    border-end-start-radius: calc(var(--radius-lg) - var(--border-width-thin));
    border-end-end-radius: calc(var(--radius-lg) - var(--border-width-thin));
  }

  .widget-frame__fallback {
    padding: var(--space-4);
    font-size: var(--text-sm);
    color: var(--text-muted);
  }

  /* 8-way resize handles */
  .widget-frame__resize-handle {
    position: absolute;
    touch-action: none;
    z-index: 2;
  }

  .widget-frame__resize-handle[data-resize-dir='n'] {
    inset-block-start: -4px;
    inset-inline: 8px;
    block-size: 8px;
    cursor: ns-resize;
  }

  .widget-frame__resize-handle[data-resize-dir='s'] {
    inset-block-end: -4px;
    inset-inline: 8px;
    block-size: 8px;
    cursor: ns-resize;
  }

  .widget-frame__resize-handle[data-resize-dir='e'] {
    inset-inline-end: -4px;
    inset-block: 8px;
    inline-size: 8px;
    cursor: ew-resize;
  }

  .widget-frame__resize-handle[data-resize-dir='w'] {
    inset-inline-start: -4px;
    inset-block: 8px;
    inline-size: 8px;
    cursor: ew-resize;
  }

  .widget-frame__resize-handle[data-resize-dir='ne'] {
    inset-block-start: -5px;
    inset-inline-end: -5px;
    inline-size: 12px;
    block-size: 12px;
    cursor: nesw-resize;
  }

  .widget-frame__resize-handle[data-resize-dir='nw'] {
    inset-block-start: -5px;
    inset-inline-start: -5px;
    inline-size: 12px;
    block-size: 12px;
    cursor: nwse-resize;
  }

  .widget-frame__resize-handle[data-resize-dir='se'] {
    inset-block-end: -5px;
    inset-inline-end: -5px;
    inline-size: 12px;
    block-size: 12px;
    cursor: nwse-resize;
  }

  .widget-frame__resize-handle[data-resize-dir='sw'] {
    inset-block-end: -5px;
    inset-inline-start: -5px;
    inline-size: 12px;
    block-size: 12px;
    cursor: nesw-resize;
  }
}
</style>
