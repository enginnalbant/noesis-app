/*
 * NOESIS Desktop — Appearance Mode Controller (Stage 04, Step 03)
 * Connects AppearanceMode ('system' | 'light' | 'dark' | 'oled') to the Stage 02
 * root `data-theme` mechanism without duplicating CSS theme logic.
 */

import type { AppearanceController, AppearanceMode, ResolvedAppearance } from './types.ts'
import { createDefaultPreferences, isAppearanceMode } from './preferencesModel.ts'

export const DARK_COLOR_SCHEME_QUERY = '(prefers-color-scheme: dark)'
export const DATA_THEME_ATTRIBUTE = 'data-theme'

export interface MediaQueryChangeEventLike {
  readonly matches: boolean
}

export type MediaQueryListener = (event: MediaQueryChangeEventLike) => void

export interface MediaQueryListLike {
  readonly matches: boolean
  addEventListener?(type: 'change', listener: MediaQueryListener): void
  removeEventListener?(type: 'change', listener: MediaQueryListener): void
  addListener?(listener: MediaQueryListener): void
  removeListener?(listener: MediaQueryListener): void
}

export interface ThemeTargetLike {
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
}

export interface AppearanceControllerOptions {
  readonly target?: ThemeTargetLike | null
  readonly matchMedia?: ((query: string) => MediaQueryListLike) | null
  readonly initialMode?: AppearanceMode
}

export function resolveAppearanceMode(
  mode: AppearanceMode,
  systemPrefersDark: boolean,
): ResolvedAppearance {
  const safeMode: AppearanceMode = isAppearanceMode(mode) ? mode : 'system'
  switch (safeMode) {
    case 'light':
      return 'light'
    case 'dark':
      return 'dark'
    case 'oled':
      return 'oled'
    case 'system':
      return systemPrefersDark ? 'dark' : 'light'
  }
}

function getDefaultThemeTarget(): ThemeTargetLike | null {
  return typeof document !== 'undefined' ? document.documentElement : null
}

function getDefaultMatchMedia(): ((query: string) => MediaQueryListLike) | null {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return (query: string) => window.matchMedia(query)
  }
  return null
}

export function createAppearanceController(
  options: AppearanceControllerOptions = {},
): AppearanceController {
  const target = options.target !== undefined ? options.target : getDefaultThemeTarget()
  const matchMediaFn =
    options.matchMedia !== undefined ? options.matchMedia : getDefaultMatchMedia()

  const subscribers = new Set<(resolved: ResolvedAppearance) => void>()
  let mediaQueryList: MediaQueryListLike | null = null
  let isListening = false
  let disposed = false
  let currentMode: AppearanceMode = 'system'
  let resolvedAppearance: ResolvedAppearance = 'light'

  function readSystemPrefersDark(): boolean {
    if (!mediaQueryList && matchMediaFn) {
      mediaQueryList = matchMediaFn(DARK_COLOR_SCHEME_QUERY)
    }
    return Boolean(mediaQueryList?.matches)
  }

  function notifySubscribers(next: ResolvedAppearance): void {
    for (const listener of Array.from(subscribers)) {
      listener(next)
    }
  }

  const handleMediaChange: MediaQueryListener = (event) => {
    if (disposed || currentMode !== 'system') return
    const nextResolved: ResolvedAppearance = event.matches ? 'dark' : 'light'
    if (nextResolved !== resolvedAppearance) {
      resolvedAppearance = nextResolved
      notifySubscribers(nextResolved)
    }
  }

  function attachMediaListener(): void {
    if (disposed || isListening || !matchMediaFn) return
    if (!mediaQueryList) {
      mediaQueryList = matchMediaFn(DARK_COLOR_SCHEME_QUERY)
    }
    if (typeof mediaQueryList.addEventListener === 'function') {
      mediaQueryList.addEventListener('change', handleMediaChange)
      isListening = true
    } else if (typeof mediaQueryList.addListener === 'function') {
      mediaQueryList.addListener(handleMediaChange)
      isListening = true
    }
  }

  function detachMediaListener(): void {
    if (!isListening || !mediaQueryList) return
    if (typeof mediaQueryList.removeEventListener === 'function') {
      mediaQueryList.removeEventListener('change', handleMediaChange)
    } else if (typeof mediaQueryList.removeListener === 'function') {
      mediaQueryList.removeListener(handleMediaChange)
    }
    isListening = false
  }

  function applyDomAttribute(mode: AppearanceMode): void {
    if (!target) return
    if (mode === 'system') {
      target.removeAttribute(DATA_THEME_ATTRIBUTE)
    } else {
      target.setAttribute(DATA_THEME_ATTRIBUTE, mode)
    }
  }

  function apply(mode: AppearanceMode): ResolvedAppearance {
    if (disposed) {
      return resolvedAppearance
    }

    const safeMode: AppearanceMode = isAppearanceMode(mode) ? mode : 'system'
    currentMode = safeMode

    if (safeMode === 'system') {
      attachMediaListener()
    } else {
      detachMediaListener()
    }

    applyDomAttribute(safeMode)

    const nextResolved = resolveAppearanceMode(
      safeMode,
      safeMode === 'system' ? readSystemPrefersDark() : false,
    )
    const changed = nextResolved !== resolvedAppearance
    resolvedAppearance = nextResolved

    if (changed) {
      notifySubscribers(nextResolved)
    }

    return resolvedAppearance
  }

  function getResolved(): ResolvedAppearance {
    return resolvedAppearance
  }

  function subscribe(listener: (resolved: ResolvedAppearance) => void): () => void {
    if (disposed || typeof listener !== 'function') {
      return () => {}
    }
    subscribers.add(listener)
    return () => {
      subscribers.delete(listener)
    }
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    detachMediaListener()
    subscribers.clear()
    mediaQueryList = null
  }

  // Apply initial mode synchronously on creation to avoid startup theme flash.
  apply(options.initialMode ?? createDefaultPreferences().appearance.mode)

  return {
    apply,
    getResolved,
    subscribe,
    dispose,
  }
}

let sharedController: AppearanceController | null = null

/**
 * Initializes (or updates) the shared application appearance controller before
 * Vue mounts so the root `data-theme` attribute is set prior to first paint.
 */
export function initializeAppearance(
  mode: AppearanceMode = createDefaultPreferences().appearance.mode,
  options?: Omit<AppearanceControllerOptions, 'initialMode'>,
): AppearanceController {
  if (!sharedController) {
    sharedController = createAppearanceController({ ...options, initialMode: mode })
  } else {
    sharedController.apply(mode)
  }
  return sharedController
}

export function getAppearanceController(): AppearanceController | null {
  return sharedController
}

export function disposeSharedAppearanceController(): void {
  if (sharedController) {
    sharedController.dispose()
    sharedController = null
  }
}
