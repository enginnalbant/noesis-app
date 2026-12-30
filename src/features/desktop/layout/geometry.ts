import type { LayoutItem, ResizeDirection, ViewportSize, WidgetSize } from '../types.ts'

export const MIN_VISIBLE_X = 48
export const MIN_VISIBLE_Y = 36
const INITIAL_OFFSET_X = 48
const INITIAL_OFFSET_Y = 48
const CASCADE_STEP = 28

export interface SizeBounds {
  minSize: WidgetSize
  maxSize: WidgetSize
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  if (max < min) return min
  return Math.min(Math.max(value, min), max)
}

export function clampSize(size: WidgetSize, bounds: SizeBounds): WidgetSize {
  const minW = Math.max(80, Math.round(bounds.minSize.width))
  const minH = Math.max(60, Math.round(bounds.minSize.height))
  const maxW = Math.max(minW, Math.round(bounds.maxSize.width))
  const maxH = Math.max(minH, Math.round(bounds.maxSize.height))

  return {
    width: Math.round(clampNumber(size.width, minW, maxW)),
    height: Math.round(clampNumber(size.height, minH, maxH)),
  }
}

/**
 * Clamps a widget's position so its drag header remains reachable and a minimum
 * visible horizontal/vertical portion stays inside the canvas viewport.
 */
export function clampPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  viewport: ViewportSize,
): { x: number; y: number } {
  const vw = Math.max(MIN_VISIBLE_X, Math.round(viewport.width))
  const vh = Math.max(MIN_VISIBLE_Y, Math.round(viewport.height))

  const visibleX = Math.min(MIN_VISIBLE_X, Math.max(16, Math.round(width)))
  const visibleY = Math.min(MIN_VISIBLE_Y, Math.max(16, Math.round(height)))

  const minX = visibleX - width
  const maxX = vw - visibleX
  const minY = 0
  const maxY = Math.max(0, vh - visibleY)

  return {
    x: Math.round(clampNumber(x, minX, maxX)),
    y: Math.round(clampNumber(y, minY, maxY)),
  }
}

export function computeInitialPlacement(
  existingLayouts: readonly LayoutItem[],
  size: WidgetSize,
  viewport: ViewportSize,
): { x: number; y: number } {
  const index = existingLayouts.length
  const maxStepX = Math.max(
    1,
    Math.floor((viewport.width - size.width - INITIAL_OFFSET_X) / CASCADE_STEP),
  )
  const maxStepY = Math.max(
    1,
    Math.floor((viewport.height - size.height - INITIAL_OFFSET_Y - 64) / CASCADE_STEP),
  )
  const stepCount = Math.max(1, Math.min(maxStepX, maxStepY, 8))
  const slot = index % stepCount

  const rawX = INITIAL_OFFSET_X + slot * CASCADE_STEP
  const rawY = INITIAL_OFFSET_Y + slot * CASCADE_STEP

  return clampPosition(rawX, rawY, size.width, size.height, viewport)
}

export function computeResizedLayout(
  start: LayoutItem,
  direction: ResizeDirection,
  dx: number,
  dy: number,
  bounds: SizeBounds,
  viewport: ViewportSize,
): LayoutItem {
  const minW = Math.max(80, Math.round(bounds.minSize.width))
  const minH = Math.max(60, Math.round(bounds.minSize.height))
  const maxW = Math.max(minW, Math.round(bounds.maxSize.width))
  const maxH = Math.max(minH, Math.round(bounds.maxSize.height))

  let nextX = start.x
  let nextY = start.y
  let nextW = start.width
  let nextH = start.height

  if (direction.includes('e')) {
    nextW = clampNumber(start.width + dx, minW, maxW)
  }
  if (direction.includes('w')) {
    const rightEdge = start.x + start.width
    nextW = clampNumber(start.width - dx, minW, maxW)
    nextX = rightEdge - nextW
  }
  if (direction.includes('s')) {
    nextH = clampNumber(start.height + dy, minH, maxH)
  }
  if (direction.includes('n')) {
    const bottomEdge = start.y + start.height
    const maxAllowedFromTop = Math.min(maxH, bottomEdge)
    nextH = clampNumber(start.height - dy, minH, Math.max(minH, maxAllowedFromTop))
    nextY = Math.max(0, bottomEdge - nextH)
  }

  const clampedPos = clampPosition(nextX, nextY, nextW, nextH, viewport)

  return {
    ...start,
    x: clampedPos.x,
    y: clampedPos.y,
    width: Math.round(nextW),
    height: Math.round(nextH),
  }
}

/**
 * Normalizes z-order values within a workspace to a compact 1..N sequence.
 */
export function normalizeZOrder(items: readonly LayoutItem[]): Record<string, number> {
  const sorted = [...items].sort((a, b) => {
    if (a.zOrder !== b.zOrder) return a.zOrder - b.zOrder
    return a.widgetId.localeCompare(b.widgetId)
  })
  const result: Record<string, number> = {}
  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i]
    if (item) {
      result[item.widgetId] = i + 1
    }
  }
  return result
}

export function reorderZOrder(
  items: readonly LayoutItem[],
  widgetId: string,
  position: 'front' | 'back',
): Record<string, number> {
  const sorted = [...items].sort((a, b) => {
    if (a.zOrder !== b.zOrder) return a.zOrder - b.zOrder
    return a.widgetId.localeCompare(b.widgetId)
  })

  const targetIndex = sorted.findIndex((item) => item.widgetId === widgetId)
  if (targetIndex === -1) {
    return normalizeZOrder(items)
  }

  const [target] = sorted.splice(targetIndex, 1)
  if (!target) {
    return normalizeZOrder(items)
  }

  if (position === 'front') {
    sorted.push(target)
  } else {
    sorted.unshift(target)
  }

  const result: Record<string, number> = {}
  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i]
    if (item) {
      result[item.widgetId] = i + 1
    }
  }
  return result
}
