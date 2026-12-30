<script setup lang="ts">
import { nextTick, ref } from 'vue'
import type { WidgetDefinition, Workspace } from '../types.ts'

defineProps<{
  workspaces: readonly Workspace[]
  activeWorkspaceId: string
  widgetDefinitions: readonly WidgetDefinition[]
  settingsOpen?: boolean
}>()

const emit = defineEmits<{
  switchWorkspace: [workspaceId: string]
  createWorkspace: []
  renameWorkspace: [workspaceId: string, name: string]
  deleteWorkspace: [workspaceId: string]
  addWidget: [type: string]
  openSettings: []
}>()

const editingWorkspaceId = ref<string | null>(null)
const draftName = ref('')
const renameInputRef = ref<HTMLInputElement[] | null>(null)
const settingsTriggerRef = ref<HTMLButtonElement | null>(null)

function focusSettingsTrigger(): void {
  settingsTriggerRef.value?.focus()
}

defineExpose({ focusSettingsTrigger })

async function startRename(ws: Workspace): Promise<void> {
  editingWorkspaceId.value = ws.id
  draftName.value = ws.name
  await nextTick()
  const input = renameInputRef.value?.[0]
  input?.focus()
  input?.select()
}

function commitRename(): void {
  if (!editingWorkspaceId.value) return
  const id = editingWorkspaceId.value
  const trimmed = draftName.value.trim()
  editingWorkspaceId.value = null
  if (trimmed) {
    emit('renameWorkspace', id, trimmed)
  }
}

function cancelRename(): void {
  editingWorkspaceId.value = null
}
</script>

<template>
  <nav class="workspace-bar" aria-label="Workspace and widget controls">
    <div class="workspace-bar__group" role="tablist" aria-label="Workspaces">
      <div
        v-for="ws in workspaces"
        :key="ws.id"
        class="workspace-bar__tab-wrap"
        :data-active="ws.id === activeWorkspaceId ? 'true' : undefined"
      >
        <input
          v-if="editingWorkspaceId === ws.id"
          ref="renameInputRef"
          v-model="draftName"
          type="text"
          class="workspace-bar__rename-input"
          aria-label="Rename workspace"
          maxlength="32"
          @keydown.enter="commitRename"
          @keydown.escape="cancelRename"
          @blur="commitRename"
        />
        <button
          v-else
          type="button"
          role="tab"
          class="workspace-bar__tab"
          :aria-selected="ws.id === activeWorkspaceId"
          @click="emit('switchWorkspace', ws.id)"
          @dblclick="startRename(ws)"
        >
          {{ ws.name }}
        </button>
        <button
          v-if="editingWorkspaceId !== ws.id"
          type="button"
          class="workspace-bar__icon-btn"
          :aria-label="`Rename ${ws.name}`"
          title="Rename workspace"
          @click="startRename(ws)"
        >
          ✎
        </button>
        <button
          v-if="workspaces.length > 1 && editingWorkspaceId !== ws.id"
          type="button"
          class="workspace-bar__icon-btn"
          :aria-label="`Delete ${ws.name}`"
          title="Delete workspace"
          @click="emit('deleteWorkspace', ws.id)"
        >
          ×
        </button>
      </div>

      <button
        type="button"
        class="workspace-bar__btn"
        aria-label="Create workspace"
        @click="emit('createWorkspace')"
      >
        + Workspace
      </button>
    </div>

    <div class="workspace-bar__divider" aria-hidden="true" />

    <div class="workspace-bar__group" aria-label="Add widgets">
      <button
        v-for="def in widgetDefinitions"
        :key="def.type"
        type="button"
        class="workspace-bar__btn workspace-bar__btn--primary"
        @click="emit('addWidget', def.type)"
      >
        + {{ def.name }}
      </button>
    </div>

    <div class="workspace-bar__divider" aria-hidden="true" />

    <button
      ref="settingsTriggerRef"
      type="button"
      class="workspace-bar__btn"
      aria-haspopup="dialog"
      :aria-expanded="Boolean(settingsOpen)"
      data-testid="settings-trigger"
      @click="emit('openSettings')"
    >
      Settings
    </button>
  </nav>
</template>

<style>
@layer blocks {
  .workspace-bar {
    position: fixed;
    inset-block-end: var(--space-4);
    inset-inline-start: 50%;
    transform: translateX(-50%);
    z-index: var(--z-floating);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    max-inline-size: calc(100vw - var(--space-6));
    padding: var(--space-2);
    background-color: var(--surface-elevated);
    color: var(--text-primary);
    border: var(--border-width-thin) solid var(--border-subtle);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-lg);
    overflow-x: auto;
  }

  .workspace-bar__group {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
  }

  .workspace-bar__divider {
    inline-size: var(--border-width-thin);
    block-size: 1.25rem;
    background-color: var(--border-subtle);
    flex-shrink: 0;
  }

  .workspace-bar__tab-wrap {
    display: inline-flex;
    align-items: center;
    border-radius: var(--radius-md);
    border: var(--border-width-thin) solid transparent;
    padding-inline-end: var(--space-1);
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .workspace-bar__tab-wrap[data-active='true'] {
    background-color: var(--accent-subtle);
    border-color: var(--accent-primary);
  }

  .workspace-bar__tab {
    padding: var(--space-1) var(--space-2);
    border: none;
    background: transparent;
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    white-space: nowrap;
  }

  .workspace-bar__rename-input {
    inline-size: 7rem;
    padding: 2px var(--space-2);
    margin: 2px;
    border: var(--border-width-thin) solid var(--accent-primary);
    border-radius: var(--radius-sm);
    background-color: var(--surface-base);
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
  }

  .workspace-bar__icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
  }

  .workspace-bar__icon-btn:hover {
    background-color: var(--border-subtle);
    color: var(--text-primary);
  }

  .workspace-bar__btn {
    padding: var(--space-1) var(--space-3);
    border: var(--border-width-thin) solid var(--border-subtle);
    border-radius: var(--radius-md);
    background-color: var(--surface-base);
    color: var(--text-primary);
    font-family: var(--font-sans);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .workspace-bar__btn:hover {
    background-color: var(--surface-subtle);
    border-color: var(--border-strong);
  }

  .workspace-bar__btn--primary {
    background-color: var(--accent-primary);
    border-color: var(--accent-primary);
    color: var(--text-on-accent);
  }

  .workspace-bar__btn--primary:hover {
    background-color: var(--accent-primary-hover);
    border-color: var(--accent-primary-hover);
  }
}
</style>
