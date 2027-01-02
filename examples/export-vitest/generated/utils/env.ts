import { randomUUID } from 'node:crypto'

// PORTMAN_VARIABLES overrides PORTMAN_ prefixed variables and configured defaults.
const defaults: Record<string, string> = {
  "bearerToken": "YOUR_ACCESS_TOKEN",
  "appId": "YOUR_APP_ID",
  "consumerId": "YOUR_CONSUMER_ID",
  "leadId": "YOUR_LEAD_ID"
}
const environments: Record<string, Record<string, string>> = {
  "Production": {
    "baseUrl": "https://unify.apideck.com"
  }
}
const selected = process.env.PORTMAN_ENV || "Production"
if (selected && !Object.prototype.hasOwnProperty.call(environments, selected)) throw new Error("Unknown environment: " + selected)
const values: Record<string, string> = { ...defaults, ...(environments[selected] || {}) }
const overrides: Record<string, string> = JSON.parse(process.env.PORTMAN_VARIABLES || "{}")
function dynamicValue(key: string): string | undefined {
  switch (key) {
    case "$randomInt": return String(Math.floor(Math.random() * 1001))
    case "$randomBoolean": return String(Math.random() < 0.5)
    case "$randomUUID": case "$guid": return randomUUID()
    case "$timestamp": return String(Math.floor(Date.now() / 1000))
    case "$isoTimestamp": return new Date().toISOString()
  }
}
export function createEnv(assigned: Record<string, () => unknown> = {}): Record<string, string> {
  const resolve = (key: string, seen = new Set<string>()): string => {
    if (seen.has(key)) throw new Error("Variable interpolation cycle: " + key)
    const dynamic = dynamicValue(key)
    if (dynamic !== undefined) return dynamic
    const prefix = "PORTMAN_" + key.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/[^a-zA-Z0-9]+/g, "_").toUpperCase()
    const assignedValue = Object.prototype.hasOwnProperty.call(assigned, key) ? assigned[key]() : undefined
    const value = assignedValue !== undefined ? assignedValue
      : Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key]
      : process.env[prefix] ?? values[key]
    if (value === undefined) throw new Error("Unresolved variable: " + key)
    const next = new Set(seen).add(key)
    const text = typeof value === "object" ? JSON.stringify(value) : String(value)
    return text.replace(/\{\{([^{}]+)\}\}/g, (_, nested: string) => resolve(nested, next))
  }
  return new Proxy({}, { get: (_, key) => typeof key === "string" ? resolve(key) : undefined }) as Record<string, string>
}
export const env = createEnv()
