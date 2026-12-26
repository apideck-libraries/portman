// Keep templates as JSON strings in the internal model while accepting raw JSON templates.
export function parseJsonTemplate(input: string): any {
  let quoted = false
  let escaped = false
  let safe = ''
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (!quoted && input.slice(i, i + 2) === '{{') {
      const end = input.indexOf('}}', i + 2)
      if (end !== -1) {
        const name = input.slice(i + 2, end)
        safe += JSON.stringify('{{{' + name + '}}}')
        i = end + 1
        continue
      }
    }
    safe += c
    if (escaped) escaped = false
    else if (c === '\\' && quoted) escaped = true
    else if (c === '"') quoted = !quoted
  }
  return JSON.parse(safe)
}

// Triple braces denote an unquoted JSON value in Portman's template syntax.
export function rawJsonTemplate(input: string): string {
  return input.replace(
    /(?<!\\)"\{\{\{([^{}]+)\}\}\}"/g,
    (_match, name: string) => '{{' + name + '}}'
  )
}

// Postman also treats these built-in variables as raw JSON values.
export function postmanJsonTemplate(input: string): string {
  return rawJsonTemplate(input).replace(
    /(?<!\\)"\{\{(\$randomInt|\$randomCreditCardMask|\$randomBankAccount)\}\}"/g,
    (_match, name: string) => '{{' + name + '}}'
  )
}
