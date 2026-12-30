import { Item } from 'postman-collection'
import { enrichmentFixture, fixtureDocument } from '../../__tests__/testUtils/enrichmentFixtures'
import { applyOverwrites as applyLegacyOverwrites } from '../../application/overwrites'
import { OasMappedOperation, OpenApiParser } from '../../oas'
import { PostmanMappedOperation } from '../../postman'
import type { OverwriteRequestConfig } from '../../types'
import type { HttpDetails } from '../core/openCollectionTypes'
import { applyOverwrites } from '../core/overwrites'
import { toPostmanRequest } from '../generators/postman/request'
import { parseJsonTemplate } from '../utils/jsonTemplates'

function compare(setting: OverwriteRequestConfig, customize?: (http: HttpDetails) => void) {
  const { collection, op, http } = enrichmentFixture()
  customize?.(http)
  const legacy = new PostmanMappedOperation({ item: new Item({ request: toPostmanRequest(http) }) })
  const oas = new OpenApiParser()
  oas.mappedOperations = [
    new OasMappedOperation(legacy.pathRef.split('::')[1], 'post', {
      operationId: 'updateUser',
      tags: ['Users'],
      responses: {}
    })
  ]
  applyLegacyOverwrites([legacy], setting, oas, { variableCasing: 'snakeCase' })
  applyOverwrites(collection, op, setting, fixtureDocument, 'snakeCase')
  return {
    legacy: legacy.item.request,
    next: new Item({ request: toPostmanRequest(http) }).request
  }
}

const entryCases = [
  { name: 'replaces', changes: [{ key: 'target', value: 'new' }], expected: ['new', false] },
  {
    name: 'appends',
    changes: [{ key: 'target', value: '+', overwrite: false }],
    expected: ['old+', false]
  },
  {
    name: 'replaces with an empty value',
    changes: [{ key: 'target', value: '' }],
    expected: ['', false]
  },
  {
    name: 'leaves an existing value alone for an absent key',
    changes: [{ key: 'absent', remove: true }],
    expected: ['old', false]
  },
  { name: 'removes', changes: [{ key: 'target', remove: true }], expected: undefined },
  {
    name: 'inserts a missing entry',
    changes: [{ key: 'target', value: 'added' }],
    absent: true,
    expected: ['added', false]
  },
  {
    name: 'inserts with a description',
    changes: [{ key: 'target', value: 'added', insert: true, description: 'review' }],
    absent: true,
    expected: ['added', false, 'review']
  },
  {
    name: 'skips insertion when insert is false',
    changes: [{ key: 'target', value: 'never', insert: false }],
    absent: true,
    expected: undefined
  },
  {
    name: 'expands operation variables with casing',
    changes: [{ key: 'target', value: '{{<operationId>}}' }],
    expected: ['{{update_user}}', false]
  }
]

const toggleCases = [
  { name: 'disables', changes: [{ key: 'target', disable: true }], expected: ['old', true] },
  {
    name: 'inserts a disabled entry',
    changes: [{ key: 'target', value: 'added', disable: true }],
    absent: true,
    expected: ['added', true]
  }
]

const enableCases = [
  {
    name: 'enables explicitly',
    changes: [{ key: 'target', disable: false }],
    disabled: true,
    expected: ['old', false]
  },
  {
    name: 'enables when overwritten',
    changes: [{ key: 'target', value: 'new' }],
    disabled: true,
    expected: ['new', false]
  },
  {
    name: 'changes the value while keeping it disabled',
    changes: [{ key: 'target', value: 'new', disable: true }],
    disabled: true,
    expected: ['new', true]
  }
]

const groups = [
  {
    name: 'header',
    setting: 'overwriteRequestHeaders' as const,
    behaviors: [...entryCases, ...toggleCases, ...enableCases]
  },
  {
    name: 'query parameter',
    setting: 'overwriteRequestQueryParams' as const,
    behaviors: [...entryCases, ...toggleCases, ...enableCases]
  },
  {
    name: 'path variable',
    setting: 'overwriteRequestPathVariables' as const,
    behaviors: entryCases
  },
  {
    name: 'URL-encoded field',
    setting: 'overwriteRequestBody' as const,
    behaviors: [...entryCases, ...toggleCases]
  },
  {
    name: 'multipart field',
    setting: 'overwriteRequestBody' as const,
    behaviors: [...entryCases, ...toggleCases]
  }
]

