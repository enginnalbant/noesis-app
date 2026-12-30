import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

describe('Settings Entry Point & Panel Shell Contracts (Step 06)', () => {
  const settingsPanelSfc = readFileSync(
    new URL('../components/SettingsPanel.vue', import.meta.url),
    'utf8',
  )
  const workspaceBarSfc = readFileSync(
    new URL('../components/WorkspaceBar.vue', import.meta.url),
    'utf8',
  )
  const canvasSfc = readFileSync(new URL('../DesktopCanvas.vue', import.meta.url), 'utf8')

  it('implements accessible modal dialog semantics, focus management, Escape close, and Stage 02 tokens', () => {
    assert.match(settingsPanelSfc, /role="dialog"/)
    assert.match(settingsPanelSfc, /aria-modal="true"/)
    assert.match(settingsPanelSfc, /aria-labelledby="settings-panel-title"/)
    assert.match(settingsPanelSfc, /id="settings-panel-title"[^>]*>Settings</)
    assert.match(settingsPanelSfc, /aria-label="Close settings"/)
    assert.match(settingsPanelSfc, /data-testid="settings-panel"/)
    assert.match(settingsPanelSfc, /data-testid="settings-content"/)
    assert.match(settingsPanelSfc, /<slot\s*\/>/)
    assert.match(settingsPanelSfc, /event\.key === 'Escape'/)
    assert.match(settingsPanelSfc, /event\.key !== 'Tab'/)
    assert.match(settingsPanelSfc, /@click="onBackdropClick"/)
    assert.match(settingsPanelSfc, /removeEventListener\('keydown'/)
    assert.match(settingsPanelSfc, /@layer blocks/)
    assert.match(settingsPanelSfc, /var\(--z-overlay\)/)
    assert.doesNotMatch(settingsPanelSfc, /localStorage|indexedDB|backdrop-filter/)
  })

  it('exposes a discoverable, keyboard-accessible Settings trigger in WorkspaceBar', () => {
    assert.match(workspaceBarSfc, /data-testid="settings-trigger"/)
    assert.match(workspaceBarSfc, /aria-haspopup="dialog"/)
    assert.match(workspaceBarSfc, /:aria-expanded="Boolean\(settingsOpen\)"/)
    assert.match(workspaceBarSfc, /focusSettingsTrigger/)
    assert.match(workspaceBarSfc, /defineExpose\(\{\s*focusSettingsTrigger\s*\}\)/)
  })

  it('keeps Settings state transient in DesktopCanvas without remounting widgets or persisting open state', () => {
    assert.match(canvasSfc, /const settingsOpen = ref\(false\)/)
    assert.match(canvasSfc, /<SettingsPanel v-if="settingsOpen" @close="closeSettings">/)
    assert.match(canvasSfc, /workspaceBarRef\.value\?\.focusSettingsTrigger\(\)/)
    assert.doesNotMatch(canvasSfc, /localStorage|indexedDB/)
  })
})
