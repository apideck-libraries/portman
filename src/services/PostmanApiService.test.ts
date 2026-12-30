import * as Either from 'fp-ts/lib/Either'
import { CollectionDefinition } from 'postman-collection'
import { PostmanApiService } from './PostmanApiService'

const mockFetch = jest.fn()

const collection: CollectionDefinition = {
  info: {
    name: 'Sample Collection',
    version: '1.0.0'
  }
}

const createFetchResponse = ({
  ok,
  status,
  statusText = '',
  body
}: {
  ok: boolean
  status: number
  statusText?: string
  body: string
}) => ({
  ok,
  status,
  statusText,
  text: jest.fn().mockResolvedValue(body)
})

describe('PostmanApiService regression behavior', () => {
  afterEach(() => jest.restoreAllMocks())
  beforeEach(() => {
    jest.clearAllMocks()
    process.env.POSTMAN_API_KEY = 'test-api-key'
    ;(global as unknown as { fetch: typeof fetch }).fetch = mockFetch as unknown as typeof fetch
  })

  it('returns Either.right(workspaces) for successful getWorkspaces response', async () => {
    mockFetch.mockResolvedValue(
      createFetchResponse({
        ok: true,
        status: 200,
        body: JSON.stringify({
          workspaces: [{ id: 'ws_1', name: 'Workspace 1', type: 'team' }]
        })
      })
    )

    const service = new PostmanApiService()
    const result = await service.getWorkspaces()

    expect(Either.isRight(result)).toBe(true)

    if (Either.isRight(result)) {
      expect(result.right).toEqual([{ id: 'ws_1', name: 'Workspace 1', type: 'team' }])
    }
  })

  it('returns fail envelope for createCollection when Postman responds non-2xx', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)

    mockFetch.mockResolvedValue(
      createFetchResponse({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        body: JSON.stringify({ error: { message: 'Server error' } })
      })
    )

    const service = new PostmanApiService()
    const response = await service.createCollection(collection)
    const parsed = JSON.parse(response)

    expect(parsed.status).toBe('fail')
    expect(parsed.data).toEqual({ error: { message: 'Server error' } })
    expect(log).toHaveBeenCalledWith('Creating collection in Postman...')
    expect(error).toHaveBeenCalledWith(expect.stringContaining('status: 500'))
  })

  it('returns fail envelope for createCollection network failures', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined)
    jest.spyOn(console, 'log').mockImplementation(() => undefined)

    const networkError = new Error('socket hang up')
    ;(networkError as Error & { code?: string }).code = 'ECONNRESET'

    mockFetch.mockRejectedValue(networkError)

    const service = new PostmanApiService()
    const response = await service.createCollection(collection)
    const parsed = JSON.parse(response)

    expect(parsed.status).toBe('fail')
    expect(parsed.data).toBe('Error: socket hang up')
    expect(error).toHaveBeenCalledWith(expect.stringContaining('ECONNRESET'))
  })

  it('handles malformed JSON responses safely by falling back to non-object behavior', async () => {
    mockFetch.mockResolvedValue(
      createFetchResponse({
        ok: true,
        status: 200,
        body: '{"workspaces":'
      })
    )

    const service = new PostmanApiService()
    const result = await service.getWorkspaces()

    expect(Either.isLeft(result)).toBe(true)

    if (Either.isLeft(result)) {
      expect(result.left).toBe('No workspaces found')
    }
  })
})