function entryValue(entry?: {
  value: unknown
  disabled?: boolean
  description?: string | { content?: string }
}) {
  if (!entry) return undefined
  const { description } = entry
  const content = typeof description === 'string' ? description : description?.content
  return [entry.value, !!entry.disabled, ...(content ? [content] : [])]
}

for (const group of groups) {
  describe(group.name, () => {
    it.each(group.behaviors)('$name', behavior => {
      const { legacy, next } = compare({ [group.setting]: behavior.changes }, http => {
        const field = {
          name: 'target',
          value: 'old',
          disabled: 'disabled' in behavior && behavior.disabled === true
        }
        const present = !('absent' in behavior && behavior.absent)
        if (group.name === 'header') http.headers = present ? [field] : []
        if (group.name === 'query parameter')
          http.params = present ? [{ ...field, type: 'query' }] : []
        if (group.name === 'path variable') {
          http.url = '{{baseUrl}}/users/:id' + (present ? '/:target' : '')
          http.params?.push(...(present ? [{ ...field, type: 'path' as const }] : []))
        }
        const fields = present ? [field] : [{ name: 'other', value: 'keep' }]
        if (group.name === 'URL-encoded field')
          http.body = { type: 'form-urlencoded', data: fields }
        if (group.name === 'multipart field')
          http.body = {
            type: 'multipart-form',
            data: fields.map(entry => ({ ...entry, type: 'text' }))
          }
      })
      const get = (request: typeof legacy) => {
        const entries = {
          header: request.headers,
          'query parameter': request.url.query,
          'path variable': request.url.variables,
          'URL-encoded field': request.body?.urlencoded,
          'multipart field': request.body?.formdata
        }[group.name]
        return entryValue(entries?.all().find(entry => entry.key === 'target'))
      }
      // The Postman formatter omits form-field descriptions in the replacement.
      if (
        group.setting === 'overwriteRequestBody' &&
        behavior.name === 'inserts with a description'
      ) {
        expect(get(legacy)).toEqual(behavior.expected)
        expect(get(next)).toEqual(['added', false])
      } else {
        expect(get(legacy)).toEqual(behavior.expected)
        expect(get(next)).toEqual(behavior.expected)
      }
      if (group.name === 'path variable') {
        expect(legacy.url.path?.includes(':target')).toBe(!!behavior.expected)
        expect(next.url.path?.includes(':target')).toBe(!!behavior.expected)
      }
    })
  })
}

it.each([
  ['leaves the base alone', {}, '{{baseUrl}}/users/42?limit=1'],
  [
    'sets an absolute URL with port and prefix',
    { value: 'https://other.invalid:8443/v2' },
    'https://other.invalid:8443/v2/users/42?limit=1'
  ],
  [
    'sets a URL variable and prefix',
    { value: '{{otherUrl}}/v2' },
    '{{otherUrl}}/v2/users/42?limit=1'
  ],
  ['appends to the base', { value: '/v2', overwrite: false }, '{{baseUrl}}/v2/users/42?limit=1'],
  ['removes the base', { remove: true }, '/users/42?limit=1'],
  ['clears the base', { value: '' }, '/users/42?limit=1']
] as const)('base URL %s', (_name, overwriteRequestBaseUrl, expected) => {
  const { legacy, next } = compare({ overwriteRequestBaseUrl })
  expect(legacy.url.toString()).toBe(expected)
  expect(next.url.toString()).toBe(expected)
})

const base = { name: 'Alice', details: { keep: true, remove: 'old' }, items: [1, 2, 3] }

