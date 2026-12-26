import { Response, Request } from 'postman-collection'

// Use the same sandbox engine as Newman without opening a network socket.
// Execute sequentially because a sandbox context has a shared script scope.
const sandbox: {
  createContext: (callback: (error: Error | null, context: any) => void) => void
  // oxlint-disable-next-line typescript/no-var-requires
} = require('postman-sandbox')

export interface BehaviorResponse {
  code: number
  body: string
  headers: { key: string; value: string }[]
  responseTime: number
}

export interface ScriptResult {
  assertions: { name: string; passed: boolean; skipped: boolean }[]
  variables: Record<string, unknown>
  environment: Record<string, unknown>
  globals: Record<string, unknown>
  error?: string
}

interface ScriptEvent {
  listen?: string
  disabled?: boolean
  script?: { exec?: string | string[] }
}

interface BehaviorRunner {
  run(
    events: ScriptEvent[],
    request: unknown,
    response: BehaviorResponse,
    initial?: Partial<Pick<ScriptResult, 'variables' | 'environment' | 'globals'>>
  ): Promise<ScriptResult>
  dispose(): void
}

export async function createBehaviorRunner(): Promise<BehaviorRunner> {
  const context: any = await new Promise((resolve, reject) =>
    sandbox.createContext((error, ctx) => (error ? reject(error) : resolve(ctx)))
  )
  let assertions: ScriptResult['assertions'] = []
  context.on('execution.assertion', (_cursor: unknown, entries: any[]) => {
    assertions.push(
      ...entries.map(a => ({ name: a.name, passed: !!a.passed, skipped: !!a.skipped }))
    )
  })
  // Scripts must never make external requests during parity tests.
  context.on('execution.request', (cursor: { execution: string }, id: string) => {
    context.dispatch(
      'execution.response.' + cursor.execution,
      id,
      new Error('External requests disabled')
    )
  })
  return {
    async run(
      events: ScriptEvent[],
      request: unknown,
      response: BehaviorResponse,
      initial: Partial<Pick<ScriptResult, 'variables' | 'environment' | 'globals'>> = {}
    ): Promise<ScriptResult> {
      assertions = []
      const entries = (scope: Record<string, unknown> = {}) =>
        Object.entries(scope).map(([key, value]) => ({ key, value }))
      let variables: any[] = entries(initial.variables)
      let environment: any[] = entries(initial.environment)
      let globals: any[] = entries(initial.globals)
      let local: any[] = []
      let currentRequest = request
      let error: string | undefined
      for (const event of events) {
        const code = Array.isArray(event.script?.exec)
          ? event.script.exec.join('\n')
          : event.script?.exec || ''
        if (!code || event.disabled) continue
        const result: any = await new Promise(resolve => {
          context.execute(
            { listen: event.listen, script: { exec: code } },
            {
              timeout: 5000,
              context: {
                request: new Request(
                  currentRequest as ConstructorParameters<typeof Request>[0]
                ).toJSON(),
                response: new Response({ ...response, header: response.headers }).toJSON(),
                collectionVariables: variables,
                environment,
                globals,
                iterationData: [],
                variables: local
              }
            },
            (err: Error | null, value: any) => resolve({ err, value })
          )
        })
        if (result.err) {
          error = result.err.message || String(result.err)
          break
        }
        variables = result.value?.collectionVariables?.values || variables
        environment = result.value?.environment?.values || environment
        globals = result.value?.globals?.values || globals
        local = result.value?._variables?.values || local
        if (event.listen === 'prerequest') currentRequest = result.value?.request || currentRequest
      }
      const values = (entries: any[]) => Object.fromEntries(entries.map(v => [v.key, v.value]))
      return {
        assertions: [...assertions],
        variables: values(variables),
        environment: values(environment),
        globals: values(globals),
        ...(error ? { error } : {})
      }
    },
    dispose: (): void => context.dispose()
  }
}
