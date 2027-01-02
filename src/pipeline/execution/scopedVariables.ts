export type VariableScope = 'runtime' | 'request' | 'folder' | 'environment' | 'collection'

type Values = Map<string, unknown>
const masked = Symbol('unset variable')

function readVariables(variables: any[] = []): Values {
  const values: Values = new Map()
  for (const variable of variables) {
    if (variable.disabled || variable.secret || !variable.name) continue
    let value = variable.value
    if (Array.isArray(value)) value = (value.find(v => v.selected) || value[0])?.value
    if (value && typeof value === 'object' && 'data' in value) {
      if (['number', 'boolean', 'object', 'null'].includes(value.type)) {
        try {
          value = JSON.parse(String(value.data))
        } catch {
          value = value.data
        }
      } else value = value.data
    }
    values.set(variable.name, value === undefined ? '' : value)
  }
  return values
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
}

/** Mutable state for one run. No writes are made to the input document. */
export class ScopedVariableStore {
  readonly runtime: Values = new Map()
  readonly collection: Values
  readonly environment: Values
  readonly overrides: Values
  private readonly folders = new Map<string, Values>()

  constructor(
    collection: any[] = [],
    environment: any[] = [],
    overrides: Record<string, string> = {}
  ) {
    this.collection = readVariables(collection)
    this.environment = readVariables(environment)
    this.overrides = new Map(Object.entries(overrides))
  }

  addFolder(id: string, variables: any[] = []): void {
    this.folders.set(id, readVariables(variables))
  }

  request(folderIds: string[], variables: any[] = []): RequestVariables {
    return new RequestVariables(
      this,
      folderIds.map(id => {
        const folder = this.folders.get(id)
        if (!folder) throw new Error('Unknown variable folder: ' + id)
        return folder
      }),
      readVariables(variables)
    )
  }
}

export class RequestVariables {
  constructor(
    private readonly store: ScopedVariableStore,
    private readonly folders: Values[],
    private readonly local: Values
  ) {}

  private scope(scope: VariableScope): Values {
    switch (scope) {
      case 'runtime':
        return this.store.runtime
      case 'request':
        return this.local
      case 'folder': {
        const folder = this.folders[this.folders.length - 1]
        if (!folder) throw new Error('No folder scope for this request')
        return folder
      }
      case 'environment':
        return this.store.environment
      case 'collection':
        return this.store.collection
    }
  }

  set(name: string, value: unknown, scope: VariableScope = 'runtime'): void {
    this.scope(scope).set(name, value)
  }

  assign(name: string, value: unknown, scope: VariableScope = 'runtime'): boolean {
    if (value === undefined) return false
    this.set(name, value, scope)
    return true
  }

  unset(name: string): void {
    this.store.runtime.set(name, masked)
  }

  values(scope?: VariableScope): Record<string, unknown> {
    const result: Record<string, unknown> = Object.create(null)
    const layers = scope
      ? [this.scope(scope)]
      : [
          this.store.collection,
          this.store.environment,
          ...this.folders,
          this.local,
          this.store.overrides,
          this.store.runtime
        ]
    for (const layer of layers) {
      for (const [name, value] of layer) {
        if (value === masked) delete result[name]
        else result[name] = value
      }
    }
    return result
  }

  strings(): Record<string, string> {
    return Object.fromEntries(
      Object.entries(this.values()).map(([name, value]) => [name, asString(value)])
    )
  }
}
