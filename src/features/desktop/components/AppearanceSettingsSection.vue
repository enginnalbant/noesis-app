<script setup lang="ts">
import type { AppearanceMode, ResolvedAppearance } from '../preferences/types.ts'

defineProps<{
  mode: AppearanceMode
  resolved: ResolvedAppearance
}>()

const emit = defineEmits<{
  select: [mode: AppearanceMode]
}>()

interface AppearanceOption {
  readonly mode: AppearanceMode
  readonly label: string
  readonly description: string
}

const OPTIONS: readonly AppearanceOption[] = [
  {
    mode: 'system',
    label: 'System',
    description: 'Follows the device appearance.',
  },
  {
    mode: 'light',
    label: 'Light',
    description: 'Uses the Light theme.',
  },
  {
    mode: 'dark',
    label: 'Dark',
    description: 'Uses the Dark theme.',
  },
  {
    mode: 'oled',
    label: 'OLED',
    description: 'Uses the OLED-oriented dark theme.',
  },
] as const

const RESOLVED_LABELS: Record<ResolvedAppearance, string> = {
  light: 'Light',
  dark: 'Dark',
  oled: 'OLED',
}
</script>

<template>
  <section
    class="settings-section"
    aria-labelledby="settings-appearance-heading"
    data-testid="settings-appearance-section"
  >
    <div class="settings-section__header">
      <h3 id="settings-appearance-heading" class="settings-section__title">Appearance</h3>
      <span
        v-if="mode === 'system'"
        class="settings-section__meta"
        data-testid="appearance-resolved-note"
      >
        Active: {{ RESOLVED_LABELS[resolved] }}
      </span>
    </div>

    <fieldset class="appearance-group">
      <legend class="settings-sr-only">Appearance mode</legend>
      <div class="appearance-grid">
        <label
          v-for="option in OPTIONS"
          :key="option.mode"
          class="appearance-option"
          :data-selected="mode === option.mode ? 'true' : undefined"
          :data-testid="`appearance-option-${option.mode}`"
        >
          <input
            class="appearance-option__input"
            type="radio"
            name="appearance-mode"
            :value="option.mode"
            :checked="mode === option.mode"
            :data-testid="`appearance-radio-${option.mode}`"
            @change="emit('select', option.mode)"
          />
          <span class="appearance-option__content">
            <span class="appearance-option__row">
              <span class="appearance-option__label">{{ option.label }}</span>
              <span v-if="mode === option.mode" class="appearance-option__badge" aria-hidden="true">
                Active
              </span>
            </span>
            <span class="appearance-option__description">{{ option.description }}</span>
          </span>
        </label>
      </div>
    </fieldset>
  </section>
</template>

<style>
@layer blocks {
  .settings-section {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .settings-section + .settings-section {
    padding-block-start: var(--space-5);
    border-block-start: var(--border-width-thin) solid var(--border-subtle);
  }

  .settings-section__header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .settings-section__title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    font-weight: var(--weight-semibold);
    line-height: var(--leading-tight);
    color: var(--text-primary);
  }

  .settings-section__meta {
    font-size: var(--text-xs);
    color: var(--text-muted);
  }

  .settings-sr-only {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .appearance-group {
    margin: 0;
    padding: 0;
    border: 0;
    min-inline-size: 0;
  }

  .appearance-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .appearance-option {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    min-block-size: 3.5rem;
    padding: var(--space-3);
    border: var(--border-width-thin) solid var(--border-subtle);
    border-radius: var(--radius-lg);
    background-color: var(--surface-base);
    color: var(--text-primary);
    cursor: pointer;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .appearance-option:hover {
    background-color: var(--surface-subtle);
    border-color: var(--border-strong);
  }

  .appearance-option[data-selected='true'] {
    background-color: var(--accent-subtle);
    border-color: var(--accent-primary);
  }

  .appearance-option:has(.appearance-option__input:focus-visible) {
    outline: var(--focus-ring-width) solid var(--focus-ring-color);
    outline-offset: var(--focus-ring-offset);
  }

  .appearance-option__input {
    flex-shrink: 0;
    margin: 0.15rem 0 0;
    accent-color: var(--accent-primary);
    cursor: pointer;
  }

  .appearance-option__input:focus-visible {
    outline: none;
  }

  .appearance-option__content {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-inline-size: 0;
    flex: 1 1 auto;
  }

  .appearance-option__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .appearance-option__label {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    color: var(--text-primary);
  }

  .appearance-option__badge {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 1;
    color: var(--accent-primary);
  }

  .appearance-option__description {
    font-size: var(--text-xs);
    line-height: var(--leading-snug);
    color: var(--text-muted);
  }

  @media (max-width: 440px) {
    .appearance-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
}
</style>
