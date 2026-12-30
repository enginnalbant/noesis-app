<script setup lang="ts">
import { computed, ref } from 'vue'
import type {
  GradientWallpaperPresetId,
  SolidWallpaperPresetId,
  WallpaperAssetMetadata,
  WallpaperConfig,
} from '../preferences/types.ts'
import type { WallpaperOperationStatus } from '../preferences/usePreferencesStore.ts'
import { ALL_WALLPAPER_PRESETS } from '../wallpaper/wallpaperPresets.ts'

const props = defineProps<{
  wallpaper: WallpaperConfig
  activeImageUrl: string | null
  activeImageMetadata: WallpaperAssetMetadata | null
  status: WallpaperOperationStatus
  busy: boolean
  error: string | null
  notice: string | null
}>()

const emit = defineEmits<{
  selectDefault: []
  selectSolid: [presetId: SolidWallpaperPresetId]
  selectGradient: [presetId: GradientWallpaperPresetId]
  selectLocalFile: [file: File]
  removeImage: []
}>()

const fileInputRef = ref<HTMLInputElement | null>(null)

const solidPresets = computed(() =>
  ALL_WALLPAPER_PRESETS.filter(
    (preset): preset is Extract<(typeof ALL_WALLPAPER_PRESETS)[number], { mode: 'solid' }> =>
      preset.mode === 'solid',
  ),
)

const gradientPresets = computed(() =>
  ALL_WALLPAPER_PRESETS.filter(
    (preset): preset is Extract<(typeof ALL_WALLPAPER_PRESETS)[number], { mode: 'gradient' }> =>
      preset.mode === 'gradient',
  ),
)

const hasActiveImage = computed(
  () => props.wallpaper.mode === 'image' && Boolean(props.activeImageUrl),
)

const busyStatusText = computed(() => {
  if (props.status === 'applying') return 'Applying wallpaper…'
  if (props.status === 'removing') return 'Removing wallpaper…'
  return null
})

function openFilePicker(): void {
  if (props.busy) return
  fileInputRef.value?.click()
}

function onFileChange(event: Event): void {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0] ?? null
  if (input) {
    // Reset input value so selecting the same file again still triggers change.
    input.value = ''
  }
  if (!file || props.busy) return
  emit('selectLocalFile', file)
}
</script>

