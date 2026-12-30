/*
 * NOESIS Desktop — Reactive Preferences Store (Stage 04, Step 07)
 * Connects the accepted Step 02 preference domain, Step 03 appearance controller,
 * and Step 05 local wallpaper asset lifecycle/URL manager for Settings controls.
 *
 * Step 07 boundary: keeps preference state in memory only. Durable localStorage
 * persistence, boot restoration, and startup recovery are deferred to Step 08.
 */

import { computed, ref, type ComputedRef, type Ref } from 'vue'
import type {
  AppearanceController,
  AppearanceMode,
  DesktopPreferences,
  GradientWallpaperPresetId,
  ResolvedAppearance,
  SolidWallpaperPresetId,
  WallpaperAssetErrorCode,
  WallpaperAssetMetadata,
} from './types.ts'
import {
  createDefaultPreferences,
  setAppearanceModeInPreferences,
  setDefaultWallpaperInPreferences,
  setGradientWallpaperInPreferences,
  setImageWallpaperInPreferences,
  setSolidWallpaperInPreferences,
} from './preferencesModel.ts'
import { getAppearanceController, initializeAppearance } from './appearanceController.ts'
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
  setAppearanceMode(mode: AppearanceMode): void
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
  const appearanceController =
    deps.appearanceController ?? getAppearanceController() ?? initializeAppearance()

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

  const preferences = ref<DesktopPreferences>(createDefaultPreferences())
  const resolvedAppearance = ref<ResolvedAppearance>(appearanceController.getResolved())
  const activeImageUrl = ref<string | null>(null)
  const activeImageMetadata = ref<WallpaperAssetMetadata | null>(null)
  const wallpaperOperationStatus = ref<WallpaperOperationStatus>('idle')
  const wallpaperError = ref<string | null>(null)
  const wallpaperNotice = ref<string | null>(null)

  const wallpaperBusy = computed(
    () =>
      wallpaperOperationStatus.value === 'applying' ||
      wallpaperOperationStatus.value === 'removing',
  )

  const unsubscribeAppearance = appearanceController.subscribe((nextResolved) => {
    resolvedAppearance.value = nextResolved
  })

  function getActiveImageAssetId(): string | null {
    return preferences.value.wallpaper.mode === 'image' ? preferences.value.wallpaper.assetId : null
  }

  function clearWallpaperFeedback(): void {
    wallpaperError.value = null
    wallpaperNotice.value = null
    if (wallpaperOperationStatus.value === 'error') {
      wallpaperOperationStatus.value = 'idle'
    }
  }

  function setAppearanceMode(mode: AppearanceMode): void {
    const next = setAppearanceModeInPreferences(preferences.value, mode)
    preferences.value = next
    resolvedAppearance.value = appearanceController.apply(next.appearance.mode)
  }

  async function transitionAwayFromImage(
    applyNextPreference: () => void,
    statusDuringRemoval: 'applying' | 'removing',
  ): Promise<boolean> {
    if (wallpaperBusy.value) {
      return false
    }

    const activeAssetId = getActiveImageAssetId()
    wallpaperError.value = null
    wallpaperNotice.value = null

    if (!activeAssetId) {
      applyNextPreference()
      wallpaperOperationStatus.value = 'idle'
      return true
    }

    wallpaperOperationStatus.value = statusDuringRemoval

    const result = await assetLifecycle.removeActiveAsset(activeAssetId, {
      getActiveAssetId: getActiveImageAssetId,
      clearPreference: () => {
        applyNextPreference()
        activeImageUrl.value = null
        activeImageMetadata.value = null
        urlManager.retainOnly(null)
        return true
      },
    })

    if (!result.ok) {
      if (result.preferenceCleared) {
        // Preference transitioned safely; report incomplete local storage cleanup.
        wallpaperOperationStatus.value = 'idle'
        wallpaperNotice.value =
          'Wallpaper updated, but old local image data could not be cleaned up.'
        return true
      }

      wallpaperOperationStatus.value = 'error'
      wallpaperError.value = formatWallpaperErrorMessage(result.error.code)
      return false
    }

    wallpaperOperationStatus.value = 'idle'
    if (statusDuringRemoval === 'removing') {
      wallpaperNotice.value = 'Local wallpaper removed.'
    }
    return true
  }

  async function setDefaultWallpaper(): Promise<boolean> {
    return transitionAwayFromImage(() => {
      preferences.value = setDefaultWallpaperInPreferences(preferences.value)
    }, 'applying')
  }

  async function setSolidWallpaper(presetId: SolidWallpaperPresetId): Promise<boolean> {
    return transitionAwayFromImage(() => {
      preferences.value = setSolidWallpaperInPreferences(preferences.value, presetId)
    }, 'applying')
  }

  async function setGradientWallpaper(presetId: GradientWallpaperPresetId): Promise<boolean> {
    return transitionAwayFromImage(() => {
      preferences.value = setGradientWallpaperInPreferences(preferences.value, presetId)
    }, 'applying')
  }

  async function applyLocalImageWallpaper(blob: Blob): Promise<boolean> {
    if (wallpaperBusy.value) {
      return false
    }

    const previousAssetId = getActiveImageAssetId()
    wallpaperOperationStatus.value = 'applying'
    wallpaperError.value = null
    wallpaperNotice.value = null

    let acquiredUrl: string | null = null
    let committedAssetId: string | null = null

    const result = await assetLifecycle.replaceAsset(blob, {
      previousAssetId,
      commitPreference: (nextAssetId) => {
        const urlResult = urlManager.acquire(nextAssetId, blob)
        if (!urlResult.ok) {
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

        acquiredUrl = urlResult.objectUrl
        committedAssetId = nextAssetId
        preferences.value = nextPreferences
        activeImageUrl.value = acquiredUrl
        urlManager.retainOnly(nextAssetId)
        return true
      },
    })

    if (!result.ok) {
      wallpaperOperationStatus.value = 'error'
      wallpaperError.value = formatWallpaperErrorMessage(result.error.code)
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
  }

  async function removeImageWallpaper(): Promise<boolean> {
    return transitionAwayFromImage(() => {
      preferences.value = setDefaultWallpaperInPreferences(preferences.value)
    }, 'removing')
  }

  function dispose(): void {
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

export function usePreferencesStore(): PreferencesStore {
  if (!sharedStore) {
    sharedStore = createPreferencesStore()
  }
  return sharedStore
}
