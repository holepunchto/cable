const fs = require('fs')

const integers = {
  uint: [0, Number.MAX_SAFE_INTEGER],
  uint8: [0, 0xff],
  uint16: [0, 0xffff],
  uint32: [0, 0xffffffff],
  uint64: [0, Number.MAX_SAFE_INTEGER],
  int: [-(2 ** 52), 2 ** 52 - 1],
  int8: [-0x80, 0x7f],
  int16: [-0x8000, 0x7fff],
  int32: [-0x80000000, 0x7fffffff],
  int64: [-(2 ** 52), 2 ** 52 - 1]
}

const floats = new Set(['float32', 'float64'])

// A field given on the command line, such as `name=Ada`, `times:=2` or
// `author.name=Ada`.
const item = /^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(:?=)([\s\S]*)$/

// The types of a resolved schema by name, which the types of its commands
// refer to.
exports.types = function types(resolved) {
  return new Map(resolved.types.map((type) => [type.name, type]))
}

// The value of the data of the command `name` of `type`, given as `args` as on
// the command line: either one argument that holds all of it, or the fields of
// an object, one argument each. `read(file)` resolves with the bytes of a
// file, where `-` is stdin.
exports.parse = async function parse(args, type, { types, name, read }) {
  const ctx = { types, name, read }

  if (type === null) {
    if (args.length > 0) throw new Error(`'${name}' takes no data`)

    return undefined
  }

  if (args.length === 0 && type.kind === 'optional') return null

  if (args.length > 0 && args.every((arg) => item.test(arg)) && fielded(type, ctx)) {
    const value = {}

    for (const arg of args) await set(value, arg, type, ctx)

    return convert(value, type, ctx, '')
  }

  if (args.length === 0) {
    if (fielded(type, ctx)) return convert({}, type, ctx, '')

    throw new Error(`'${name}' takes ${format(type)}`)
  }

  if (args.length > 1) {
    const fields = fielded(type, ctx) ? ', or give its fields as name=value' : ''

    throw new Error(`'${name}' takes ${format(type)} as one argument, so quote it${fields}`)
  }

  return convert(await whole(args[0], type, ctx), type, ctx, '')
}

