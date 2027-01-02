import { beforeAll, describe, expect, test } from 'vitest'
import { env } from './utils/env'
import { compileSchema } from './utils/schema'
import { schema as leadsAllSchema } from './schemas/leads-all'
import { schema as leadsOneSchema } from './schemas/leads-one'
import { readJson } from './utils/response'

describe("CRM API - Contract tests", { concurrent: false, shuffle: false }, () => {
  describe("Leads / GET /crm/leads", () => {
    let response: Response
    let body: any
    const validateLeadsAll = compileSchema(leadsAllSchema, false, [])

    beforeAll(async () => {
      const url = new URL(`${env.baseUrl}/crm/leads`)
      response = await fetch(url, {
        method: "GET",
        headers: {
          "x-apideck-consumer-id": env.consumerId,
          "x-apideck-app-id": env.appId,
          Accept: "application/json",
          Authorization: `Bearer ${env.bearerToken}`,
        },
        redirect: "manual",
        signal: AbortSignal.timeout(30000),
      })
      body = await readJson(response)
    }, 35000)

    test("[GET]::/crm/leads - Status code is 2xx", () => {
      expect(response.ok).toBe(true)
    })

    test("[GET]::/crm/leads - Response has JSON Body", () => {
      expect(body).toBeDefined()
    })

    test("[GET]::/crm/leads - Schema is valid", () => {
      expect(validateLeadsAll(body), JSON.stringify(validateLeadsAll.errors)).toBe(true)
    })
  })

  describe("Leads / GET /crm/leads/{id}", () => {
    let response: Response
    let body: any
    const validateLeadsOne = compileSchema(leadsOneSchema, false, [])

    beforeAll(async () => {
      const url = new URL(`${env.baseUrl}/crm/leads/${encodeURIComponent(String(env.leadId))}`)
      response = await fetch(url, {
        method: "GET",
        headers: {
          "x-apideck-consumer-id": env.consumerId,
          "x-apideck-app-id": env.appId,
          Accept: "application/json",
          Authorization: `Bearer ${env.bearerToken}`,
        },
        redirect: "manual",
        signal: AbortSignal.timeout(30000),
      })
      body = await readJson(response)
    }, 35000)

    test("[GET]::/crm/leads/:id - Status code is 2xx", () => {
      expect(response.ok).toBe(true)
    })

    test("[GET]::/crm/leads/:id - Response has JSON Body", () => {
      expect(body).toBeDefined()
    })

    test("[GET]::/crm/leads/:id - Schema is valid", () => {
      expect(validateLeadsOne(body), JSON.stringify(validateLeadsOne.errors)).toBe(true)
    })
  })

})
