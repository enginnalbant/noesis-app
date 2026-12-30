/*
 * NOESIS Desktop — Reactive Preferences Store (Stage 04, Steps 07–08)
 * Connects the accepted Step 02 preference domain, Step 03 appearance controller,
 * Step 05 local wallpaper asset lifecycle/URL manager, and Step 08 durable
 * localStorage persistence, boot restoration, recovery, and async race protection.
 */

import { computed, ref, type ComputedRef, type Ref } from 'vue'
import type {
  AppearanceController,
  AppearanceMode,
  DesktopPreferences,
  GradientWallpaperPresetId,
  PreferenceParseStatus,
  ResolvedAppearance,
  SolidWallpaperPresetId,
  WallpaperAssetErrorCode,
  WallpaperAssetId,
  WallpaperAssetMetadata,
} from './types.ts'
import {
  serializePreferences,
  setAppearanceModeInPreferences,
  setDefaultWallpaperInPreferences,
  setGradientWallpaperInPreferences,
  setImageWallpaperInPreferences,
  setSolidWallpaperInPreferences,
} from './preferencesModel.ts'
import { getAppearanceController, initializeAppearance } from './appearanceController.ts'
import {
  createPreferencesStorageService,
  type PreferencesStorageLike,
  type PreferencesStorageService,
} from './preferencesStorage.ts'
import {
  createIndexedDbWallpaperRepository,
  type IndexedDbWallpaperRepository,
} from '../wallpaper/wallpaperRepository.ts'
import {
  createWallpaperAssetLifecycle,
  type WallpaperAssetLifecycle,
} from '../wallpaper/wallpaperAssetLifecycle.ts'
import {
  createWallpaperUrlManager,
  type WallpaperUrlManager,
} from '../wallpaper/wallpaperUrlManager.ts'

export type WallpaperOperationStatus = 'idle' | 'applying' | 'removing' | 'error'

export interface PreferencesStoreDependencies {
  readonly appearanceController?: AppearanceController
  readonly assetLifecycle?: WallpaperAssetLifecycle
  readonly urlManager?: WallpaperUrlManager
  readonly repository?: IndexedDbWallpaperRepository
  readonly storageService?: PreferencesStorageService
  readonly storage?: PreferencesStorageLike | null
  /**
   * Optional hook for deterministic testing of post-write commit rollback.
   */
  readonly onBeforePublishCommit?: (next: DesktopPreferences) => void
}

export interface PreferencesStore {
  readonly preferences: Readonly<Ref<DesktopPreferences>>
  readonly resolvedAppearance: Readonly<Ref<ResolvedAppearance>>
  readonly activeImageUrl: Readonly<Ref<string | null>>
  readonly activeImageMetadata: Readonly<Ref<WallpaperAssetMetadata | null>>
  readonly wallpaperOperationStatus: Readonly<Ref<WallpaperOperationStatus>>
  readonly wallpaperBusy: ComputedRef<boolean>
  readonly wallpaperError: Readonly<Ref<string | null>>
  readonly wallpaperNotice: Readonly<Ref<string | null>>
  readonly recoveryNotice: Readonly<Ref<string | null>>
  readonly bootParseStatus: Readonly<Ref<PreferenceParseStatus | 'read-error'>>
  readonly restorationPromise: Promise<void>
  setAppearanceMode(mode: AppearanceMode): boolean
  setDefaultWallpaper(): Promise<boolean>
  setSolidWallpaper(presetId: SolidWallpaperPresetId): Promise<boolean>
  setGradientWallpaper(presetId: GradientWallpaperPresetId): Promise<boolean>
  applyLocalImageWallpaper(blob: Blob): Promise<boolean>
  removeImageWallpaper(): Promise<boolean>
  clearWallpaperFeedback(): void
  dispose(): void
}

/**
 * Translates typed wallpaper domain/storage error codes into concise,
 * user-facing messages without exposing raw browser exceptions or file paths.
 */
