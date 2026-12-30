<script setup lang="ts">
import { computed } from 'vue'
import type { WallpaperConfig } from '../preferences/types.ts'
import { resolveWallpaperRenderState } from './wallpaperPresets.ts'

const props = defineProps<{
  wallpaper?: WallpaperConfig
  imageObjectUrl?: string | null
}>()

const activeImageUrl = computed<string | null>(() => {
  if (props.wallpaper?.mode !== 'image') return null
  const url = props.imageObjectUrl
  return typeof url === 'string' && url.startsWith('blob:') ? url : null
})

const renderState = computed(() => resolveWallpaperRenderState(props.wallpaper))

const effectiveMode = computed<'default' | 'solid' | 'gradient' | 'image'>(() =>
  activeImageUrl.value ? 'image' : renderState.value.mode,
)

const effectivePresetId = computed(() =>
  activeImageUrl.value ? undefined : (renderState.value.presetId ?? undefined),
)
</script>

<template>
  <div
    class="desktop-wallpaper"
    aria-hidden="true"
    data-testid="desktop-wallpaper"
    :data-wallpaper-mode="effectiveMode"
    :data-wallpaper-preset="effectivePresetId"
  >
    <img
      v-if="activeImageUrl"
      class="desktop-wallpaper__image"
      :src="activeImageUrl"
      alt=""
      decoding="async"
      draggable="false"
      data-testid="desktop-wallpaper-image"
    />
  </div>
</template>

<style>
@layer blocks {
  .desktop-wallpaper {
    position: absolute;
    inset: 0;
    pointer-events: none;
    user-select: none;
    background: transparent;
    overflow: hidden;
  }

  .desktop-wallpaper__image {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    object-fit: cover;
    object-position: center;
    pointer-events: none;
    user-select: none;
  }

  /* Restrained built-in solid presets (sRGB baseline) */
  .desktop-wallpaper[data-wallpaper-mode='solid'][data-wallpaper-preset='slate-mist'],
  .wallpaper-swatch[data-wallpaper-mode='solid'][data-wallpaper-preset='slate-mist'] {
    background-color: #eef1f6;
  }

  .desktop-wallpaper[data-wallpaper-mode='solid'][data-wallpaper-preset='warm-stone'],
  .wallpaper-swatch[data-wallpaper-mode='solid'][data-wallpaper-preset='warm-stone'] {
    background-color: #f2efe9;
  }

  .desktop-wallpaper[data-wallpaper-mode='solid'][data-wallpaper-preset='deep-slate'],
  .wallpaper-swatch[data-wallpaper-mode='solid'][data-wallpaper-preset='deep-slate'] {
    background-color: #141922;
  }

  .desktop-wallpaper[data-wallpaper-mode='solid'][data-wallpaper-preset='midnight-ink'],
  .wallpaper-swatch[data-wallpaper-mode='solid'][data-wallpaper-preset='midnight-ink'] {
    background-color: #0b0e14;
  }

  /* Restrained built-in 2-stop gradient presets (sRGB baseline) */
  .desktop-wallpaper[data-wallpaper-mode='gradient'][data-wallpaper-preset='horizon-mist'],
  .wallpaper-swatch[data-wallpaper-mode='gradient'][data-wallpaper-preset='horizon-mist'] {
    background-image: linear-gradient(160deg, #f4f6fa 0%, #e4e9f2 100%);
  }

  .desktop-wallpaper[data-wallpaper-mode='gradient'][data-wallpaper-preset='nordic-dusk'],
  .wallpaper-swatch[data-wallpaper-mode='gradient'][data-wallpaper-preset='nordic-dusk'] {
    background-image: linear-gradient(155deg, #252f3f 0%, #161c27 100%);
  }

  .desktop-wallpaper[data-wallpaper-mode='gradient'][data-wallpaper-preset='indigo-night'],
  .wallpaper-swatch[data-wallpaper-mode='gradient'][data-wallpaper-preset='indigo-night'] {
    background-image: linear-gradient(155deg, #161d30 0%, #0b0f1a 100%);
  }

  .desktop-wallpaper[data-wallpaper-mode='gradient'][data-wallpaper-preset='graphite-glow'],
  .wallpaper-swatch[data-wallpaper-mode='gradient'][data-wallpaper-preset='graphite-glow'] {
    background-image: linear-gradient(160deg, #22262e 0%, #111318 100%);
  }

  /* OKLCH progressive enhancement for built-in presets */
  @supports (color: oklch(0.955 0.007 255)) {
    .desktop-wallpaper[data-wallpaper-mode='solid'][data-wallpaper-preset='slate-mist'],
    .wallpaper-swatch[data-wallpaper-mode='solid'][data-wallpaper-preset='slate-mist'] {
      background-color: oklch(0.955 0.007 255);
    }

    .desktop-wallpaper[data-wallpaper-mode='solid'][data-wallpaper-preset='warm-stone'],
    .wallpaper-swatch[data-wallpaper-mode='solid'][data-wallpaper-preset='warm-stone'] {
      background-color: oklch(0.95 0.008 80);
    }

    .desktop-wallpaper[data-wallpaper-mode='solid'][data-wallpaper-preset='deep-slate'],
    .wallpaper-swatch[data-wallpaper-mode='solid'][data-wallpaper-preset='deep-slate'] {
      background-color: oklch(0.205 0.014 258);
    }

    .desktop-wallpaper[data-wallpaper-mode='solid'][data-wallpaper-preset='midnight-ink'],
    .wallpaper-swatch[data-wallpaper-mode='solid'][data-wallpaper-preset='midnight-ink'] {
      background-color: oklch(0.145 0.012 260);
    }

    .desktop-wallpaper[data-wallpaper-mode='gradient'][data-wallpaper-preset='horizon-mist'],
    .wallpaper-swatch[data-wallpaper-mode='gradient'][data-wallpaper-preset='horizon-mist'] {
      background-image: linear-gradient(
        160deg,
        oklch(0.972 0.005 258) 0%,
        oklch(0.932 0.01 258) 100%
      );
    }

    .desktop-wallpaper[data-wallpaper-mode='gradient'][data-wallpaper-preset='nordic-dusk'],
    .wallpaper-swatch[data-wallpaper-mode='gradient'][data-wallpaper-preset='nordic-dusk'] {
      background-image: linear-gradient(
        155deg,
        oklch(0.305 0.022 256) 0%,
        oklch(0.22 0.016 258) 100%
      );
    }

    .desktop-wallpaper[data-wallpaper-mode='gradient'][data-wallpaper-preset='indigo-night'],
    .wallpaper-swatch[data-wallpaper-mode='gradient'][data-wallpaper-preset='indigo-night'] {
      background-image: linear-gradient(
        155deg,
        oklch(0.23 0.028 264) 0%,
        oklch(0.155 0.018 264) 100%
      );
    }

    .desktop-wallpaper[data-wallpaper-mode='gradient'][data-wallpaper-preset='graphite-glow'],
    .wallpaper-swatch[data-wallpaper-mode='gradient'][data-wallpaper-preset='graphite-glow'] {
      background-image: linear-gradient(
        160deg,
        oklch(0.265 0.008 260) 0%,
        oklch(0.175 0.006 260) 100%
      );
    }
  }
}
</style>
