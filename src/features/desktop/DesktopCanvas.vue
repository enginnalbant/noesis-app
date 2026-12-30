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
    display: block;
    inline-size: 100%;
    block-size: 100%;
    min-block-size: 100dvh;
    background-color: var(--canvas-background);
    overflow: hidden;
  }
}
</style>