<template>
  <section
    class="settings-section"
    aria-labelledby="settings-wallpaper-heading"
    data-testid="settings-wallpaper-section"
  >
    <div class="settings-section__header">
      <h3 id="settings-wallpaper-heading" class="settings-section__title">Wallpaper</h3>
    </div>

    <div class="wallpaper-subsection">
      <button
        type="button"
        class="wallpaper-option wallpaper-option--default"
        :aria-pressed="wallpaper.mode === 'default'"
        :data-selected="wallpaper.mode === 'default' ? 'true' : undefined"
        :disabled="busy"
        data-testid="wallpaper-option-default"
        @click="emit('selectDefault')"
      >
        <span
          class="wallpaper-swatch wallpaper-swatch--default"
          data-wallpaper-mode="default"
          aria-hidden="true"
        />
        <span class="wallpaper-option__label">Default</span>
        <span v-if="wallpaper.mode === 'default'" class="wallpaper-option__check" aria-hidden="true"
          >✓</span
        >
      </button>
    </div>

    <div class="wallpaper-subsection" role="group" aria-labelledby="wallpaper-solid-heading">
      <h4 id="wallpaper-solid-heading" class="wallpaper-subsection__title">Solid presets</h4>
      <div class="wallpaper-grid">
        <button
          v-for="preset in solidPresets"
          :key="preset.id"
          type="button"
          class="wallpaper-option"
          :aria-pressed="wallpaper.mode === 'solid' && wallpaper.presetId === preset.id"
          :data-selected="
            wallpaper.mode === 'solid' && wallpaper.presetId === preset.id ? 'true' : undefined
          "
          :disabled="busy"
          :data-testid="`wallpaper-preset-${preset.id}`"
          @click="emit('selectSolid', preset.id)"
        >
          <span
            class="wallpaper-swatch"
            data-wallpaper-mode="solid"
            :data-wallpaper-preset="preset.id"
            aria-hidden="true"
          />
          <span class="wallpaper-option__label">{{ preset.label }}</span>
          <span
            v-if="wallpaper.mode === 'solid' && wallpaper.presetId === preset.id"
            class="wallpaper-option__check"
            aria-hidden="true"
          >
            ✓
          </span>
        </button>
      </div>
    </div>

    <div class="wallpaper-subsection" role="group" aria-labelledby="wallpaper-gradient-heading">
      <h4 id="wallpaper-gradient-heading" class="wallpaper-subsection__title">Gradient presets</h4>
      <div class="wallpaper-grid">
        <button
          v-for="preset in gradientPresets"
          :key="preset.id"
          type="button"
          class="wallpaper-option"
          :aria-pressed="wallpaper.mode === 'gradient' && wallpaper.presetId === preset.id"
          :data-selected="
            wallpaper.mode === 'gradient' && wallpaper.presetId === preset.id ? 'true' : undefined
          "
          :disabled="busy"
          :data-testid="`wallpaper-preset-${preset.id}`"
          @click="emit('selectGradient', preset.id)"
        >
          <span
            class="wallpaper-swatch"
            data-wallpaper-mode="gradient"
            :data-wallpaper-preset="preset.id"
            aria-hidden="true"
          />
          <span class="wallpaper-option__label">{{ preset.label }}</span>
          <span
            v-if="wallpaper.mode === 'gradient' && wallpaper.presetId === preset.id"
            class="wallpaper-option__check"
            aria-hidden="true"
          >
            ✓
          </span>
        </button>
      </div>
    </div>

    <div class="wallpaper-subsection" aria-labelledby="wallpaper-local-heading">
      <h4 id="wallpaper-local-heading" class="wallpaper-subsection__title">Local image</h4>
      <p class="wallpaper-local__note">
        JPEG, PNG, or WebP (up to 15 MB). Stored locally in this browser profile and never uploaded.
      </p>

      <input
        ref="fileInputRef"
        id="wallpaper-file-input"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        class="settings-sr-only"
        aria-label="Choose local wallpaper image"
        :disabled="busy"
        data-testid="wallpaper-file-input"
        @change="onFileChange"
      />

      <div
        v-if="hasActiveImage && activeImageUrl"
        class="wallpaper-local__preview-card"
        data-testid="wallpaper-local-preview-card"
      >
        <img
          class="wallpaper-local__preview"
          :src="activeImageUrl"
          alt="Active local wallpaper preview"
          decoding="async"
          data-testid="wallpaper-local-preview"
        />
        <div class="wallpaper-local__preview-meta">
          <span class="wallpaper-local__preview-label">Active local image</span>
          <span v-if="activeImageMetadata" class="wallpaper-local__preview-dims">
            {{ activeImageMetadata.width }} × {{ activeImageMetadata.height }}
          </span>
        </div>
      </div>

      <div class="wallpaper-local__actions">
        <button
          type="button"
          class="wallpaper-action-btn wallpaper-action-btn--primary"
          :disabled="busy"
          data-testid="wallpaper-choose-btn"
          @click="openFilePicker"
        >
          {{ hasActiveImage ? 'Replace image' : 'Choose image' }}
        </button>
        <button
          v-if="wallpaper.mode === 'image'"
          type="button"
          class="wallpaper-action-btn"
          :disabled="busy"
          data-testid="wallpaper-remove-btn"
          @click="emit('removeImage')"
        >
          Remove image
        </button>
      </div>

      <p
        v-if="busyStatusText"
        class="wallpaper-feedback wallpaper-feedback--status"
        role="status"
        aria-live="polite"
        data-testid="wallpaper-busy-status"
      >
        {{ busyStatusText }}
      </p>

      <p
        v-else-if="error"
        class="wallpaper-feedback wallpaper-feedback--error"
        role="alert"
        data-testid="wallpaper-error"
      >
        {{ error }}
      </p>

      <p
        v-else-if="notice"
        class="wallpaper-feedback wallpaper-feedback--notice"
        role="status"
        aria-live="polite"
        data-testid="wallpaper-notice"
      >
        {{ notice }}
      </p>
    </div>
  </section>
