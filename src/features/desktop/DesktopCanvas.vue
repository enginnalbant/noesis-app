<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ViewportSize } from './types.ts'
import type { WallpaperConfig } from './preferences/types.ts'
import { useDesktopStore } from './state/useDesktopStore.ts'
import DesktopWallpaper from './wallpaper/DesktopWallpaper.vue'
import WidgetFrame from './widgets/WidgetFrame.vue'
import WidgetContextMenu from './components/WidgetContextMenu.vue'
import WorkspaceBar from './components/WorkspaceBar.vue'
import SettingsPanel from './components/SettingsPanel.vue'

defineProps<{
  wallpaper?: WallpaperConfig
}>()

const store = useDesktopStore()
const canvasRef = ref<HTMLElement | null>(null)
const workspaceBarRef = ref<InstanceType<typeof WorkspaceBar> | null>(null)
const settingsOpen = ref(false)
const viewport = ref<ViewportSize>({
  width: typeof window !== 'undefined' ? window.innerWidth : 1440,
  height: typeof window !== 'undefined' ? window.innerHeight : 900,
})

function openSettings(): void {
  store.closeContextMenu()
  settingsOpen.value = true
}

async function closeSettings(): Promise<void> {
  settingsOpen.value = false
  await nextTick()
  workspaceBarRef.value?.focusSettingsTrigger()
}

function syncViewport(): void {
  const rect = canvasRef.value?.getBoundingClientRect()
  const width = rect && rect.width > 0 ? Math.round(rect.width) : window.innerWidth
  const height = rect && rect.height > 0 ? Math.round(rect.height) : window.innerHeight
  viewport.value = { width, height }
  store.clampToViewport(viewport.value)
}

function onCanvasPointerDown(event: PointerEvent): void {
  if (event.target === event.currentTarget) {
    store.selectWidget(null)
    store.closeContextMenu()
  }
}

onMounted(() => {
  syncViewport()
  window.addEventListener('resize', syncViewport)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', syncViewport)
})
</script>

<template>
  <main
    ref="canvasRef"
    class="desktop-canvas"
    aria-label="NOESIS Desktop Canvas"
    data-testid="desktop-canvas"
    @pointerdown="onCanvasPointerDown"
  >
    <DesktopWallpaper :wallpaper="wallpaper" />

    <template v-for="widget in store.activeWidgets.value" :key="widget.id">
      <WidgetFrame
        v-if="store.state.value.layouts[widget.id]"
        :widget="widget"
        :definition="store.registry.get(widget.type)"
        :layout="store.state.value.layouts[widget.id]!"
        :selected="store.selectedWidgetId.value === widget.id"
        :viewport="viewport"
        @select="store.selectWidget"
        @commit-layout="store.commitWidgetLayout"
        @update-config="store.updateWidgetConfig"
        @open-context-menu="store.openContextMenu"
        @remove="store.removeWidget"
      />
    </template>

    <WidgetContextMenu
      v-if="store.contextMenu.value"
      :menu="store.contextMenu.value"
      :viewport="viewport"
      @bring-to-front="store.bringToFront"
      @send-to-back="store.sendToBack"
      @remove="store.removeWidget"
      @close="store.closeContextMenu"
    />

    <WorkspaceBar
      ref="workspaceBarRef"
      :workspaces="store.state.value.workspaces"
      :active-workspace-id="store.state.value.activeWorkspaceId"
      :widget-definitions="store.registry.list()"
      :settings-open="settingsOpen"
      @switch-workspace="store.switchWorkspace"
      @create-workspace="store.createWorkspace()"
      @rename-workspace="store.renameWorkspace"
      @delete-workspace="store.deleteWorkspace"
      @add-widget="(type) => store.addWidget(type, viewport)"
      @open-settings="openSettings"
    />

    <SettingsPanel v-if="settingsOpen" @close="closeSettings" />
  </main>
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
