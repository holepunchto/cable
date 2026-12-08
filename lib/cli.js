const path = require('path')
const { styleText } = require('util')
const { title } = require('./targets')

const colors = { ok: 'green', warn: 'yellow', fail: 'red' }

// Log the events of a command with `format`, and resolve once it's done. With
// `stoppable`, the command is given a signal that the first Ctrl+C aborts, and
// a second exits without waiting for it to stop.
exports.run = async function run(command, opts, format, { stoppable = false } = {}) {
  if (!stoppable) {
    for await (const event of command(opts)) format(event)
    return
  }

  const controller = new AbortController()

  const done = (async () => {
    for await (const event of command({ ...opts, signal: controller.signal })) format(event)
  })()

  const onsignal = () => {
    if (controller.signal.aborted) process.exit(1)

    controller.abort()
  }

  process.on('SIGINT', onsignal).on('SIGTERM', onsignal)

  try {
    await done
  } finally {
    process.off('SIGINT', onsignal).off('SIGTERM', onsignal)
  }

  // Connections that apps hold open would otherwise keep the process going.
  if (controller.signal.aborted) process.exit()
}

// What the commands that write to the app yield.
exports.written = function written(event) {
  switch (event.type) {
    case 'init':
      status(`Set up Cable for ${event.targets.map(title).join(', ')} in ${location(event.base)}`)
      break
    case 'create':
      status(`Created ${event.name} in ${location(event.base)}`)
      break
    case 'add':
      status(`Added ${event.targets.map(title).join(', ')} to cable.config.js`)
      break
    case 'identifier':
      status(`Change the identifier ${event.identifier} in cable.config.js before you ship`)
      break
    case 'build':
      status(`Building ${event.core} for ${title(event.target)} into ${location(event.out)}`)
      break
    case 'link':
      status(`Linking resources for ${title(event.target)} into ${location(event.out)}`)
      break
    case 'change':
    case 'step':
      status(event.message)
      break
    case 'remove':
      status(`Removed ${location(event.path)}`)
      break
  }
}

exports.dev = function dev(event) {
  const name = `${event.core} for ${title(event.target)}`

  switch (event.type) {
    case 'serve':
      status(`Serving ${name} on port ${event.port}`)
      break
    case 'watch':
      status(`Watching ${event.files} files`)
      break
    case 'connect':
      status(`${name} connected`)
      break
    case 'update':
      status(`${name} updated`)
      break
    case 'failure':
      failure(`${name}: ${describe(event.error)}`)
      break
    default:
      exports.written(event)
  }
}

exports.running = function running(event) {
  switch (event.type) {
    case 'start':
      status(`Starting ${event.core}`)
      break
    case 'started':
      status(`Started ${event.core}`)
      break
    case 'exit':
      status(`${event.core} exited with code ${event.code}`)
      process.exitCode = event.code
      break
  }
}

// Strings and bytes are printed as they are, and anything else as JSON, each
// on a line of its own.
exports.call = function call(event) {
  switch (event.type) {
    case 'reply': {
      const { value } = event

      process.stdout.write(
        typeof value === 'string' || value instanceof Uint8Array ? value : JSON.stringify(value)
      )
      process.stdout.write('\n')
      break
    }
    case 'failure':
      failure(event.error.message)
      break
  }
}

exports.test = function test(event) {
  if (event.type === 'exit') process.exitCode = event.code
}

exports.doctor = function doctor() {
  let group

  return (event) => {
    if (event.type !== 'check') return

    if (event.target !== group) {
      group = event.target

      console.log(group === null ? 'Project' : title(group))
    }

    console.log(`  ${styleText(colors[event.status], event.status.padEnd(4))}  ${event.message}`)

    if (event.status === 'fail') process.exitCode = 1
  }
}

const languages = { javascript: 'JavaScript', kotlin: 'Kotlin', python: 'Python', swift: 'Swift' }

exports.inspect = function inspect({ files = false } = {}) {
  let first = true

  return (event) => {
    if (event.type !== 'report') return

    if (!first) console.log()

    first = false

    const source = event.files.reduce((size, file) => size + file.size, 0)

    const rows = [
      ['Target', `${event.runtime.target} with a ${languages[event.runtime.language]} harness`],
      ['Hosts', event.hosts.join(', ')],
      ['Bundle', `${bytes(event.size)}, from ${event.files.length} files of ${bytes(source)}`],
      ['Addons', list(event.addons.map((addon) => `${addon.name} ${addon.version}`))],
      ['Assets', list(event.assets)]
    ]

    console.log(`${event.core} for ${title(event.target)}`)

    for (const [name, value] of rows) console.log(`  ${name.padEnd(8)}${value}`)

    if (files) {
      console.log('  Files')

      for (const file of event.files) {
        console.log(`    ${bytes(file.size).padStart(9)}  ${file.path}`)
      }
    }
  }
}

// The commands to run next, such as after setting up an app.
exports.next = function next(commands) {
  console.log(`\n${commands.map((command) => `  ${command}`).join('\n')}\n`)
}

exports.failure = failure

function status(message) {
  console.log(styleText('dim', message))
}

function failure(message) {
  console.error(styleText('red', `\n${message}\n`))
}

// Paths are shown as they would be typed from where the command was run.
function location(file) {
  return path.relative(process.cwd(), file) || '.'
}

exports.location = location

// The stack of an error from Cable itself would only point into Cable, while
// that of a report from a core points into the core.
function describe(error) {
  return error instanceof Error ? error.message : error.stack || error.message
}

function list(items) {
  return items.length > 0 ? items.join(', ') : 'None'
}

function bytes(n) {
  return n < 1000 ? `${n} B` : `${(n / 1000).toFixed(1)} kB`
}