export function formatWallpaperErrorMessage(code: WallpaperAssetErrorCode): string {
  switch (code) {
    case 'unsupported-format':
      return 'Unsupported image format. Choose a JPEG, PNG, or WebP file.'
    case 'empty-file':
      return 'The selected file is empty. Choose a valid JPEG, PNG, or WebP image.'
    case 'file-too-large':
      return 'This image exceeds the 15 MB size limit.'
    case 'dimensions-too-large':
      return 'This image exceeds the maximum supported resolution.'
    case 'decode-failed':
      return 'This image could not be opened. Choose a valid JPEG, PNG, or WebP file.'
    case 'storage-unavailable':
      return 'Local browser storage is unavailable, so the image could not be saved.'
    case 'quota-exceeded':
      return 'Browser storage is full or restricted. Free up space and try again.'
    case 'read-failed':
      return 'The image could not be safely verified in local storage. The previous wallpaper remains active.'
    case 'write-failed':
      return 'Could not save the wallpaper. The previous wallpaper remains active.'
    case 'delete-failed':
      return 'Could not remove the previous local image data.'
    case 'not-found':
      return 'The saved wallpaper image could not be found in local storage.'
    case 'superseded':
      return 'Wallpaper selection was replaced by a newer request.'
  }
}

export function createPreferencesStore(deps: PreferencesStoreDependencies = {}): PreferencesStore {
  const storageService =
    deps.storageService ??
    createPreferencesStorageService(
      deps.storage !== undefined ? { storage: deps.storage } : undefined,
    )

  // Step 1–3 of boot sequence: synchronously load and classify saved preferences.
  const bootLoad = storageService.loadDetailed()
  const initialPreferences = bootLoad.parseResult.preferences

  // Step 4 of boot sequence: initialize/apply appearance synchronously before mount.
  const appearanceController =
    deps.appearanceController ??
    getAppearanceController() ??
    initializeAppearance(initialPreferences.appearance.mode)

  const initialResolved = appearanceController.apply(initialPreferences.appearance.mode)

  const ownedRepository =
    !deps.assetLifecycle && !deps.repository ? createIndexedDbWallpaperRepository() : null
  const repository = deps.repository ?? ownedRepository

  const assetLifecycle =
    deps.assetLifecycle ??
    createWallpaperAssetLifecycle({
      repository: repository!,
      listAssetIds: () => repository!.listIds(),
    })

  const ownedUrlManager = !deps.urlManager ? createWallpaperUrlManager() : null
  const urlManager = deps.urlManager ?? ownedUrlManager!

  const preferences = ref<DesktopPreferences>(initialPreferences)
  const resolvedAppearance = ref<ResolvedAppearance>(initialResolved)
  const activeImageUrl = ref<string | null>(null)
  const activeImageMetadata = ref<WallpaperAssetMetadata | null>(null)
  const wallpaperOperationStatus = ref<WallpaperOperationStatus>('idle')
  const wallpaperError = ref<string | null>(null)
  const wallpaperNotice = ref<string | null>(null)
  const recoveryNotice = ref<string | null>(null)
  const bootParseStatus = ref<PreferenceParseStatus | 'read-error'>(
    bootLoad.readFailed ? 'read-error' : bootLoad.parseResult.status,
  )

  const inFlightOperations = ref(0)
  const wallpaperBusy = computed(
    () =>
      inFlightOperations.value > 0 ||
      wallpaperOperationStatus.value === 'applying' ||
      wallpaperOperationStatus.value === 'removing',
  )

  let disposed = false
  let currentOperationId = 0
  let inFlightBlob: Blob | null = null
  let lastCommittedRaw: string | null =
    !bootLoad.readFailed && bootLoad.parseResult.status === 'valid' ? bootLoad.raw : null

  if (bootLoad.readFailed) {
    recoveryNotice.value = bootLoad.storageAvailable
      ? 'Saved preferences could not be read. Using default settings.'
      : 'Browser preference storage is unavailable. Using default settings for this session.'
  } else if (bootLoad.parseResult.status === 'unsupported-version') {
    recoveryNotice.value =
      'Saved preferences belong to a newer version and were preserved. Using default settings.'
  } else if (bootLoad.parseResult.status === 'invalid') {
    recoveryNotice.value = 'Saved preferences were invalid. Restored default settings.'
  } else if (bootLoad.parseResult.status === 'normalized') {
    recoveryNotice.value = 'Some saved preference fields were invalid and restored to defaults.'
  }

  const unsubscribeAppearance = appearanceController.subscribe((nextResolved) => {
    if (!disposed) {
      resolvedAppearance.value = nextResolved
    }
  })

  function getActiveImageAssetId(): WallpaperAssetId | null {
    return preferences.value.wallpaper.mode === 'image' ? preferences.value.wallpaper.assetId : null
  }

  function isReferenceStateSafeForOrphanCleanup(): boolean {
    if (bootLoad.readFailed) return false
    if (bootLoad.parseResult.preserveRaw || storageService.isPreservingUnsupportedRaw()) {
      return false
    }
    return bootLoad.parseResult.status === 'valid' || bootLoad.parseResult.status === 'empty'
  }

  /**
   * Persists next preferences atomically before publishing them as authoritative.
   * When browser storage is completely unavailable, permits in-memory session updates
   * so the desktop remains usable while noting changes cannot be saved.
   * When storage IS available and write fails (or unsupported future schema is preserved),
   * aborts and preserves the last known-good saved state.
   */
  function persistPreferenceAtomically(
    next: DesktopPreferences,
    options?: { allowOverwriteUnsupported?: boolean },
  ):
    | { ok: true; serialized: string | null }
    | { ok: false; message: string; rollbackFailed?: boolean } {
    if (!storageService.isAvailable()) {
      return { ok: true, serialized: null }
    }

    const previousRaw = lastCommittedRaw
    const saveResult = storageService.saveDetailed(next, options)
    if (!saveResult.ok) {
      return { ok: false, message: saveResult.message }
    }

    if (deps.onBeforePublishCommit) {
      try {
        deps.onBeforePublishCommit(next)
      } catch {
        const restored = storageService.restoreRaw(previousRaw)
        if (!restored) {
          return {
            ok: false,
            message:
              'Could not complete preference update or restore the previous saved state. Reload to recover.',
            rollbackFailed: true,
          }
        }
        return {
          ok: false,
          message: 'Could not complete preference update. The previous setting remains active.',
        }
      }
    }

    lastCommittedRaw = saveResult.serialized
    return { ok: true, serialized: saveResult.serialized }
  }

  function clearWallpaperFeedback(): void {
    wallpaperError.value = null
    wallpaperNotice.value = null
    if (wallpaperOperationStatus.value === 'error') {
      wallpaperOperationStatus.value = 'idle'
    }
  }

  function setAppearanceMode(mode: AppearanceMode): boolean {
    if (disposed) return false
    const next = setAppearanceModeInPreferences(preferences.value, mode)
    const persisted = persistPreferenceAtomically(next)
    if (!persisted.ok) {
      wallpaperError.value = persisted.message
      return false
    }

    preferences.value = next
    resolvedAppearance.value = appearanceController.apply(next.appearance.mode)
    return true
  }

  async function transitionAwayFromImage(
    buildNextPreference: (current: DesktopPreferences) => DesktopPreferences,
    statusDuringRemoval: 'applying' | 'removing',
  ): Promise<boolean> {
    if (disposed) return false
    const opId = ++currentOperationId
    const activeAssetId = getActiveImageAssetId()
    wallpaperError.value = null
    wallpaperNotice.value = null

    if (!activeAssetId) {
      const next = buildNextPreference(preferences.value)
      const persisted = persistPreferenceAtomically(next)
      if (!persisted.ok) {
        wallpaperOperationStatus.value = 'error'
        wallpaperError.value = persisted.message
        return false
      }
      preferences.value = next
      wallpaperOperationStatus.value = 'idle'
      return true
    }

    inFlightOperations.value += 1
    wallpaperOperationStatus.value = statusDuringRemoval

    let commitErrorMessage: string | null = null

    try {
      const result = await assetLifecycle.removeActiveAsset(activeAssetId, {
        getActiveAssetId: getActiveImageAssetId,
        clearPreference: () => {
          if (disposed || opId !== currentOperationId) {
            return false
          }
          const next = buildNextPreference(preferences.value)
          const persisted = persistPreferenceAtomically(next)
          if (!persisted.ok) {
            commitErrorMessage = persisted.message
            return false
          }
          preferences.value = next
          activeImageUrl.value = null
          activeImageMetadata.value = null
          urlManager.retainOnly(null)
          return true
        },
      })

      if (disposed || opId !== currentOperationId) {
        return false
      }

      if (!result.ok) {
        if (result.preferenceCleared) {
          wallpaperOperationStatus.value = 'idle'
          wallpaperNotice.value =
            'Wallpaper updated, but old local image data could not be cleaned up.'
          return true
        }

        wallpaperOperationStatus.value = 'error'
        wallpaperError.value = commitErrorMessage ?? formatWallpaperErrorMessage(result.error.code)
        return false
      }

      wallpaperOperationStatus.value = 'idle'
      if (statusDuringRemoval === 'removing') {
        wallpaperNotice.value = 'Local wallpaper removed.'
      }
      return true
    } finally {
      inFlightOperations.value = Math.max(0, inFlightOperations.value - 1)
    }
  }

  async function setDefaultWallpaper(): Promise<boolean> {
    return transitionAwayFromImage(
      (current) => setDefaultWallpaperInPreferences(current),
      'applying',
    )
  }

  async function setSolidWallpaper(presetId: SolidWallpaperPresetId): Promise<boolean> {
    return transitionAwayFromImage(
      (current) => setSolidWallpaperInPreferences(current, presetId),
      'applying',
    )
  }

  async function setGradientWallpaper(presetId: GradientWallpaperPresetId): Promise<boolean> {
    return transitionAwayFromImage(
      (current) => setGradientWallpaperInPreferences(current, presetId),
      'applying',
    )
  }

  async function applyLocalImageWallpaper(blob: Blob): Promise<boolean> {
    if (disposed) return false

    // Prevent accidental duplicate submissions of the exact same in-flight file event.
    if (inFlightBlob !== null && inFlightBlob === blob) {
      return false
    }

    const opId = ++currentOperationId
    const previousAssetId = getActiveImageAssetId()
    inFlightBlob = blob
    inFlightOperations.value += 1
    wallpaperOperationStatus.value = 'applying'
    wallpaperError.value = null
    wallpaperNotice.value = null

    let committedAssetId: WallpaperAssetId | null = null
    let commitErrorMessage: string | null = null

    try {
      const result = await assetLifecycle.replaceAsset(blob, {
        previousAssetId,
        commitPreference: (nextAssetId) => {
          // Reject stale or disposed operations before touching storage or active URLs.
          if (disposed || opId !== currentOperationId) {
            return false
          }

          const urlResult = urlManager.acquire(nextAssetId, blob)
          if (!urlResult.ok) {
            commitErrorMessage = 'Could not create a local preview URL for this wallpaper.'
            return false
          }

          const nextPreferences = setImageWallpaperInPreferences(preferences.value, nextAssetId)
          if (
            nextPreferences.wallpaper.mode !== 'image' ||
            nextPreferences.wallpaper.assetId !== nextAssetId
          ) {
            urlManager.revoke(nextAssetId)
            return false
          }

          const persisted = persistPreferenceAtomically(nextPreferences)
          if (!persisted.ok) {
            urlManager.revoke(nextAssetId)
            commitErrorMessage = persisted.message
            return false
          }

          // Re-verify generation token after persistence before publishing state.
          if (disposed || opId !== currentOperationId) {
            urlManager.revoke(nextAssetId)
            return false
          }

          committedAssetId = nextAssetId
          preferences.value = nextPreferences
          activeImageUrl.value = urlResult.objectUrl
          urlManager.retainOnly(nextAssetId)
          return true
        },
      })

      if (disposed || opId !== currentOperationId) {
        return false
      }

      if (!result.ok) {
        wallpaperOperationStatus.value = 'error'
        wallpaperError.value = commitErrorMessage ?? formatWallpaperErrorMessage(result.error.code)
        return false
      }

      if (committedAssetId === result.assetId) {
        activeImageMetadata.value = result.metadata
      }

      wallpaperOperationStatus.value = 'idle'
      if (result.previousCleanupError) {
        wallpaperNotice.value =
          'New wallpaper is active, but old local image data could not be cleaned up.'
      } else {
        wallpaperNotice.value = 'Local wallpaper applied.'
      }
      return true
    } finally {
      if (inFlightBlob === blob) {
        inFlightBlob = null
      }
      inFlightOperations.value = Math.max(0, inFlightOperations.value - 1)
    }
  }

  async function removeImageWallpaper(): Promise<boolean> {
    return transitionAwayFromImage(
      (current) => setDefaultWallpaperInPreferences(current),
      'removing',
    )
  }

  async function runBootRestoration(): Promise<void> {
    const bootOpId = currentOperationId

    if (initialPreferences.wallpaper.mode === 'image') {
      const targetAssetId = initialPreferences.wallpaper.assetId
      const loaded = await assetLifecycle.loadAsset(targetAssetId)

      if (disposed || bootOpId !== currentOperationId) {
        return
      }

      if (!loaded.ok) {
        // Keep desktop usable on Default wallpaper with no broken <img>.
        activeImageUrl.value = null
        activeImageMetadata.value = null

        if (loaded.error.code === 'storage-unavailable') {
          recoveryNotice.value = 'Local wallpaper storage is unavailable. Using default background.'
          return
        }

        // Missing or corrupt asset: safely recover preference metadata if writable.
        recoveryNotice.value =
          loaded.error.code === 'not-found'
            ? 'Saved wallpaper image was missing. Restored default background.'
            : 'Saved wallpaper image could not be loaded. Restored default background.'

        const fallbackPreferences = setDefaultWallpaperInPreferences(preferences.value)
        if (!bootLoad.readFailed && !storageService.isPreservingUnsupportedRaw()) {
          const persisted = persistPreferenceAtomically(fallbackPreferences)
          if (persisted.ok) {
            preferences.value = fallbackPreferences
          } else {
            // Keep runtime safe on default without destructive cleanup.
            preferences.value = fallbackPreferences
          }
        } else {
          preferences.value = fallbackPreferences
        }
        return
      }

      const urlResult = urlManager.acquire(targetAssetId, loaded.record.blob)
      if (disposed || bootOpId !== currentOperationId) {
        urlManager.revoke(targetAssetId)
        return
      }

      if (!urlResult.ok) {
        recoveryNotice.value =
          'Saved wallpaper image could not be displayed. Using default background.'
        return
      }

      activeImageUrl.value = urlResult.objectUrl
      activeImageMetadata.value = loaded.record.metadata
      urlManager.retainOnly(targetAssetId)

      if (isReferenceStateSafeForOrphanCleanup()) {
        try {
          await assetLifecycle.cleanupOrphanedAssets(targetAssetId)
        } catch {
          // Orphan cleanup failure is non-fatal.
        }
      }
      return
    }

    // Non-image wallpaper on boot: run conservative orphan cleanup only when references are known.
    if (isReferenceStateSafeForOrphanCleanup()) {
      try {
        if (!disposed && bootOpId === currentOperationId) {
          await assetLifecycle.cleanupOrphanedAssets(null)
        }
      } catch {
        // Orphan cleanup failure is non-fatal.
      }
    }
  }

  // Ensure lastCommittedRaw reflects valid serialized baseline if empty -> first write rollback works.
  if (
    lastCommittedRaw === null &&
    !bootLoad.readFailed &&
    bootLoad.parseResult.status === 'valid'
  ) {
    lastCommittedRaw = serializePreferences(initialPreferences)
  }

  const restorationPromise = runBootRestoration()

  function dispose(): void {
    if (disposed) return
    disposed = true
    currentOperationId += 1
    unsubscribeAppearance()
    if (ownedUrlManager) {
      ownedUrlManager.dispose()
    }
    if (ownedRepository) {
      ownedRepository.close()
    }
  }

  return {
    preferences,
    resolvedAppearance,
    activeImageUrl,
    activeImageMetadata,
    wallpaperOperationStatus,
    wallpaperBusy,
    wallpaperError,
    wallpaperNotice,
    recoveryNotice,
    bootParseStatus,
    restorationPromise,
    setAppearanceMode,
    setDefaultWallpaper,
    setSolidWallpaper,
    setGradientWallpaper,
    applyLocalImageWallpaper,
    removeImageWallpaper,
    clearWallpaperFeedback,
    dispose,
  }
}

let sharedStore: PreferencesStore | null = null

/**
 * Bootstraps durable preferences and initializes the shared appearance controller
 * synchronously before Vue mounts to avoid an initial wrong-theme flash.
 */
export function bootstrapPreferences(deps?: PreferencesStoreDependencies): PreferencesStore {
  if (!sharedStore) {
    sharedStore = createPreferencesStore(deps)
  }
  return sharedStore
}

export function usePreferencesStore(): PreferencesStore {
  return bootstrapPreferences()
}

export function disposeSharedPreferencesStore(): void {
  if (sharedStore) {
    sharedStore.dispose()
    sharedStore = null
  }
}
