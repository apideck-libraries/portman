import { renderChainPath, renderBracketPath } from './renderChainPath'

describe('renderChainPath and renderBracketPath', () => {
  it('should render standard dotted and array paths correctly', () => {
    expect(renderChainPath('jsonData.data[0].id')).toBe('jsonData?.data?.[0]?.id')
    expect(renderBracketPath('jsonData.data[0].id')).toBe('jsonData.data[0].id')
  })

  it('should bracket-quote keys with spaces or colons', () => {
    expect(renderChainPath('jsonData.data[0].first name')).toBe('jsonData?.data?.[0]?.["first name"]')
    expect(renderChainPath('jsonData.hydra:totalItems')).toBe('jsonData?.["hydra:totalItems"]')
    expect(renderChainPath('meta.next page')).toBe('meta?.["next page"]')
  })

  it('should preserve existing quoted property paths and optional chaining', () => {
    expect(renderChainPath("jsonData.data[0]['hydra:member']")).toBe('jsonData?.data?.[0]?.["hydra:member"]')
  })
})
