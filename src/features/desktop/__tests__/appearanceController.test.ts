import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { AppearanceMode, ResolvedAppearance } from '../preferences/types.ts'
import {
  createAppearanceController,
  DARK_COLOR_SCHEME_QUERY,
  DATA_THEME_ATTRIBUTE,
  disposeSharedAppearanceController,
  getAppearanceController,
  initializeAppearance,
  resolveAppearanceMode,
  type MediaQueryListLike,
  type MediaQueryListener,
  type ThemeTargetLike,
} from '../preferences/appearanceController.ts'

function createMockTarget(): ThemeTargetLike & {
  attributes: Map<string, string>
  setCalls: Array<[string, string]>
  removeCalls: string[]
} {
  const attributes = new Map<string, string>()
  const setCalls: Array<[string, string]> = []
  const removeCalls: string[] = []
  return {
    attributes,
    setCalls,
    removeCalls,
    setAttribute(name, value) {
      attributes.set(name, value)
      setCalls.push([name, value])
    },
    removeAttribute(name) {
      attributes.delete(name)
      removeCalls.push(name)
    },
  }
}

function createMockMediaQuery(initialMatches: boolean): {
  mql: MediaQueryListLike
  matchMedia: (query: string) => MediaQueryListLike
  listeners: Set<MediaQueryListener>
  addCount: () => number
  removeCount: () => number
  setMatches: (next: boolean) => void
  queries: string[]
} {
  let matches = initialMatches
  let added = 0
  let removed = 0
  const listeners = new Set<MediaQueryListener>()
  const queries: string[] = []

  const mql: MediaQueryListLike = {
    get matches() {
      return matches
    },
    addEventListener(_type, listener) {
      added += 1
      listeners.add(listener)
    },
    removeEventListener(_type, listener) {
      removed += 1
      listeners.delete(listener)
    },
  }

  return {
    mql,
    listeners,
    queries,
    addCount: () => added,
    removeCount: () => removed,
    matchMedia(query: string) {
      queries.push(query)
      return mql
    },
    setMatches(next: boolean) {
      matches = next
      for (const listener of Array.from(listeners)) {
        listener({ matches: next })
      }
    },
  }
}

describe('Appearance Mode Resolution', () => {
  it('resolves all four appearance modes and normalizes invalid runtime inputs', () => {
    assert.equal(resolveAppearanceMode('light', true), 'light')
    assert.equal(resolveAppearanceMode('dark', false), 'dark')
    assert.equal(resolveAppearanceMode('oled', false), 'oled')
    assert.equal(resolveAppearanceMode('system', false), 'light')
    assert.equal(resolveAppearanceMode('system', true), 'dark')

    // Invalid runtime values fall back safely to system mode
    assert.equal(resolveAppearanceMode('invalid' as AppearanceMode, false), 'light')
    assert.equal(resolveAppearanceMode('invalid' as AppearanceMode, true), 'dark')
    assert.equal(resolveAppearanceMode(null as unknown as AppearanceMode, true), 'dark')
  })
})

