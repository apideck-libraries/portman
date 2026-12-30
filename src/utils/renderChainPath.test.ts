import { renderChainPath, renderBracketPath } from './renderChainPath'

describe('renderChainPath and renderBracketPath', () => {
  it('should render standard dotted and array paths correctly', () => {
    expect(renderChainPath('jsonData.data[0].id')).toBe('jsonData?.data?.[0]?.id')
    expect(renderBracketPath('jsonData.data[0].id')).toBe('jsonData.data[0].id')
  })

  it('should handle simple property paths', () => {
    expect(renderChainPath('data')).toBe('data')
    expect(renderChainPath('jsonData.data')).toBe('jsonData?.data')
  })

  it('should handle nested property paths', () => {
    expect(renderChainPath('data.items.id')).toBe('data?.items?.id')
    expect(renderChainPath('jsonData.data.items.id')).toBe('jsonData?.data?.items?.id')
  })

  it('should handle array paths', () => {
    expect(renderChainPath('data[0]')).toBe('data?.[0]')
    expect(renderChainPath('jsonData.data[0]')).toBe('jsonData?.data?.[0]')
    expect(renderChainPath('data[0].items[1]')).toBe('data?.data?.[0]?.items?.[1]')
  })

  it('should handle bracket notation paths', () => {
    expect(renderChainPath("data['items'][0]")).toBe('data?.["items"]?.[0]')
    expect(renderChainPath('jsonData.data["items"][0]')).toBe('jsonData?.data?.["items"]?.[0]')
  })

  it('should bracket-quote keys with spaces or colons', () => {
    expect(renderChainPath('jsonData.data[0].first name')).toBe('jsonData?.data?.[0]?.["first name"]')
    expect(renderChainPath('jsonData.hydra:totalItems')).toBe('jsonData?.["hydra:totalItems"]')
    expect(renderChainPath('meta.next page')).toBe('meta?.["next page"]')
  })

  it('should preserve existing quoted property paths and optional chaining', () => {
    expect(renderChainPath("jsonData.data[0]['hydra:member']")).toBe('jsonData?.data?.[0]?.["hydra:member"]')
  })

  it('should handle already-quoted property keys containing dots correctly', () => {
    expect(renderChainPath('jsonData["user.name"]')).toBe('jsonData?.["user.name"]')
    expect(renderChainPath("data['user.profile.name']")).toBe('data?.["user.profile.name"]')
  })

  it('should correctly render paths without prepending jsonData unnecessarily', () => {
    expect(renderChainPath('data[0]')).toBe('data?.[0]')
    expect(renderChainPath("data['items'][0]")).toBe('data?.["items"]?.[0]')
  })
})