it.each([
  {
    name: 'replaces the root',
    change: { key: '.', value: { enabled: false }, overwrite: true },
    expected: { enabled: false }
  },
  {
    name: 'merges the root',
    change: { key: '.', value: { enabled: true }, overwrite: false },
    expected: { ...base, enabled: true }
  },
  {
    name: 'replaces a nested value',
    change: { key: 'details.keep', value: false },
    expected: { ...base, details: { keep: false, remove: 'old' } }
  },
  {
    name: 'removes a nested value',
    change: { key: 'details.remove', remove: true },
    expected: { ...base, details: { keep: true } }
  },
  {
    name: 'merges an object',
    change: { key: 'details', value: { added: 5 }, overwrite: false },
    expected: { ...base, details: { ...base.details, added: 5 } }
  },
  {
    name: 'appends to an array',
    change: { key: 'items', value: [4], overwrite: false },
    expected: { ...base, items: [1, 2, 3, 4] }
  },
  {
    name: 'removes an array element without leaving a hole',
    change: { key: 'items[1]', remove: true },
    expected: { ...base, items: [1, 3] }
  },
  {
    name: 'appends to a string',
    change: { key: 'name', value: ' Smith', overwrite: false },
    expected: { ...base, name: 'Alice Smith' }
  },
  {
    name: 'preserves an interpolated string',
    change: { key: 'name', value: 'Hi {{name}}' },
    expected: { ...base, name: 'Hi {{name}}' }
  },
  {
    name: 'preserves an unquoted variable',
    change: { key: 'name', value: '{{{name}}}' },
    expected: { ...base, name: '{{{name}}}' }
  }
])('JSON body $name', ({ change, expected }) => {
  const { legacy, next } = compare({ overwriteRequestBody: [change] }, http => {
    http.body = { type: 'json', data: JSON.stringify(base) }
  })
  expect(parseJsonTemplate(legacy.body?.raw ?? '')).toEqual(expected)
  expect(parseJsonTemplate(next.body?.raw ?? '')).toEqual(expected)
})

it('updates query keys matching a wildcard and records the legacy literal wildcard insertion', () => {
  const { legacy, next } = compare(
    { overwriteRequestQueryParams: [{ key: 'filter*', value: 'new' }] },
    http => {
      http.params = ['filterA', 'filterB', 'other'].map(name => ({
        type: 'query',
        name,
        value: 'old'
      }))
    }
  )
  const expected = [
    ['filterA', 'new'],
    ['filterB', 'new'],
    ['other', 'old']
  ]
  expect(legacy.url.query.map(entry => [entry.key, entry.value])).toEqual([
    ...expected,
    ['filter*', 'new']
  ])
  expect(next.url.query.map(entry => [entry.key, entry.value])).toEqual(expected)
})

it.each([
  {
    name: 'overwrites matching occurrences',
    changes: [
      { key: 'tag', value: 'first' },
      { key: 'tag', value: 'second' }
    ],
    expected: ['first', 'second']
  },
  {
    name: 'keeps unmatched occurrences',
    changes: [{ key: 'tag', value: 'first' }],
    expected: ['first', 'old-2']
  },
  {
    name: 'inserts excess occurrences',
    changes: [
      { key: 'tag', value: 'first' },
      { key: 'tag', value: 'second' },
      { key: 'tag', value: 'third' }
    ],
    expected: ['first', 'second', 'third']
  },
  { name: 'removes every occurrence', changes: [{ key: 'tag', remove: true }], expected: [] }
])('duplicate query key $name', ({ changes, expected }) => {
  const { legacy, next } = compare({ overwriteRequestQueryParams: changes }, http => {
    http.params = ['old-1', 'old-2'].map(value => ({ type: 'query', name: 'tag', value }))
  })
  expect(legacy.url.query.map(entry => entry.value)).toEqual(expected)
  expect(next.url.query.map(entry => entry.value)).toEqual(expected)
})

it.each(['form-urlencoded', 'multipart-form'] as const)(
  'inserts the first field into an empty %s body in the replacement',
  type => {
    const { legacy, next } = compare(
      { overwriteRequestBody: [{ key: 'target', value: 'added' }] },
      http => {
        http.body = { type, data: [] }
      }
    )
    const entries = (request: typeof legacy) =>
      (type === 'multipart-form' ? request.body?.formdata : request.body?.urlencoded)
        ?.all()
        .map(entry => [entry.key, entry.value])
    expect(entries(legacy)).toEqual([])
    expect(entries(next)).toEqual([['target', 'added']])
  }
)
