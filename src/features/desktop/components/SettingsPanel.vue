<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const emit = defineEmits<{
  close: []
}>()

const dialogRef = ref<HTMLElement | null>(null)
const closeButtonRef = ref<HTMLButtonElement | null>(null)

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function getFocusableElements(): HTMLElement[] {
  if (!dialogRef.value) return []
  return Array.from(dialogRef.value.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
}

const backdropPointerDown = ref(false)

function onBackdropPointerDown(event: PointerEvent): void {
  backdropPointerDown.value = event.target === event.currentTarget
}

function onBackdropClick(event: MouseEvent): void {
  const shouldClose = backdropPointerDown.value && event.target === event.currentTarget
  backdropPointerDown.value = false
  if (shouldClose) {
    emit('close')
  }
}

function onWindowKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    emit('close')
    return
  }

  if (event.key !== 'Tab') return

  const focusables = getFocusableElements()
  if (focusables.length === 0) {
    event.preventDefault()
    dialogRef.value?.focus()
    return
  }

  const first = focusables[0]!
  const last = focusables[focusables.length - 1]!
  const active = document.activeElement

  if (event.shiftKey) {
    if (active === first || !dialogRef.value?.contains(active)) {
      event.preventDefault()
      last.focus()
    }
  } else if (active === last || !dialogRef.value?.contains(active)) {
    event.preventDefault()
    first.focus()
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onWindowKeyDown, true)
  await nextTick()
  closeButtonRef.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeyDown, true)
})
</script>

<template>
  <div
    class="settings-backdrop"
    data-testid="settings-backdrop"
    @pointerdown="onBackdropPointerDown"
    @click="onBackdropClick"
  >
    <section
      ref="dialogRef"
      class="settings-panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-panel-title"
      tabindex="-1"
      data-testid="settings-panel"
    >
      <header class="settings-panel__header">
        <h2 id="settings-panel-title" class="settings-panel__title">Settings</h2>
        <button
          ref="closeButtonRef"
          type="button"
          class="settings-panel__close-btn"
          aria-label="Close settings"
          data-testid="settings-close"
          @click="emit('close')"
        >
          ×
        </button>
      </header>

      <div class="settings-panel__body" data-testid="settings-content">
        <slot />
      </div>
    </section>
  </div>
</template>

<style>
@layer blocks {
  .settings-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-overlay);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-4);
    background-color: rgb(0 0 0 / 0.36);
  }

  .settings-panel {
    display: flex;
    flex-direction: column;
    inline-size: min(29rem, 100%);
    max-block-size: calc(100dvh - var(--space-8));
    background-color: var(--surface-elevated);
    color: var(--text-primary);
    border: var(--border-width-thin) solid var(--border-strong);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-lg);
    overflow: hidden;
  }

  .settings-panel__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border-block-end: var(--border-width-thin) solid var(--border-subtle);
    flex-shrink: 0;
  }

  .settings-panel__title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-base);
    font-weight: var(--weight-semibold);
    line-height: var(--leading-tight);
    color: var(--text-primary);
  }

  .settings-panel__close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 2rem;
    block-size: 2rem;
    padding: 0;
    border: var(--border-width-thin) solid transparent;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-lg);
    line-height: 1;
    cursor: pointer;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard);
  }

  .settings-panel__close-btn:hover {
    background-color: var(--surface-subtle);
    color: var(--text-primary);
  }

  .settings-panel__body {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    flex: 1 1 auto;
    min-block-size: 8rem;
    padding: var(--space-5);
    overflow-y: auto;
    overflow-x: hidden;
  }
}
</style>
