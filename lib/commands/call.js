const readline = require('readline')
const config = require('../config')
const select = require('../select')
const local = require('../local')
const { failure } = require('../output')

// The output of the core goes to stderr, so that stdout holds only replies.
const stdio = ['ignore', 2, 2]

module.exports = async function call(opts = {}) {
  const { base = process.cwd(), core: name, command, data = '' } = opts

  const project = await config(base, { mode: 'call' })

  const core = select.core(project.cores, name)

  if (command !== undefined) parseCommand(command)

  const { ipc, rpc } = await local.start(project, {
    base,
    kind: 'call',
    name: core.name,
    entry: core.entry,
    stdio
  })

  try {
    if (command !== undefined) {
      process.stdout.write(await request(rpc, parseCommand(command), data))
      process.stdout.write('\n')
    } else {
      await repl(rpc)
    }
  } finally {
    await ipc.terminate()
  }
}

// Each line is a command followed by the data to send with it.
async function repl(rpc) {
  const lines = readline.createInterface({ input: process.stdin, terminal: false })

  for await (const line of lines) {
    const match = line.trim().match(/^(\S+)\s?(.*)$/)

    if (match === null) continue

    try {
      const reply = await request(rpc, parseCommand(match[1]), match[2])

      process.stdout.write(reply)
      process.stdout.write('\n')
    } catch (err) {
      failure(err.message)
    }
  }
}

async function request(rpc, command, data) {
  const req = rpc.request(command)

  req.send(data)

  return await req.reply()
}

function parseCommand(command) {
  if (!/^\d+$/.test(command)) throw new Error(`Command must be a number, got '${command}'`)

  return Number(command)
}
