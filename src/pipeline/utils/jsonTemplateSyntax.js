// Triple braces in a quoted JSON value denote an unquoted template.
function rawJsonTemplate(input) {
  return input.replace(/(?<!\\)"\{\{\{([^{}]+)\}\}\}"/g, (_match, name) => '{{' + name + '}}')
}

module.exports = { rawJsonTemplate }
