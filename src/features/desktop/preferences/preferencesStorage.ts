/*
 * NOESIS Desktop — Preferences Metadata Storage Adapter (Stage 04, Step 08)
 * Persists versioned preference metadata under `noesis.preferences.v1`.
 * Never stores image bytes, base64 payloads, data URLs, or blob: object URLs.
 * Preserves unsupported future schema documents without silent overwrite.
 */

import {
  PREFERENCES_STORAGE_KEY,
  type DesktopPreferences,
  type PreferenceParseResult,
  type PreferencesStorageAdapter,
} from './types.ts'
import {
  createDefaultPreferences,
  parsePersistedPreferences,
  serializePreferences,
} from './preferencesModel.ts'

export interface PreferencesStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

export interface PreferencesLoadOutcome {
  readonly parseResult: PreferenceParseResult
  readonly raw: string | null
  readonly readFailed: boolean
  readonly storageAvailable: boolean
}

export type PreferencesSaveErrorCode =
  'storage-unavailable' | 'write-failed' | 'preserved-unsupported'

export type PreferencesSaveOutcome =
  | {
      readonly ok: true
      readonly serialized: string
      readonly skippedDuplicate: boolean
    }
  | {
      readonly ok: false
      readonly code: PreferencesSaveErrorCode
      readonly message: string
    }

export interface PreferencesSaveOptions {
  readonly allowOverwriteUnsupported?: boolean
}

export interface PreferencesStorageService extends PreferencesStorageAdapter {
  isAvailable(): boolean
  loadDetailed(): PreferencesLoadOutcome
  saveDetailed(
    preferences: DesktopPreferences,
    options?: PreferencesSaveOptions,
  ): PreferencesSaveOutcome
  restoreRaw(raw: string | null): boolean
  isPreservingUnsupportedRaw(): boolean
}

export interface PreferencesStorageServiceOptions {
  readonly storage?: PreferencesStorageLike | null
}

function getDefaultLocalStorage(): PreferencesStorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

export function createPreferencesStorageService(
  options: PreferencesStorageServiceOptions = {},
): PreferencesStorageService {
  const storage = options.storage !== undefined ? options.storage : getDefaultLocalStorage()

  let lastSavedSerialized: string | null = null
  let preservingUnsupportedRaw = false

  function isAvailable(): boolean {
    return storage !== null
  }

  function loadDetailed(): PreferencesLoadOutcome {
    if (!storage) {
      return {
        parseResult: {
          status: 'empty',
          preferences: createDefaultPreferences(),
          issues: [],
          preserveRaw: false,
        },
        raw: null,
        readFailed: true,
        storageAvailable: false,
      }
    }

    let raw: string | null
    try {
      raw = storage.getItem(PREFERENCES_STORAGE_KEY)
    } catch {
      return {
        parseResult: {
          status: 'invalid',
          preferences: createDefaultPreferences(),
          issues: [],
          preserveRaw: false,
        },
        raw: null,
        readFailed: true,
        storageAvailable: true,
      }
    }

    const parseResult = parsePersistedPreferences(raw)
    preservingUnsupportedRaw = parseResult.preserveRaw

    if (parseResult.status === 'valid' && raw !== null) {
      lastSavedSerialized = raw
    } else {
      lastSavedSerialized = null
    }

    return {
      parseResult,
      raw,
      readFailed: false,
      storageAvailable: true,
    }
  }

  function load(): PreferenceParseResult {
    return loadDetailed().parseResult
  }

  function saveDetailed(
    preferences: DesktopPreferences,
    saveOptions: PreferencesSaveOptions = {},
  ): PreferencesSaveOutcome {
    if (preservingUnsupportedRaw && !saveOptions.allowOverwriteUnsupported) {
      return {
        ok: false,
        code: 'preserved-unsupported',
        message:
          'Saved preferences belong to a newer version and were preserved without overwriting.',
      }
    }

    if (!storage) {
      return {
        ok: false,
        code: 'storage-unavailable',
        message: 'Browser preference storage is unavailable. Changes could not be saved.',
      }
    }

    let serialized: string
    try {
      serialized = serializePreferences(preferences)
    } catch {
      return {
        ok: false,
        code: 'write-failed',
        message: 'Could not serialize preferences for saving.',
      }
    }

    if (lastSavedSerialized === serialized && !preservingUnsupportedRaw) {
      return { ok: true, serialized, skippedDuplicate: true }
    }

    try {
      storage.setItem(PREFERENCES_STORAGE_KEY, serialized)
      lastSavedSerialized = serialized
      preservingUnsupportedRaw = false
      return { ok: true, serialized, skippedDuplicate: false }
    } catch {
      return {
        ok: false,
        code: 'write-failed',
        message: 'Could not save preferences to local browser storage.',
      }
    }
  }

  function save(preferences: DesktopPreferences): boolean {
    return saveDetailed(preferences).ok
  }

  function restoreRaw(raw: string | null): boolean {
    if (!storage) return false
    try {
      if (raw === null) {
        if (typeof storage.removeItem === 'function') {
          storage.removeItem(PREFERENCES_STORAGE_KEY)
        } else {
          storage.setItem(PREFERENCES_STORAGE_KEY, '')
        }
        lastSavedSerialized = null
        return true
      }
      storage.setItem(PREFERENCES_STORAGE_KEY, raw)
      lastSavedSerialized = raw
      return true
    } catch {
      return false
    }
  }

  function isPreservingUnsupportedRaw(): boolean {
    return preservingUnsupportedRaw
  }

  return {
    isAvailable,
    loadDetailed,
    load,
    saveDetailed,
    save,
    restoreRaw,
    isPreservingUnsupportedRaw,
  }
}
