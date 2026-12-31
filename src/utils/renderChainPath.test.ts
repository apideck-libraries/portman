import {
  detectUnsafeCharacters,
  renderBracketPath,
  renderChainPath,
  sanitizeKeyForVar
} from './renderChainPath'

describe('renderChainPath', () => {
  it('should return untouched property', () => {
    const path = 'foo'

    const result = renderChainPath(path)
    expect(result).toEqual('foo')
  })

  it('should return untouched property, legacy mode', () => {
    const path = 'foo'

    const result = renderChainPath(path, true)
    expect(result).toEqual('foo')
  })

  it('should render chained dot notation', () => {
    const path = 'foo.bar'

    const result = renderChainPath(path)
    expect(result).toEqual('foo?.bar')
  })

  it('should render chained dot notation, legacy mode', () => {
    const path = 'foo.bar'

    const result = renderChainPath(path, true)
    expect(result).toEqual('foo && foo.bar')
  })

  it('should render multiple chained dot notation', () => {
    const path = 'foo.bar.marco.polo'

    const result = renderChainPath(path)
    expect(result).toEqual('foo?.bar?.marco?.polo')
  })

  it('should render multiple chained dot notation, legacy mode', () => {
    const path = 'foo.bar.marco.polo'

    const result = renderChainPath(path, true)
    expect(result).toEqual('foo && foo.bar && foo.bar.marco && foo.bar.marco.polo')
  })

  it('should render chained array notation', () => {
    const path = 'foo[0]'

    const result = renderChainPath(path)
    expect(result).toEqual('foo?.[0]')
  })

  it('should render chained array notation, legacy mode', () => {
    const path = 'foo[0]'

    const result = renderChainPath(path, true)
    expect(result).toEqual('foo[0]')
  })

  it('should render multiple chained array notation', () => {
    const path = 'foo[0].bar[1].marco[2].polo[3]'

    const result = renderChainPath(path)
    expect(result).toEqual('foo?.[0]?.bar?.[1]?.marco?.[2]?.polo?.[3]')
  })

  it('should render multiple chained array notation, legacy mode', () => {
    const path = 'foo[0].bar[1].marco[2].polo[3]'

    const result = renderChainPath(path, true)
    expect(result).toEqual(
      'foo[0] && foo[0].bar[1] && foo[0].bar[1].marco[2] && foo[0].bar[1].marco[2].polo[3]'
    )
  })

  it('should render chained array & dot notation', () => {
    const path = 'foo[0].bar'

    const result = renderChainPath(path)
    expect(result).toEqual('foo?.[0]?.bar')
  })

  it('should render chained array & dot notation, legacy mode', () => {
    const path = 'foo[0].bar'

    const result = renderChainPath(path, true)
    expect(result).toEqual('foo[0] && foo[0].bar')
  })

  it('should render root array & dot notation', () => {
    const path = '[0].bar'

    const result = renderChainPath(path)
    expect(result).toEqual('?.[0]?.bar')
  })

  it('should render root array & dot notation, legacy mode', () => {
    const path = '[0].bar'

    const result = renderChainPath(path, true)
    expect(result).toEqual('[0] && [0].bar')
  })

  it('should render dot notation with single quote, supporting bracket', () => {
    const path = "foo['hydra:bar']"

    const result = renderChainPath(path)
    expect(result).toEqual("foo?.['hydra:bar']")
  })

  it('should render dot notation with double quote, supporting bracket', () => {
    const path = 'foo["hydra:bar"]'

    const result = renderChainPath(path)
    expect(result).toEqual('foo?.["hydra:bar"]')
  })

  it('should render dot notation with single quote, supporting bracket, legacy mode', () => {
    const path = "foo['hydra:bar']"

    const result = renderChainPath(path, true)
    expect(result).toEqual("foo['hydra:bar']")
  })

  it('should render dot notation with double quote, supporting bracket, legacy mode', () => {
    const path = 'foo["hydra:bar"]'

    const result = renderChainPath(path, true)
    expect(result).toEqual('foo["hydra:bar"]')
  })

  it('should render safe object path with special character', () => {
    const path = '@context'

    const result = renderBracketPath(path)
    expect(result).toEqual('["@context"]')
  })

  it('should render safe object path with nested special character', () => {
    const path = 'value["@context"]'

    const result = renderBracketPath(path)
    expect(result).toEqual('value["@context"]')
  })

  it('should render safe object path with deeply nested special character', () => {
    const path = 'foo[0].bar[1].marco[2].polo[3]["@context"]'

    const result = renderBracketPath(path)
    expect(result).toEqual('foo[0].bar[1].marco[2].polo[3]["@context"]')
  })

  it('should render safe object path with an unsafe character as root', () => {
    const path = '@count.bar[1].marco[2].polo[3]["@context"]'

    const result = renderBracketPath(path)
    expect(result).toEqual('["@count"].bar[1].marco[2].polo[3]["@context"]')
  })

  it('should render safe object path with an unsafe character as root array', () => {
    const path = '@count[Ø][1].bar[1].marco[2].polo[3]["@context"]'

    const result = renderBracketPath(path)
    expect(result).toEqual('["@count"][Ø][1].bar[1].marco[2].polo[3]["@context"]')
  })

  it('should render safe object path without . at end', () => {
    const path = 'jsonData.'

    const result = renderBracketPath(path)
    expect(result).toEqual('jsonData')
  })

  it('should detect unsafe special character within brackets', () => {
    const path = '[@context]'

    const result = detectUnsafeCharacters(path)
    expect(result).toEqual(true)
  })

  it('should not detect special character within brackets', () => {
    const path = '["context"]'

    const result = detectUnsafeCharacters(path)
    expect(result).toEqual(false)
  })

  it('should not detect safe special character within brackets', () => {
    const path = '["@context"]'

    const result = detectUnsafeCharacters(path)
    expect(result).toEqual(false)
  })

  it('should detect unsafe special character without brackets', () => {
    const path = '@context'

    const result = detectUnsafeCharacters(path)
    expect(result).toEqual(true)
  })

  it('should not detect special character without brackets', () => {
    const path = 'context'

    const result = detectUnsafeCharacters(path)
    expect(result).toEqual(false)
  })

  it('should detect unsafe special character without brackets', () => {
    const path = '"@context"'

    const result = detectUnsafeCharacters(path)
    expect(result).toEqual(false)
  })

  it('should not detect special character without brackets', () => {
    const path = '"context"'

    const result = detectUnsafeCharacters(path)
    expect(result).toEqual(false)
  })

  it('sanitizeKeyForVar should not change a string with only allowed characters', () => {
    const key = 'context'
    const result = sanitizeKeyForVar(key)
    expect(result).toEqual('context')
  })

  it('sanitizeKeyForVar should replace special characters with underscores', () => {
    const key = 'abc!@#def'
    const result = sanitizeKeyForVar(key)
    expect(result).toEqual('abc___def')
  })

  it('sanitizeKeyForVar should not replace allowed characters like digits, underscores, and dollar signs', () => {
    const key = 'var_1$'
    const result = sanitizeKeyForVar(key)
    expect(result).toEqual('var_1$')
  })

  it('should bracket-quote keys with spaces or colons without duplicate optional chaining', () => {
    expect(renderChainPath('jsonData.data[0].first name')).toBe(
      'jsonData?.data?.[0]?.["first name"]'
    )
    expect(renderChainPath('jsonData.hydra:totalItems')).toBe('jsonData?.["hydra:totalItems"]')
    expect(renderChainPath('meta.next page')).toBe('meta?.["next page"]')
  })

  it('should handle already-quoted property keys containing dots without splitting them', () => {
    expect(renderBracketPath('jsonData["user.name"]')).toBe('jsonData["user.name"]')
    expect(renderChainPath('jsonData["user.name"]')).toBe('jsonData?.["user.name"]')
    expect(renderChainPath("data['user.profile.name']")).toBe("data?.['user.profile.name']")
    expect(renderChainPath('jsonData["user.name"].id')).toBe('jsonData?.["user.name"]?.id')
  })

  it('should render paths without prepending jsonData unnecessarily', () => {
    expect(renderChainPath('data[0]')).toBe('data?.[0]')
    expect(renderChainPath('data[0].items[1]')).toBe('data?.[0]?.items?.[1]')
    expect(renderChainPath("data['items'][0]")).toBe("data?.['items']?.[0]")
  })
})
