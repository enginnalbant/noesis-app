<script setup lang="ts">
// Stage 01: Deliberately empty DOM-based desktop work surface.
</script>

<template>
  <main
    class="desktop-canvas"
    aria-label="NOESIS Desktop Canvas"
    data-testid="desktop-canvas"
  ></main>
</template>

<style>
@layer blocks {
  .desktop-canvas {
    position: relative;
    z-index: var(--z-canvas);
    display: block;
    inline-size: 100%;
    block-size: 100%;
    background-color: var(--surface-canvas);
    overflow: hidden;
  }
}
</style>
