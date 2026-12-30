<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  instanceId: string
  config: Record<string, unknown>
}>()

const emit = defineEmits<{
  'update:config': [patch: Record<string, unknown>]
}>()

const text = computed(() => (typeof props.config.text === 'string' ? props.config.text : ''))

function onInput(event: Event): void {
  const target = event.target
  if (target instanceof HTMLTextAreaElement) {
    emit('update:config', { text: target.value })
  }
}
</script>

<template>
  <div class="note-widget">
    <textarea
      :id="`note-input-${instanceId}`"
      class="note-widget__input"
      :value="text"
      aria-label="Note content"
      placeholder="Write a note..."
      @input="onInput"
    />
  </div>
</template>

<style>
@layer blocks {
  .note-widget {
    display: flex;
    inline-size: 100%;
    block-size: 100%;
    padding: var(--space-3);
  }

  .note-widget__input {
    inline-size: 100%;
    block-size: 100%;
    resize: none;
    border: none;
    background: transparent;
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: var(--leading-normal);
  }

  .note-widget__input::placeholder {
    color: var(--text-muted);
  }

  .note-widget__input:focus {
    outline: none;
  }
}
</style>