describe('Appearance Mode Controller', () => {
  it('applies explicit light, dark, and oled modes via root data-theme without media listeners', () => {
    const target = createMockTarget()
    const media = createMockMediaQuery(true)

    const controller = createAppearanceController({
      target,
      matchMedia: media.matchMedia,
      initialMode: 'light',
    })

    assert.equal(controller.getResolved(), 'light')
    assert.equal(target.attributes.get(DATA_THEME_ATTRIBUTE), 'light')
    assert.equal(media.listeners.size, 0)

    assert.equal(controller.apply('dark'), 'dark')
    assert.equal(target.attributes.get(DATA_THEME_ATTRIBUTE), 'dark')
    assert.equal(media.listeners.size, 0)

    assert.equal(controller.apply('oled'), 'oled')
    assert.equal(target.attributes.get(DATA_THEME_ATTRIBUTE), 'oled')
    assert.equal(media.listeners.size, 0)

    controller.dispose()
  })

  it('resolves system mode for light and dark OS preferences and removes data-theme', () => {
    const lightTarget = createMockTarget()
    lightTarget.setAttribute(DATA_THEME_ATTRIBUTE, 'dark')
    const lightMedia = createMockMediaQuery(false)

    const lightCtrl = createAppearanceController({
      target: lightTarget,
      matchMedia: lightMedia.matchMedia,
      initialMode: 'system',
    })
    assert.equal(lightCtrl.getResolved(), 'light')
    assert.equal(lightTarget.attributes.has(DATA_THEME_ATTRIBUTE), false)
    assert.deepEqual(lightMedia.queries, [DARK_COLOR_SCHEME_QUERY])
    lightCtrl.dispose()

    const darkTarget = createMockTarget()
    const darkMedia = createMockMediaQuery(true)
    const darkCtrl = createAppearanceController({
      target: darkTarget,
      matchMedia: darkMedia.matchMedia,
      initialMode: 'system',
    })
    assert.equal(darkCtrl.getResolved(), 'dark')
    assert.equal(darkTarget.attributes.has(DATA_THEME_ATTRIBUTE), false)
    darkCtrl.dispose()
  })

  it('tracks OS color-scheme changes in system mode and ignores them in explicit modes', () => {
    const target = createMockTarget()
    const media = createMockMediaQuery(false)
    const events: ResolvedAppearance[] = []

    const controller = createAppearanceController({
      target,
      matchMedia: media.matchMedia,
      initialMode: 'system',
    })
    const unsubscribe = controller.subscribe((resolved) => events.push(resolved))

    // OS switches light -> dark -> light while in system mode
    media.setMatches(true)
    assert.equal(controller.getResolved(), 'dark')
    assert.equal(target.attributes.has(DATA_THEME_ATTRIBUTE), false)

    media.setMatches(false)
    assert.equal(controller.getResolved(), 'light')
    assert.deepEqual(events, ['dark', 'light'])

    // Switch to explicit OLED mode: listener must detach and OS changes must not override
    controller.apply('oled')
    assert.equal(controller.getResolved(), 'oled')
    assert.equal(target.attributes.get(DATA_THEME_ATTRIBUTE), 'oled')
    assert.equal(media.listeners.size, 0)

    media.setMatches(true)
    media.setMatches(false)
    assert.equal(controller.getResolved(), 'oled')
    assert.equal(target.attributes.get(DATA_THEME_ATTRIBUTE), 'oled')
    assert.deepEqual(events, ['dark', 'light', 'oled'])

    unsubscribe()
    controller.dispose()
  })

  it('resumes monitoring and reads fresh OS preference when switching back to system mode', () => {
    const target = createMockTarget()
    const media = createMockMediaQuery(false)
    const events: ResolvedAppearance[] = []

    const controller = createAppearanceController({
      target,
      matchMedia: media.matchMedia,
      initialMode: 'light',
    })
    controller.subscribe((resolved) => events.push(resolved))

    // OS changes to dark while controller is in explicit light mode
    media.setMatches(true)
    assert.equal(controller.getResolved(), 'light')
    assert.equal(media.listeners.size, 0)

    // Switch back to system: should immediately resolve to dark and resume listening
    assert.equal(controller.apply('system'), 'dark')
    assert.equal(target.attributes.has(DATA_THEME_ATTRIBUTE), false)
    assert.equal(media.listeners.size, 1)
    assert.deepEqual(events, ['dark'])

    // Subsequent OS change back to light is observed
    media.setMatches(false)
    assert.equal(controller.getResolved(), 'light')
    assert.deepEqual(events, ['dark', 'light'])

    controller.dispose()
  })

  it('prevents duplicate listeners and cleans up cleanly on dispose', () => {
    const target = createMockTarget()
    const media = createMockMediaQuery(false)
    const events: ResolvedAppearance[] = []

    const controller = createAppearanceController({
      target,
      matchMedia: media.matchMedia,
      initialMode: 'system',
    })
    controller.subscribe((resolved) => events.push(resolved))

    // Repeatedly applying system mode must not register duplicate listeners
    controller.apply('system')
    controller.apply('system')
    assert.equal(media.addCount(), 1)
    assert.equal(media.listeners.size, 1)

    // Dispose cleans up media listener and subscribers; repeated dispose is safe
    controller.dispose()
    controller.dispose()
    assert.equal(media.removeCount(), 1)
    assert.equal(media.listeners.size, 0)

    // Post-dispose calls are no-ops and do not re-attach listeners
    controller.apply('dark')
    controller.apply('system')
    media.setMatches(true)
    assert.equal(media.listeners.size, 0)
    assert.deepEqual(events, [])
  })

  it('supports legacy MediaQueryList addListener/removeListener and null browser APIs safely', () => {
    const listeners = new Set<MediaQueryListener>()
    const legacyMql: MediaQueryListLike = {
      matches: true,
      addListener(fn) {
        listeners.add(fn)
      },
      removeListener(fn) {
        listeners.delete(fn)
      },
    }
    const target = createMockTarget()
    const legacyCtrl = createAppearanceController({
      target,
      matchMedia: () => legacyMql,
      initialMode: 'system',
    })
    assert.equal(legacyCtrl.getResolved(), 'dark')
    assert.equal(listeners.size, 1)
    legacyCtrl.dispose()
    assert.equal(listeners.size, 0)

    // Headless / no-DOM / no-matchMedia environment
    const headless = createAppearanceController({
      target: null,
      matchMedia: null,
      initialMode: 'system',
    })
    assert.equal(headless.getResolved(), 'light')
    assert.equal(headless.apply('oled'), 'oled')
    headless.dispose()
  })

  it('handles invalid runtime inputs defensively without throwing', () => {
    const target = createMockTarget()
    const media = createMockMediaQuery(true)

    const controller = createAppearanceController({
      target,
      matchMedia: media.matchMedia,
      initialMode: 'not-a-mode' as AppearanceMode,
    })
    assert.equal(controller.getResolved(), 'dark')
    assert.equal(target.attributes.has(DATA_THEME_ATTRIBUTE), false)
    assert.equal(media.listeners.size, 1)

    controller.apply('light')
    assert.equal(controller.getResolved(), 'light')

    // Invalid mode passed to apply() falls back to system cleanly
    assert.equal(controller.apply(undefined as unknown as AppearanceMode), 'dark')
    assert.equal(target.attributes.has(DATA_THEME_ATTRIBUTE), false)

    controller.dispose()
  })

  it('supports repeated shared bootstrap initialization and clean disposal without leaking listeners', () => {
    disposeSharedAppearanceController()
    assert.equal(getAppearanceController(), null)

    const target = createMockTarget()
    const media = createMockMediaQuery(false)

    const first = initializeAppearance('system', { target, matchMedia: media.matchMedia })
    const second = initializeAppearance('dark', { target, matchMedia: media.matchMedia })

    assert.equal(first, second)
    assert.equal(getAppearanceController(), first)
    assert.equal(first.getResolved(), 'dark')
    assert.equal(target.attributes.get(DATA_THEME_ATTRIBUTE), 'dark')
    assert.equal(media.listeners.size, 0)

    disposeSharedAppearanceController()
    assert.equal(getAppearanceController(), null)
    assert.equal(media.listeners.size, 0)
  })
})
