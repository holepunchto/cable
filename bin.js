#!/usr/bin/env node
const { command, arg, rest, flag, summary, bail } = require('paparam')
const pkg = require('./package')

const init = command(
  'init',
  summary('Set up Cable in an existing app'),
  flag('--target|-t <name>', 'A target to build for (default: those of the app)').multiple(),
  flag(
    '--identifier <id>',
    'The identifier of the app, which names its Kotlin package (default: that of the app)'
  ),
  ({ flags }) => {
    require('./lib/commands/init')({ targets: flags.target, identifier: flags.identifier })
  }
)

const create = command(
  'create',
  summary('Create a core of its own, to share between apps'),
  arg('<dir>', 'The directory to create the core in'),
  flag('--name <name>', 'The name of the core (default: the name of the directory)'),
  flag('--target|-t <name>', 'A target to build for (default: node)').multiple(),
  flag('--identifier <id>', 'The identifier of the core, which names its Kotlin package'),
  ({ args, flags }) => {
    const { name, target, identifier } = flags

    require('./lib/commands/create')({ dir: args.dir, name, targets: target, identifier })
  }
)

const add = command(
  'add',
  summary('Add targets to build for'),
  rest('<target...>', 'The targets to add'),
  flag(
    '--identifier <id>',
    'The identifier of the app, which names its Kotlin package (default: that of the app)'
  ),
  async ({ rest, flags }) => {
    if (!rest || rest.length === 0) throw new Error('add requires a target')

    await require('./lib/commands/add')({ targets: rest, identifier: flags.identifier })
  }
)

const build = command(
  'build',
  summary('Build the cores of the app for every target'),
  flag('--target|-t <name>', 'Only build for this target').multiple(),
  async ({ flags }) => {
    await require('./lib/commands/build')({ targets: flags.target })
  }
)

const dev = command(
  'dev',
  summary('Build the cores for development and refresh them as their files change'),
  flag('--target|-t <name>', 'Only build for this target').multiple(),
  flag('--port <port>', 'The first port to serve updates on (default: 9300)'),
  async ({ flags }) => {
    const { target, port } = flags

    await require('./lib/commands/dev')({
      targets: target,
      port: port ? Number(port) : undefined
    })
  }
)

const run = command(
  'run',
  summary('Run a core on this machine and print what it prints'),
  flag('--core|-c <name>', 'The core to run (default: the only one)'),
  async ({ flags }) => {
    await require('./lib/commands/run')({ core: flags.core })
  }
)

const call = command(
  'call',
  summary('Run a core and send it RPC requests'),
  arg('[command]', 'The command to request (default: read requests from stdin)'),
  arg('[data]', 'The data to send with the request'),
  flag('--core|-c <name>', 'The core to call (default: the only one)'),
  async ({ args, flags }) => {
    const { command, data } = args

    await require('./lib/commands/call')({ core: flags.core, command, data })
  }
)

const test = command(
  'test',
  summary('Run the tests of the app in Bare on this machine'),
  arg('[entry]', 'The entry point of the tests (default: test)'),
  flag('--engine <name>', 'Lower the tests as for this engine (default: v8)'),
  async ({ args, flags }) => {
    await require('./lib/commands/test')({ entry: args.entry, engine: flags.engine })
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

    await require('./lib/commands/inspect')({ targets: target, cores: core, files, json })
  }
)

const doctor = command(
  'doctor',
  summary('Check what the app and this machine are missing'),
  async () => {
    await require('./lib/commands/doctor')()
  }
)

const clean = command('clean', summary('Remove what Cable has written'), async () => {
  await require('./lib/commands/clean')()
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

function onbail({ reason, flag, arg, err }) {
  process.exitCode = 1

  if (err) return console.error(`cable: ${err.message}`)

  const subject = flag ? flag.name : arg ? arg.value : null

  console.error(subject ? `cable: ${reason}: ${subject}` : `cable: ${reason}`)
}

cmd.parse()