// The arguments of a line, split as a shell would split them, unless the data
// is given whole, as for a type without fields or as JSON.
exports.split = function split(text, type, types) {
  const ctx = { types }

  if (text === '') return []

  if (type === null || !fielded(type, ctx) || /^[[{]/.test(text)) return [text]

  return words(text)
}

// Check `value` against `type`, and return it as the generated code takes it,
// such as with `null` for missing optional fields and bytes for buffers.
function convert(value, type, ctx, where) {
  const fail = (expected) => {
    const subject = where === '' ? `The data of '${ctx.name}'` : `Field '${where}'`

    throw new Error(`${subject} must be ${expected}, got ${show(value)}`)
  }

  switch (type.kind) {
    case 'optional':
      return value === null || value === undefined ? null : convert(value, type.type, ctx, where)

    case 'primitive':
      return primitive(value, type.name, fail)

    case 'array':
      if (!Array.isArray(value)) fail(`an array of ${format(type.type)}`)

      return value.map((element, i) => convert(element, type.type, ctx, `${where}[${i}]`))

    case 'record': {
      if (!isObject(value)) fail(`an object of ${format(type.type)}`)

      const record = Object.create(null)

      for (const [key, element] of Object.entries(value)) {
        record[key] = convert(element, type.type, ctx, join(where, key))
      }

      return record
    }
  }

  const declared = ctx.types.get(type.name)

  switch (declared.kind) {
    case 'enum':
      if (!declared.values.includes(value)) fail(format(type, ctx.types))

      return value

    case 'struct':
      if (!isObject(value)) fail(`a ${declared.name}`)

      return fields(value, declared.fields, ctx, where, declared.name)

    case 'variant': {
      if (!isObject(value)) fail(`a ${declared.name}`)

      const branch = declared.branches.find((branch) => branch.value === value[declared.tag])

      if (branch === undefined) {
        const values = declared.branches.map((branch) => `'${branch.value}'`).join(', ')

        throw new Error(
          `Field '${join(where, declared.tag)}' must be one of ${values}, got ${show(value[declared.tag])}`
        )
      }

      const { [declared.tag]: tag, ...rest } = value

      return {
        [declared.tag]: tag,
        ...fields(rest, branch.fields, ctx, where, `${declared.name} '${tag}'`)
      }
    }

    case 'union':
      for (const member of declared.types) {
        try {
          return convert(value, member, ctx, where)
        } catch {}
      }

      return fail(format(type, ctx.types))
  }
}

function fields(value, declared, ctx, where, name) {
  const known = new Map(declared.map((field) => [field.name, field]))

  for (const key of Object.keys(value)) {
    if (!known.has(key)) {
      const names = declared.map((field) => `'${field.name}'`).join(', ')

      throw new Error(`Unknown field '${join(where, key)}' of ${name}, expected ${names || 'none'}`)
    }
  }

  const result = {}

  for (const field of declared) {
    const path = join(where, field.name)

    if (value[field.name] === undefined && field.type.kind !== 'optional') {
      throw new Error(`Missing field '${path}' of type ${format(field.type)}`)
    }

    result[field.name] = convert(value[field.name], field.type, ctx, path)
  }

  return result
}

function primitive(value, name, fail) {
  if (name === 'json') return value

  if (name === 'bool') {
    if (typeof value !== 'boolean') fail('true or false')

    return value
  }

  if (name === 'string') {
    if (typeof value !== 'string') fail('a string')

    return value
  }

  if (name === 'buffer') {
    if (typeof value === 'string') return Buffer.from(value)
    if (!(value instanceof Uint8Array)) fail('bytes, given as a string')

    return value
  }

  if (floats.has(name)) {
    if (typeof value !== 'number') fail('a number')

    return value
  }

  const [min, max] = integers[name]

  if (!Number.isInteger(value) || value < min || value > max) {
    fail(`an integer from ${min} to ${max}`)
  }

  return value
}

// Set the field that `arg` gives on `object`. With `=`, the text is the value
// of a field that holds text, numbers or booleans, and with `:=` it's JSON. A
// value of `@file` is read from the file.
async function set(object, arg, type, ctx) {
  const [, path, operator, given] = arg.match(item)
  const keys = path.split('.')

  let text = given

  if (given.startsWith('@')) text = (await ctx.read(given.slice(1))).toString()
  else if (given.startsWith('\\@')) text = given.slice(1)

  const field = at(type, keys, ctx)

  let value

  if (operator === ':=') {
    value = json(text, `Field '${path}'`)
  } else {
    value = scalar(text, field, ctx)

    if (value === undefined) {
      throw new Error(`Field '${path}' is ${format(field)}, so give it as JSON with ${path}:=`)
    }
  }

  let target = object

  for (const key of keys.slice(0, -1)) {
    if (!isObject(target[key])) target[key] = {}

    target = target[key]
  }

  target[keys[keys.length - 1]] = value
}

// The type of the field at `keys`, or a failure that lists the known fields.
function at(type, keys, ctx) {
  let current = type
  let where = ''

  for (const key of keys) {
    const fields = named(current, ctx)

    if (fields === null) {
      throw new Error(`Field '${where}' is ${format(current)}, which has no fields`)
    }

    where = join(where, key)

    if (fields instanceof Map) {
      if (!fields.has(key)) {
        const names = [...fields.keys()].map((name) => `'${name}'`).join(', ')

        throw new Error(`Unknown field '${where}', expected ${names}`)
      }

      current = fields.get(key)
    } else {
      current = fields
    }
  }

  return current
}

// The fields of a type by name, or the type of every value of a record.
function named(type, ctx) {
  if (type.kind === 'optional') return named(type.type, ctx)
  if (type.kind === 'record') return type.type
  if (type.kind !== 'struct' && type.kind !== 'variant') return null

  const declared = ctx.types.get(type.name)

  if (declared.kind === 'struct') {
    return new Map(declared.fields.map((field) => [field.name, field.type]))
  }

  const fields = new Map([[declared.tag, { kind: 'primitive', name: 'string' }]])

  for (const branch of declared.branches) {
    for (const field of branch.fields) fields.set(field.name, field.type)
  }

  return fields
}

function fielded(type, ctx) {
  return named(type, ctx) !== null
}

// The value of `text` for a field of `type` given with `=`, or `undefined`
// for a type that has to be given as JSON.
function scalar(text, type, ctx) {
  if (type.kind === 'optional') return scalar(text, type.type, ctx)

  if (type.kind === 'primitive') {
    switch (type.name) {
      case 'string':
      case 'buffer':
      case 'json':
        return text
      case 'bool':
        return text === 'true' ? true : text === 'false' ? false : text
      default: {
        const number = Number(text)

        return text.trim() === '' || Number.isNaN(number) ? text : number
      }
    }
  }

  const declared = type.kind === 'union' || type.kind === 'enum' ? ctx.types.get(type.name) : null

  if (declared === null) return undefined

  if (declared.kind === 'enum') return text

  for (const member of declared.types) {
    const value = scalar(text, member, ctx)

    if (value === undefined) continue

    try {
      return convert(value, member, ctx, '')
    } catch {}
  }

  return text
}

// The value of data given whole, which is text for a string, bytes for a
// buffer, and JSON otherwise.
async function whole(arg, type, ctx) {
  const unwrapped = type.kind === 'optional' ? type.type : type

  let content = arg

  if (arg === '-' || arg.startsWith('@')) content = await ctx.read(arg === '-' ? '-' : arg.slice(1))
  else if (arg.startsWith('\\@')) content = arg.slice(1)

  if (isPrimitive(unwrapped, 'buffer')) return Buffer.from(content)

  const text = content.toString()

  if (isPrimitive(unwrapped, 'string')) return text

  return json(text, `The data of '${ctx.name}'`)
}

function json(text, subject) {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${subject} must be JSON, got '${text}'`)
  }
}

// Read a file given on the command line, where `-` is stdin.
exports.read = async function read(file) {
  if (file !== '-') return fs.promises.readFile(file)

  const chunks = []

  for await (const chunk of process.stdin) chunks.push(chunk)

  return Buffer.concat(chunks)
}

// A type as it's written in the declarations that `cable call --list` prints,
// with the declaration of a named type when `types` is given.
function format(type, types = null) {
  switch (type.kind) {
    case 'primitive':
      return type.name
    case 'array':
      return `${format(type.type)}[]`
    case 'record':
      return `{ [key: string]: ${format(type.type)} }`
    case 'optional':
      return `${format(type.type, types)} | null`
  }

  if (types === null) return type.name

  const declared = types.get(type.name)

  switch (declared.kind) {
    case 'enum':
      return declared.values.map((value) => `'${value}'`).join(' | ')
    case 'union':
      return declared.types.map((member) => format(member)).join(' | ')
    case 'struct':
      return object(declared.fields)
    case 'variant':
      return declared.branches
        .map((branch) =>
          object([{ name: declared.tag, literal: `'${branch.value}'` }, ...branch.fields])
        )
        .join(' | ')
  }
}

exports.format = format

function object(fields) {
  const entries = fields.map((field) =>
    field.literal
      ? `${field.name}: ${field.literal}`
      : field.type.kind === 'optional'
        ? `${field.name}?: ${format(field.type.type)}`
        : `${field.name}: ${format(field.type)}`
  )

  return `{ ${entries.join(', ')} }`
}

function words(text) {
  const result = []

  let word = null
  let quote = null

  for (let i = 0; i < text.length; i++) {
    const c = text[i]

    if (quote !== null) {
      if (c === quote) quote = null
      else if (c === '\\' && quote === '"' && i + 1 < text.length) word += text[++i]
      else word += c

      continue
    }

    if (/\s/.test(c)) {
      if (word !== null) result.push(word)

      word = null

      continue
    }

    word ??= ''

    if (c === '"' || c === "'") quote = c
    else if (c === '\\' && i + 1 < text.length) word += text[++i]
    else word += c
  }

  if (quote !== null) throw new Error(`Unterminated ${quote} in '${text}'`)
  if (word !== null) result.push(word)

  return result
}

function join(where, key) {
  return where === '' ? key : `${where}.${key}`
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isPrimitive(type, name) {
  return type.kind === 'primitive' && type.name === name
}

function show(value) {
  if (value === undefined) return 'nothing'
  if (value instanceof Uint8Array) return 'bytes'

  return JSON.stringify(value)
}
