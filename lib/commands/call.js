const config = require('../config')
const select = require('../select')
const local = require('../local')
const schemas = require('../schema')
const channel = require('../channel')
const data = require('../data')

// Send the core a request for `command`, or one for each line of `input`, as a
// command followed by its data, and yield the replies along with what the core
// sends. A line that fails yields a failure, and the rest are still sent.
module.exports = async function* call(opts = {}) {
  const {
    base = process.cwd(),
    core: name,
    command,
    args = [],
    input = null,
    list = false,
    wait = false,
    signal = null,
    read = data.read,
    stdio
  } = opts

  const project = await config(base, { mode: 'call' })

  const core = select.core(project.cores, name)
  const client = core.rpc.name === 'bare-rpc' ? numbered() : named(core.rpc.options)

  if (list) {
    yield client.describe(core.name)
    return
  }

  if (command === undefined && input === null && !wait) {
    throw new Error('call requires a command, input or wait')
  }

  // A mistake in the request fails before the core is started.
  const request =
    command === undefined
      ? null
      : await client.prepare(command, 'data' in opts ? { value: opts.data } : { args, read })

  const events = channel()

  const { ipc, rpc } = await local.start(project, {
    base,
    kind: 'call',
    name: core.name,
    entry: core.entry,
    rpc: core.rpc,
    handlers: client.handlers((event) => events.push(event)),
    stdio
  })

  local.exited(ipc).then(events.close, (err) => {
    events.push({ type: 'failure', error: err })
    events.close()
  })

  const stop = () => events.close()

  if (signal !== null) signal.addEventListener('abort', stop, { once: true })

  let failure = null

  const sending = async () => {
    try {
      if (request !== null) {
        for await (const value of client.request(rpc, request)) {
          events.push({ type: 'reply', value })
        }
      } else if (input !== null) {
        for await (const line of input) await send(client, rpc, line, events)
      }
    } catch (err) {
      failure = err
    }

    if (failure !== null || !wait) events.close()
  }

  sending()

  try {
    if (signal === null || !signal.aborted) yield* events

    if (failure !== null) throw failure
  } finally {
    if (signal !== null) signal.removeEventListener('abort', stop)

    events.close()

    await ipc.terminate()
  }
}

// Send the request of a line of input, yielding a failure in place of what
// it would yield if it fails.
async function send(client, rpc, line, events) {
  const match = line.trim().match(/^(\S+)\s*(.*)$/)

  if (match === null) return

  try {
    const request = await client.prepare(match[1], { line: match[2] })

    for await (const value of client.request(rpc, request)) {
      events.push({ type: 'reply', value })
    }
  } catch (err) {
    events.push({ type: 'failure', error: err })
  }
}

// With `bare-rpc`, commands are numbers and their data is bytes.
function numbered() {
  return {
    describe(core) {
      throw new Error(
        `Core '${core}' has no schema, so its commands are numbers that cable call cannot list`
      )
    },

    async prepare(command, { value, args, read, line }) {
      if (!/^\d+$/.test(command)) throw new Error(`Command must be a number, got '${command}'`)

      if (value !== undefined) return { command: Number(command), data: value }

      if (line !== undefined) {
        args = line === '' ? [] : [line]
        read = refuseStdin
      }

      if (args.length > 1) {
        throw new Error(`Command ${command} takes its data as one argument, so quote it`)
      }

      return { command: Number(command), data: await raw(args[0], read) }
    },

    async *request(rpc, { command, data }) {
      const req = rpc.request(command)

      req.send(data)

      yield await req.reply()
    },

    // Everything the core sends is shown before the router, which has no
    // handlers, refuses it.
    handlers(push) {
      return (router) => {
        const route = router.route.bind(router)

        router.route = (req) => {
          push({
            type: 'receive',
            kind: 'id' in req ? 'request' : 'event',
            command: req.command,
            value: req.data
          })

          return route(req)
        }
      }
    }
  }
}

// With `bare-rpc-schema`, commands are named in the schema and their data is
// given as fields or JSON, unless it's a string or bytes.
function named({ schema, client, server }) {
  const resolved = schema.toJSON()
  const types = data.types(resolved)
  const { serves } = schemas.commands(schema, server)
  const { serves: sends } = schemas.commands(schema, client)

  const commands = new Map()

  for (const command of serves) {
    commands.set(command.name, command)
    commands.set(command.method, command)
  }

  return {
    describe(core) {
      return { type: 'schema', core, serves, sends, types: resolved.types }
    },

    async prepare(name, { value, args, read, line }) {
      const command = commands.get(name)

      if (command === undefined) {
        const names = serves.map((command) => `'${command.name}'`).join(', ')

        throw new Error(`Unknown command '${name}', expected one of ${names}`)
      }

      if (command.request?.stream) {
        throw new Error(`Command '${name}' streams its request, which cable call cannot send`)
      }

      const type = command.kind === 'event' ? command.data : (command.request?.type ?? null)

      if (value !== undefined) return { command, data: value }

      if (line !== undefined) {
        args = data.split(line, type, types)
        read = refuseStdin
      }

      return {
        command,
        data: await data.parse(args, type, { types, name: command.name, read })
      }
    },

    async *request(rpc, { command, data }) {
      const args = data === undefined ? [] : [data]

      if (command.kind === 'event') {
        invoke(rpc, command, args)
        return
      }

      const { response } = command

      if (response === null) {
        await invoke(rpc, command, args)
      } else if (response.stream) {
        yield* invoke(rpc, command, args)
      } else {
        yield await invoke(rpc, command, args)
      }
    },

    // What the core sends is shown, and its requests refused, as there's no
    // app to answer them.
    handlers(push) {
      const handlers = {}

      for (const command of sends) {
        const takes = command.kind === 'event' ? command.data : command.request

        const level = command.path
          .slice(0, -1)
          .reduce((level, namespace) => (level[namespace] ??= {}), handlers)

        level[command.path.at(-1)] = (...args) => {
          const streamed = command.kind === 'request' && command.request?.stream

          push({
            type: 'receive',
            kind: command.kind,
            command: command.name,
            value: takes === null || streamed ? undefined : args[0]
          })

          if (command.kind === 'request') {
            const err = new Error(`cable call does not answer '${command.name}'`)

            err.code = 'UNKNOWN_COMMAND'

            throw err
          }
        }
      }

      return handlers
    }
  }
}

function invoke(rpc, command, args) {
  const target = command.path.slice(0, -1).reduce((level, namespace) => level[namespace], rpc)

  return target[command.path.at(-1)](...args)
}

// The data given whole for a core without a schema, which is sent as it is.
function raw(arg, read) {
  if (arg === undefined) return ''
  if (arg === '-' || arg.startsWith('@')) return read(arg === '-' ? '-' : arg.slice(1))
  if (arg.startsWith('\\@')) return arg.slice(1)

  return arg
}

// Stdin holds the lines themselves, so data can't also be read from it.
function refuseStdin(file) {
  if (file === '-') throw new Error('Data cannot be read from stdin while it holds requests')

  return data.read(file)
}
