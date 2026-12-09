#!/usr/bin/env node
const { command, arg, rest, flag, summary, bail } = require('paparam')
const pkg = require('./package')
const cli = require('./lib/cli')

const init = command(
  'init',
  summary('Set up Cable in an existing app'),
  flag('--target|-t <name>', 'A target to build for (default: those of the app)').multiple(),
  flag(
    '--identifier <id>',
    'The identifier of the app, which names its Kotlin package (default: that of the app)'
  ),
  flag('--schema', 'Declare the RPC of the core in a bare-rpc-schema schema'),
  async ({ flags }) => {
    const { target, identifier, schema } = flags

    await cli.run(
      require('./lib/commands/init'),
      { targets: target, identifier, schema },
      cli.written
    )

    cli.next(['npm install', 'npx cable build'])
  }
)

const create = command(
  'create',
  summary('Create a core of its own, to share between apps'),
  arg('<dir>', 'The directory to create the core in'),
  flag('--name <name>', 'The name of the core (default: the name of the directory)'),
  flag('--target|-t <name>', 'A target to build for (default: node)').multiple(),
  flag('--identifier <id>', 'The identifier of the core, which names its Kotlin package'),
  flag('--schema', 'Declare the RPC of the core in a bare-rpc-schema schema'),
  async ({ args, flags }) => {
    const { name, target, identifier, schema } = flags

    let base = null

    await cli.run(
      require('./lib/commands/create'),
      { dir: args.dir, name, targets: target, identifier, schema },
      (event) => {
        if (event.type === 'create') base = event.base

        cli.written(event)
      }
    )

    cli.next([`cd ${cli.location(base)}`, 'npm install', 'npx cable build'])
  }
)

const add = command(
  'add',
  summary('Add targets to build for'),
  rest('<target...>', 'The targets to add').interspersed(),
  flag(
    '--identifier <id>',
    'The identifier of the app, which names its Kotlin package (default: that of the app)'
  ),
  async ({ rest, flags }) => {
    if (!rest || rest.length === 0) throw new Error('add requires a target')

    await cli.run(
      require('./lib/commands/add'),
      { targets: rest, identifier: flags.identifier },
      cli.written
    )
  }
)

const build = command(
  'build',
  summary('Build the cores of the app for every target'),
  flag('--target|-t <name>', 'Only build for this target').multiple(),
  async ({ flags }) => {
    await cli.run(require('./lib/commands/build'), { targets: flags.target }, cli.written)
  }
)

const dev = command(
  'dev',
  summary('Build the cores for development and refresh them as their files change'),
  flag('--target|-t <name>', 'Only build for this target').multiple(),
  flag('--port <port>', 'The first port to serve updates on (default: 9300)'),
  async ({ flags }) => {
    const { target, port } = flags

    await cli.run(
      require('./lib/commands/dev'),
      { targets: target, port: port === undefined ? undefined : Number(port) },
      cli.dev,
      { stoppable: true }
    )
  }
)

const run = command(
  'run',
  summary('Run a core on this machine and print what it prints'),
  flag('--core|-c <name>', 'The core to run (default: the only one)'),
  async ({ flags }) => {
    await cli.run(require('./lib/commands/run'), { core: flags.core }, cli.running, {
      stoppable: true
    })
  }
)

const call = command(
  'call',
  summary('Run a core and send it RPC requests'),
  arg(
    '[command]',
    'The command to request, by number or by name in the schema (default: read requests from stdin)'
  ),
  rest(
    '[data...]',
    'The data to send with the request, as name=value or name:=json fields, JSON, @file or - for stdin'
  ).interspersed(),
  flag('--core|-c <name>', 'The core to call (default: the only one)'),
  flag('--list|-l', 'List the commands and types of the schema of the core'),
  flag('--wait|-w', 'Keep showing what the core sends after the replies, until Ctrl+C'),
  async ({ args, rest, flags }) => {
    const { command } = args
    const { core, list, wait } = flags

    if (list) {
      await cli.run(require('./lib/commands/call'), { core, list }, cli.schema)
      return
    }

    const input = command === undefined ? lines(process.stdin) : null

    // The output of the core goes to stderr, so that stdout holds only replies.
    await cli.run(
      require('./lib/commands/call'),
      { core, command, args: rest || [], input, wait, stdio: ['ignore', 2, 2] },
      cli.call,
      { stoppable: true }
    )
  }
)

const test = command(
  'test',
  summary('Run the tests of the app in Bare on this machine'),
  arg('[entry]', 'The entry point of the tests (default: test)'),
  flag('--engine <name>', 'Lower the tests as for this engine (default: v8)'),
  async ({ args, flags }) => {
    await cli.run(
      require('./lib/commands/test'),
      { entry: args.entry, engine: flags.engine },
      cli.test
    )
  }
)

const inspect = command(
  'inspect',
  summary('Show what the bundle of each core holds'),
  flag('--target|-t <name>', 'Only inspect the cores for this target').multiple(),
  flag('--core|-c <name>', 'Only inspect this core').multiple(),
  flag('--files', 'List every file of the bundle'),
  flag('--json', 'Print the reports as JSON'),
  async ({ flags }) => {
    const { target, core, files, json } = flags

    const reports = []

    await cli.run(
      require('./lib/commands/inspect'),
      { targets: target, cores: core },
      json ? ({ type, ...report }) => reports.push(report) : cli.inspect({ files })
    )

    if (json) console.log(JSON.stringify(reports, null, 2))
  }
)

const doctor = command(
  'doctor',
  summary('Check what the app and this machine are missing'),
  async () => {
    await cli.run(require('./lib/commands/doctor'), {}, cli.doctor())
  }
)

const clean = command('clean', summary('Remove what Cable has written'), async () => {
  await cli.run(require('./lib/commands/clean'), {}, cli.written)
})

const cmd = command(
  pkg.name,
  summary(pkg.description),
  flag('--version|-v', 'Print the current version'),
  create,
  init,
  add,
  dev,
  run,
  call,
  build,
  test,
  inspect,
  doctor,
  clean,
  bail(onbail),
  ({ flags }) => {
    if (flags.version) return console.log(`v${pkg.version}`)

    console.log(cmd.help())
  }
)

// The lines of `stream`, read only once they're asked for, as lines that are
// read before then would be lost.
async function* lines(stream) {
  yield* require('readline').createInterface({ input: stream, terminal: false })
}

function onbail({ reason, flag, arg, err }) {
  process.exitCode = 1

  if (err) return console.error(`cable: ${err.message}`)

  const subject = flag ? flag.name : arg ? arg.value : null

  console.error(subject ? `cable: ${reason}: ${subject}` : `cable: ${reason}`)
}

cmd.parse()
