const config = require('../config')
const select = require('../select')
const local = require('../local')
const schemas = require('../schema')

// Send the core a request for `command`, or one for each line of `input`, as a
// command followed by its data, and yield the replies. A line that fails yields
// a failure, and the rest are still sent.
module.exports = async function* call(opts = {}) {
  const { base = process.cwd(), core: name, command, data = '', input = null, stdio } = opts

  if (command === undefined && input === null) throw new Error('call requires a command or input')

  const project = await config(base, { mode: 'call' })

  const core = select.core(project.cores, name)
  const client = core.rpc.name === 'bare-rpc' ? numbered : named(core.rpc.options)

  if (command !== undefined) client.parse(command)

  const { ipc, rpc } = await local.start(project, {
    base,
    kind: 'call',
    name: core.name,
    entry: core.entry,
    rpc: core.rpc,
    stdio
  })

  try {
    if (command !== undefined) {
      yield* replies(client.request(rpc, client.parse(command), data))
    } else {
      yield* lines(client, rpc, input)
    }
  } finally {
    await ipc.terminate()
  }
}

async function* lines(client, rpc, input) {
  for await (const line of input) {
    const match = line.trim().match(/^(\S+)\s?(.*)$/)

    if (match === null) continue

    try {
      yield* replies(client.request(rpc, client.parse(match[1]), match[2]))
    } catch (err) {
      yield { type: 'failure', error: err }
    }
  }
}

async function* replies(values) {
  for await (const value of values) yield { type: 'reply', value }
}

// With `bare-rpc`, commands are numbers and their data is bytes.
const numbered = {
  parse(command) {
    if (!/^\d+$/.test(command)) throw new Error(`Command must be a number, got '${command}'`)

    return Number(command)
  },

  async *request(rpc, command, data) {
    const req = rpc.request(command)

    req.send(data)

    yield await req.reply()
  }
}

// With `bare-rpc-schema`, commands are named in the schema and their data is
// JSON, unless it's a string or bytes.
function named({ schema, server }) {
  const { serves } = schemas.commands(schema, server)
  const commands = new Map(serves.map((command) => [command.name, command]))

  return {
    parse(name) {
      const command = commands.get(name)

      if (command === undefined) {
        const names = [...commands.keys()].map((name) => `'${name}'`).join(', ')

        throw new Error(`Unknown command '${name}', expected one of ${names}`)
      }

      if (command.request?.stream) {
        throw new Error(`Command '${name}' streams its request, which cable call cannot send`)
      }

      return command
    },

    async *request(rpc, command, data) {
      const sent = command.kind === 'event' ? command.data : command.request?.type
      const args = sent ? [parse(command, sent, data)] : []

      if (command.kind === 'event') {
        rpc[command.method](...args)
        return
      }

      const { response } = command

      if (response === null) {
        await rpc[command.method](...args)
      } else if (response.stream) {
        yield* rpc[command.method](...args)
      } else {
        yield await rpc[command.method](...args)
      }
    }
  }
}

function parse(command, type, data) {
  if (isPrimitive(type, 'string')) return data
  if (isPrimitive(type, 'buffer')) return Buffer.from(data)

  try {
    return JSON.parse(data)
  } catch {
    throw new Error(`Data of command '${command.name}' must be JSON, got '${data}'`)
  }
}

function isPrimitive(type, name) {
  return type.kind === 'primitive' && type.name === name
}
