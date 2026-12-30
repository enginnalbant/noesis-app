<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ContextMenuState, ViewportSize } from '../types.ts'

const props = defineProps<{
  menu: ContextMenuState
  viewport: ViewportSize
}>()

const emit = defineEmits<{
  bringToFront: [widgetId: string]
  sendToBack: [widgetId: string]
  remove: [widgetId: string]
  close: []
}>()

const MENU_ESTIMATED_WIDTH = 176
const MENU_ESTIMATED_HEIGHT = 124
const VIEWPORT_PADDING = 8

const menuRef = ref<HTMLDivElement | null>(null)

const positionStyle = computed(() => {
  const maxX = Math.max(
    VIEWPORT_PADDING,
    props.viewport.width - MENU_ESTIMATED_WIDTH - VIEWPORT_PADDING,
  )
  const maxY = Math.max(
    VIEWPORT_PADDING,
    props.viewport.height - MENU_ESTIMATED_HEIGHT - VIEWPORT_PADDING,
  )
  const x = Math.min(Math.max(VIEWPORT_PADDING, Math.round(props.menu.x)), maxX)
  const y = Math.min(Math.max(VIEWPORT_PADDING, Math.round(props.menu.y)), maxY)

  return {
    transform: `translate3d(${x}px, ${y}px, 0)`,
  }
})

function onWindowPointerDown(event: PointerEvent): void {
  const target = event.target
  if (menuRef.value && target instanceof Node && !menuRef.value.contains(target)) {
    emit('close')
  }
}

function onWindowKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}

onMounted(async () => {
  window.addEventListener('pointerdown', onWindowPointerDown, true)
  window.addEventListener('keydown', onWindowKeyDown)
  await nextTick()
  const firstBtn = menuRef.value?.querySelector('button')
  firstBtn?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onWindowPointerDown, true)
  window.removeEventListener('keydown', onWindowKeyDown)
})
</script>

<template>
  <div
    ref="menuRef"
    class="widget-context-menu"
    role="menu"
    aria-label="Widget actions"
    :style="positionStyle"
    @contextmenu.prevent
  >
    <button
      type="button"
      class="widget-context-menu__item"
      role="menuitem"
      @click="emit('bringToFront', menu.widgetId)"
    >
      Bring to front
    </button>
    <button
      type="button"
      class="widget-context-menu__item"
      role="menuitem"
      @click="emit('sendToBack', menu.widgetId)"
    >
      Send to back
    </button>
    <hr class="widget-context-menu__separator" />
    <button
      type="button"
      class="widget-context-menu__item widget-context-menu__item--danger"
      role="menuitem"
      @click="emit('remove', menu.widgetId)"
    >
      Remove widget
    </button>
  </div>
</template>

<style>
@layer blocks {
  .widget-context-menu {
    position: fixed;
    inset-block-start: 0;
    inset-inline-start: 0;
    z-index: var(--z-overlay);
    min-inline-size: 10.5rem;
    padding: var(--space-1);
    background-color: var(--surface-elevated);
    color: var(--text-primary);
    border: var(--border-width-thin) solid var(--border-strong);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-lg);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .widget-context-menu__item {
    display: flex;
    align-items: center;
    inline-size: 100%;
    padding: var(--space-2) var(--space-3);
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--duration-fast) var(--ease-standard);
  }

  .widget-context-menu__item:hover,
  .widget-context-menu__item:focus-visible {
    background-color: var(--surface-subtle);
  }

  .widget-context-menu__separator {
    inline-size: 100%;
    block-size: var(--border-width-thin);
    margin: var(--space-1) 0;
    border: none;
    background-color: var(--border-subtle);
  }
}
</style>