</template>

<style>
@layer blocks {
  .wallpaper-subsection {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .wallpaper-subsection__title {
    margin: 0;
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    color: var(--text-muted);
  }

  .wallpaper-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .wallpaper-option {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    inline-size: 100%;
    min-block-size: 2.5rem;
    padding: var(--space-2) var(--space-3);
    border: var(--border-width-thin) solid var(--border-subtle);
    border-radius: var(--radius-lg);
    background-color: var(--surface-base);
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    text-align: start;
    cursor: pointer;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .wallpaper-option:hover:not(:disabled) {
    background-color: var(--surface-subtle);
    border-color: var(--border-strong);
  }

  .wallpaper-option[data-selected='true'] {
    background-color: var(--accent-subtle);
    border-color: var(--accent-primary);
  }

  .wallpaper-option:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .wallpaper-swatch {
    flex-shrink: 0;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    border-radius: var(--radius-sm);
    border: var(--border-width-thin) solid var(--border-strong);
  }

  .wallpaper-swatch--default {
    background-color: var(--surface-canvas);
  }

  .wallpaper-option__label {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .wallpaper-option__check {
    flex-shrink: 0;
    color: var(--accent-primary);
    font-weight: var(--weight-semibold);
  }

  .wallpaper-local__note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-normal);
    color: var(--text-muted);
  }

  .wallpaper-local__preview-card {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2);
    border: var(--border-width-thin) solid var(--border-subtle);
    border-radius: var(--radius-lg);
    background-color: var(--surface-base);
  }

  .wallpaper-local__preview {
    display: block;
    inline-size: 100%;
    block-size: 7.5rem;
    object-fit: cover;
    object-position: center;
    border-radius: var(--radius-md);
    border: var(--border-width-thin) solid var(--border-subtle);
  }

  .wallpaper-local__preview-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: var(--text-xs);
  }

  .wallpaper-local__preview-label {
    color: var(--text-primary);
    font-weight: var(--weight-medium);
  }

  .wallpaper-local__preview-dims {
    color: var(--text-muted);
  }

  .wallpaper-local__actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .wallpaper-action-btn {
    min-block-size: 2.25rem;
    padding: var(--space-2) var(--space-3);
    border: var(--border-width-thin) solid var(--border-subtle);
    border-radius: var(--radius-md);
    background-color: var(--surface-base);
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .wallpaper-action-btn:hover:not(:disabled) {
    background-color: var(--surface-subtle);
    border-color: var(--border-strong);
  }

  .wallpaper-action-btn--primary {
    background-color: var(--accent-primary);
    border-color: var(--accent-primary);
    color: var(--text-on-accent);
  }

  .wallpaper-action-btn--primary:hover:not(:disabled) {
    background-color: var(--accent-primary-hover);
    border-color: var(--accent-primary-hover);
  }

  .wallpaper-action-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .wallpaper-feedback {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    font-size: var(--text-xs);
    line-height: var(--leading-normal);
  }

  .wallpaper-feedback--status,
  .wallpaper-feedback--notice {
    background-color: var(--surface-subtle);
    color: var(--text-secondary);
    border: var(--border-width-thin) solid var(--border-subtle);
  }

  .wallpaper-feedback--error {
    background-color: var(--surface-subtle);
    color: var(--status-danger, var(--text-primary));
    border: var(--border-width-thin) solid var(--status-danger, var(--border-strong));
  }

  @media (max-width: 440px) {
    .wallpaper-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
}
</style>
