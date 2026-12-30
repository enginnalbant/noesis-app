import type { WidgetDefinition } from '../types.ts'

export class WidgetRegistry {
  private readonly definitions = new Map<string, WidgetDefinition>()

  register(definition: WidgetDefinition): void {
    const key = definition.type.trim()
    if (!key) {
      throw new Error('Widget type identifier cannot be empty.')
    }
    if (this.definitions.has(key)) {
      throw new Error(`Widget type "${key}" is already registered.`)
    }
    this.definitions.set(key, definition)
  }

  get(type: string): WidgetDefinition | undefined {
    return this.definitions.get(type)
  }

  has(type: string): boolean {
    return this.definitions.has(type)
  }

  list(): readonly WidgetDefinition[] {
    return Array.from(this.definitions.values())
  }
}

export function createWidgetRegistry(
  initialDefinitions: readonly WidgetDefinition[] = [],
): WidgetRegistry {
  const registry = new WidgetRegistry()
  for (const def of initialDefinitions) {
    registry.register(def)
  }
  return registry
}
