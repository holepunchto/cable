const fs = require('fs')
const os = require('os')
const { spawn, spawnSync } = require('child_process')
const path = require('path')
const { pathToFileURL } = require('url')
const test = require('brittle')
const build = events(require('./lib/commands/build'))
const init = events(require('./lib/commands/init'))
const create = events(require('./lib/commands/create'))
const add = events(require('./lib/commands/add'))
const clean = events(require('./lib/commands/clean'))
const run = require('./lib/commands/run')
const call = require('./lib/commands/call')

const fixtures = path.join(__dirname, 'test/fixtures')

test('build stows every core for every target and links their resources', async (t) => {
  const base = await fixture(t, 'app')

  await build({ base })

  for (const file of [
    'out/node/cores/core/package.json',
    'out/node/cores/push/package.json',
    'out/ios/cores/core/Package.swift',
    'out/ios/cores/push/Package.swift',
    'out/ios/CableResources/Package.swift'
  ]) {
    t.ok(fs.existsSync(path.join(base, file)), file)
  }
})

test('build obfuscates the cores only when told to', async (t) => {
  const plain = await fixture(t, 'app')
  const obfuscated = await fixture(t, 'obfuscated')

  await build({ base: plain, targets: ['node'] })
  await build({ base: obfuscated })

  const read = (base) =>
    fs.readFileSync(path.join(base, 'out/node/cores/core/index.bundle'), 'latin1')

  t.absent(read(obfuscated).includes('cableMarker'))
  t.ok(read(plain).includes('cableMarker'))
})

test('build names a single core after its package', async (t) => {
  const base = await fixture(t, 'package')

  await build({ base })

  t.ok(fs.existsSync(path.join(base, 'out/node/cores/my-core/package.json')))
})

async function fixture(t, name) {
  const base = path.join(fixtures, name)

  await fs.promises.rm(path.join(base, 'out'), { recursive: true, force: true })

  return base
}

test('init sets up a React Native app with the identifier of its Android project', async (t) => {
  const base = await tmp(t, {
    'package.json': JSON.stringify({ name: 'my-app', dependencies: { 'react-native': '^0.80.0' } }),
    'android/app/build.gradle': 'android {\n  namespace "com.example.myapp"\n}\n',
    'ios/MyApp.xcodeproj/project.pbxproj': 'SDKROOT = iphoneos;\n'
  })

  await init({ base })
  await build({ base })

  const pkg = JSON.parse(read(base, 'package.json'))

  t.is(pkg.dependencies['react-native'], '^0.80.0')
  t.is(pkg.dependencies.core, 'file:cable/react-native/cores/core')
  t.ok(pkg.dependencies['react-native-bare-kit'])
  t.ok(fs.existsSync(path.join(base, 'cable/react-native/cores/core/package.json')))
  t.ok(
    read(base, 'cable/react-native/android/cable-resources/build.gradle').includes(
      'namespace = "com.example.myapp.cable"'
    )
  )
  t.absent(fs.existsSync(path.join(base, 'cable/ios')))
})

test('init sets up an Expo app and lists the config plugin in app.json', async (t) => {
  const base = await tmp(t, {
    'package.json': JSON.stringify({
      name: 'my-app',
      dependencies: { expo: '^58.0.0', 'react-native': '^0.80.0' }
    }),
    'app.json': JSON.stringify({
      expo: { name: 'my-app', android: { package: 'com.example.myapp' } }
    })
  })

  await init({ base })

  t.ok(
    read(base, 'cable.config.js').includes(
      "expo: { out: 'cable/expo', options: { identifier: 'com.example.myapp' } }"
    )
  )

  await build({ base })

  t.alike(JSON.parse(read(base, 'app.json')).expo.plugins, ['expo-cable'])
  t.is(JSON.parse(read(base, 'package.json')).dependencies.core, 'file:cable/expo/cores/core')
  t.ok(read(base, 'cable/expo/ios/Package.swift').includes('.package(path: "CableResources")'))
  t.ok(read(base, 'cable/expo/android/include.gradle').includes("include ':cable:cable-resources'"))

  const doctor = cable(['doctor'], base).stdout

  t.ok(doctor.includes('The Expo config lists the expo-cable plugin'))
  t.ok(doctor.includes('Install expo-cable'))
})

test('init sets up native iOS and Android apps side by side', async (t) => {
  const base = await tmp(t, {
    'MyApp.xcodeproj/project.pbxproj': 'SDKROOT = iphoneos;\n',
    'app/build.gradle.kts':
      'plugins {\n  alias(libs.plugins.android.application)\n}\n\nandroid {\n  namespace = "com.example.native"\n}\n'
  })

  await init({ base })
  await build({ base })

  t.ok(fs.existsSync(path.join(base, 'cable/ios/cores/core/Package.swift')))
  t.ok(
    read(base, 'cable/android/cores/core/build.gradle').includes('com.example.native.cable.core')
  )
})

test('init leaves an app that is already set up alone', async (t) => {
  const base = await tmp(t, { 'package.json': '{}', 'cable.config.js': '// Mine\n' })

  await t.exception(init({ base }), /cable\.config\.js already exists/)
  t.is(read(base, 'cable.config.js'), '// Mine\n')
  t.is(read(base, 'package.json'), '{}')
})

test('create makes a core of its own that builds', async (t) => {
  const base = path.join(await tmp(t), 'shared-core')

  await create({ dir: base, targets: ['node', 'python'] })
  await build({ base })

  t.ok(fs.existsSync(path.join(base, 'cable/node/cores/shared-core/package.json')))
  t.ok(
    read(base, 'cable/python/cores/shared-core/pyproject.toml').includes(
      'name = "cable-shared-core"'
    )
  )
  t.absent(JSON.parse(read(base, 'package.json')).dependencies?.['shared-core'])
})

test('create --schema makes a core whose commands are declared in a schema', async (t) => {
  const base = path.join(await tmp(t), 'typed-core')

  await create({ dir: base, schema: true })
  await build({ base })

  const called = cable(['call', 'echo', 'Hello'], base)

  t.is(called.status, 0)
  t.is(called.stdout, 'Hello\n')
})

test('init --schema sets the schema on the core of the app', async (t) => {
  const base = await tmp(t, { 'package.json': JSON.stringify({ name: 'my-app' }) })

  await init({ base, targets: ['node'], schema: true })

  t.ok(
    read(base, 'cable.config.js').includes("core: { entry: './core.js', schema: './schema.js' }")
  )
  t.is(cable(['call', 'echo', 'Hello'], base).stdout, 'Hello\n')
})

test('init writes ES modules for a package that makes .js files ES modules', async (t) => {
  const base = await tmp(t, { 'package.json': JSON.stringify({ name: 'my-app', type: 'module' }) })

  await init({ base, targets: ['node'], schema: true })

  t.ok(read(base, 'cable.config.js').startsWith('export default {'))
  t.is(cable(['call', 'echo', 'Hello'], base).stdout, 'Hello\n')
})

test('add inserts targets into the config as it is written', async (t) => {
  const base = await tmp(t, {
    'package.json': JSON.stringify({ name: 'my-core' }),
    'index.js': 'module.exports = function start() {}\n',
    'cable.config.js': 'module.exports = {\n  // Mine\n  targets: {}\n}\n'
  })

  await add({ base, targets: ['node'] })
  await add({ base, targets: ['android'], identifier: 'com.example.core' })
  await build({ base })

  t.ok(read(base, 'cable.config.js').includes('// Mine'))
  t.ok(fs.existsSync(path.join(base, 'cable/node/cores/my-core/package.json')))
  t.ok(
    read(base, 'cable/android/cores/my-core/build.gradle').includes(
      'com.example.core.cable.my_core'
    )
  )
  await t.exception(add({ base, targets: ['node'] }), /already set/)
})

test('build keeps the cores in package.json in step with the config', async (t) => {
  const base = await tmp(t, {
    'package.json': JSON.stringify({
      name: 'my-app',
      dependencies: { express: '^5.0.0', old: 'file:cable/node/old' }
    }),
    'core.js': 'module.exports = function start() {}\n',
    'cable.config.js': `module.exports = {
      cores: { core: './core.js' },
      targets: { node: { out: 'cable/node' } }
    }`
  })

  await build({ base })

  t.alike(JSON.parse(read(base, 'package.json')).dependencies, {
    core: 'file:cable/node/cores/core',
    express: '^5.0.0'
  })

  await fs.promises.writeFile(
    path.join(base, 'cable.config.js'),
    "module.exports = { cores: { express: './core.js' }, targets: { node: { out: 'cable/node' } } }"
  )

  await t.exception(build({ base }), /package.json already depends on 'express'/)
})

test('build applies the Gradle scripts of the cores in the build of an Android app once', async (t) => {
  const base = await tmp(t, {
    'settings.gradle.kts': 'include(":app")',
    'app/build.gradle': 'plugins {\n  id "com.android.application"\n}\n',
    'core.js': 'module.exports = function start() {}\n',
    'cable.config.js': `module.exports = {
      cores: { core: './core.js' },
      targets: { android: { out: 'cable/android', options: { identifier: 'com.example.app' } } }
    }`
  })

  await build({ base })
  await build({ base })

  t.is(
    read(base, 'settings.gradle.kts'),
    'include(":app")\n\napply(from = "cable/android/include.gradle")\n'
  )
  t.is(
    read(base, 'app/build.gradle'),
    'plugins {\n  id "com.android.application"\n}\n\napply from: \'../cable/android/dependencies.gradle\'\n'
  )

  const include = read(base, 'cable/android/include.gradle')

  t.ok(
    include.includes(
      "project(':cable:core').projectDir = new File(settingsDir, 'cable/android/cores/core')"
    )
  )
  t.ok(include.includes("include ':cable:cable-resources'"))
  t.ok(
    read(base, 'cable/android/dependencies.gradle').includes(
      "implementation project(':cable:core')"
    )
  )
})

test('build asks for the Swift package of the cores until the Xcode project adds it', async (t) => {
  const base = await tmp(t, {
    'MyApp.xcodeproj/project.pbxproj': 'SDKROOT = iphoneos;\n',
    'a.js': 'module.exports = function start() {}\n',
    'b.js': 'module.exports = function start() {}\n',
    'cable.config.js': `module.exports = {
      cores: { 'core-a': './a.js', 'core-b': './b.js' },
      targets: { ios: { out: 'cable/ios' } }
    }`
  })

  t.ok(cable(['build'], base).stdout.includes('Add the local package in cable/ios'))

  t.is(
    read(base, 'cable/ios/Sources/Cable/Cable.swift'),
    '@_exported import CoreA\n@_exported import CoreB\n@_exported import CableResources\n'
  )
  t.ok(read(base, 'cable/ios/Package.swift').includes('.product(name: "CoreA", package: "core-a")'))

  await fs.promises.appendFile(
    path.join(base, 'MyApp.xcodeproj/project.pbxproj'),
    'relativePath = cable/ios;\n'
  )

  t.absent(cable(['build'], base).stdout.includes('Add the local package'))
})

test('build keeps the cores apart from what Cable writes next to them', async (t) => {
  const base = await tmp(t, {
    'core.js': 'module.exports = function start() {}\n',
    'cable.config.js': `module.exports = {
      cores: { sources: './core.js' },
      targets: { ios: { out: 'cable/ios' } }
    }`
  })

  await build({ base })

  t.ok(fs.existsSync(path.join(base, 'cable/ios/cores/sources/Package.swift')))
  t.is(
    read(base, 'cable/ios/Sources/Cable/Cable.swift'),
    '@_exported import Sources\n@_exported import CableResources\n'
  )
})

test('build refuses a core named as Cable names what it writes', async (t) => {
  const base = await tmp(t, {
    'core.js': 'module.exports = function start() {}\n',
    'cable.config.js': `module.exports = {
      cores: { 'cable-resources': './core.js' },
      targets: { ios: { out: 'cable/ios' } }
    }`
  })

  await t.exception(build({ base }), /Core name 'cable-resources' is taken by Cable/)
})

test('clean removes what Cable wrote and nothing else', async (t) => {
  const base = await tmp(t, {
    'package.json': JSON.stringify({ name: 'my-app' }),
    'core.js': 'module.exports = function start() {}\n',
    'cable.config.js': `module.exports = {
      cores: { core: './core.js' },
      targets: {
        ios: { out: 'cable/ios' },
        'react-native': { out: 'cable/react-native', options: { identifier: 'com.example.app' } }
      }
    }`
  })

  await build({ base })

  await fs.promises.writeFile(path.join(base, 'cable/ios/mine.txt'), 'Mine\n')
  await fs.promises.mkdir(path.join(base, '.cache/cable/inspect'), { recursive: true })
  await fs.promises.mkdir(path.join(base, '.cache/other'), { recursive: true })

  await clean({ base })

  t.absent(fs.existsSync(path.join(base, 'cable/ios/cores')))
  t.absent(fs.existsSync(path.join(base, 'cable/ios/Package.swift')))
  t.absent(fs.existsSync(path.join(base, 'cable/ios/Sources')))
  t.absent(fs.existsSync(path.join(base, 'cable/react-native')))
  t.absent(fs.existsSync(path.join(base, '.cache/cable')))
  t.ok(fs.existsSync(path.join(base, '.cache/other')), 'the caches of other tools are left alone')
  t.ok(fs.existsSync(path.join(base, 'cable/ios/mine.txt')))
  t.ok(fs.existsSync(path.join(base, 'core.js')))
})

test('inspect reports the files and addons of each core for each target', (t) => {
  const { status, stdout } = cable(
    ['inspect', '--json', '--core', 'core'],
    path.join(fixtures, 'app')
  )

  t.is(status, 0)

  const reports = JSON.parse(stdout)
  const node = reports.find((report) => report.target === 'node')
  const ios = reports.find((report) => report.target === 'ios')

  t.is(reports.length, 2)
  t.ok(node.files.some((file) => file.path === 'core.js'))
  t.ok(node.addons.some((addon) => addon.name === 'bare-signals'))
  t.absent(ios.addons.some((addon) => addon.name === 'bare-signals'))
  t.alike(ios.hosts, ['ios-arm64', 'ios-arm64-simulator', 'ios-x64-simulator'])
})

test(
  'build keeps what it builds out of git, so a development build changes nothing in it',
  { timeout: 60000 },
  async (t) => {
    const base = await devApp(t, 'module.exports = function start() {}\n')

    git(base, 'init', '-q')

    t.is(cable(['build'], base).status, 0)

    const kept = git(base, 'status', '--porcelain', '--untracked-files=all', 'cable')

    t.ok(kept.includes('cable/node/cores/core/package.json'))
    t.absent(kept.includes('index.bundle'))

    await dev(t, base)

    t.is(git(base, 'status', '--porcelain', '--untracked-files=all', 'cable'), kept)
  }
)

test('doctor tells when what build builds is missing, as in a fresh clone', async (t) => {
  const base = await devApp(t, 'module.exports = function start() {}\n')

  git(base, 'init', '-q')

  t.is(cable(['build'], base).status, 0)
  t.is(cable(['doctor'], base).status, 0)

  git(base, 'clean', '-fdXq', 'cable')

  const doctor = cable(['doctor'], base)

  t.is(doctor.status, 1)
  t.ok(
    doctor.stdout.includes(
      `${path.join('cable', 'node', 'cores', 'core', 'index.bundle')} is missing, so run cable build`
    )
  )
})

test(
  'doctor flags a development build until a build replaces it',
  { timeout: 60000 },
  async (t) => {
    const base = await devApp(t, 'module.exports = function start() {}\n')

    await dev(t, base)

    const flagged = cable(['doctor'], base)

    t.is(flagged.status, 1)
    t.ok(flagged.stdout.includes(`${path.join('cable', 'node')} holds a development build`))

    t.is(cable(['build'], base).status, 0)
    t.is(cable(['doctor'], base).status, 0)
  }
)

test('doctor fails when a core cannot find what it imports', async (t) => {
  const base = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cable-'))

  t.teardown(() => fs.promises.rm(base, { recursive: true, force: true }))

  await fs.promises.writeFile(path.join(base, 'core.js'), "require('not-installed')\n")
  await fs.promises.writeFile(
    path.join(base, 'cable.config.js'),
    "module.exports = { cores: { core: './core.js' }, targets: { node: { out: 'cable/node' } } }"
  )

  const { status, stdout } = cable(['doctor'], base)

  t.is(status, 1)
  t.ok(stdout.includes("Core 'core' does not bundle"))
  t.ok(stdout.includes("Cannot find module 'not-installed'"))
})

test('dev refreshes a running core as its files change', { timeout: 60000 }, async (t) => {
  const base = await devApp(
    t,
    "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('one'))\n}\n"
  )

  await dev(t, base)

  const { ipc, ask } = await startCore(base)

  t.is(await ask(), 'one')

  const reloaded = new Promise((resolve) => ipc.once('reload', resolve))

  await fs.promises.writeFile(
    path.join(base, 'core.js'),
    "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('two'))\n}\n"
  )

  await reloaded

  t.is(await ask(), 'two', 'the app is told once the new core is ready')
  t.is(await ipc.terminate(), 0)
})

test(
  'dev answers what the app sends while a core is broken once it is fixed',
  { timeout: 60000 },
  async (t) => {
    const base = await devApp(
      t,
      "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('one'))\n}\n"
    )

    const output = await dev(t, base)

    const { ipc, ask } = await startCore(base)

    t.is(await ask(), 'one')

    await fs.promises.writeFile(path.join(base, 'core.js'), 'module.exports = function start() {\n')
    await until(() => output.text, /SyntaxError/)

    const asked = ask()

    await fs.promises.writeFile(
      path.join(base, 'core.js'),
      "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('fixed'))\n}\n"
    )

    t.is(await asked, 'fixed')
    t.is(await ipc.terminate(), 0)
  }
)

test(
  'dev refreshes a core with a schema, and answers what the app sent while it was broken',
  { timeout: 60000 },
  async (t) => {
    const greeter = (greeting) =>
      `module.exports = function start({ rpc }) {\n  rpc.handle({ async *greet({ name }) { yield '${greeting}, ' + name } })\n  return () => {}\n}\n`

    const base = await devApp(t, greeter('Hello'), '', { 'schema.js': schema })

    const output = await dev(t, base)

    const harness = await import(
      pathToFileURL(path.join(base, 'cable/node/cores/core/index.js')).href
    )
    const { ipc, rpc } = await harness.start()

    const greet = async () => {
      const values = []
      for await (const value of rpc.greet({ name: 'Ada', times: 1 })) values.push(value)
      return values
    }

    t.alike(await greet(), ['Hello, Ada'])

    await fs.promises.writeFile(path.join(base, 'core.js'), 'module.exports = function start() {\n')
    await until(() => output.text, /SyntaxError/)

    const greeted = greet()
    const unknown = rpc.echo('Hello')

    await fs.promises.writeFile(path.join(base, 'core.js'), greeter('Hi'))

    t.alike(await greeted, ['Hi, Ada'])
    await t.exception(unknown, /Unknown command/, 'what the core does not handle is refused')
    t.is(await ipc.terminate(), 0)
  }
)

test(
  'dev fails what the old core left unanswered, and drops its handlers',
  { timeout: 60000 },
  async (t) => {
    const base = await devApp(
      t,
      "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('one'))\n  rpc.respond(2, () => new Promise(() => {}))\n}\n"
    )

    await dev(t, base)

    const { ipc, ask } = await startCore(base)

    t.is(await ask(), 'one')

    const unanswered = ask(2)

    await fs.promises.writeFile(
      path.join(base, 'core.js'),
      "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('two'))\n}\n"
    )

    await t.exception(unanswered, /The core stopped before it answered/)

    t.is(await until(ask, 'two'), 'two')
    await t.exception(ask(2), /Unknown command 2/)
    t.is(await ipc.terminate(), 0)
  }
)

test(
  'dev starts the new core once the old one runs out of grace',
  { timeout: 60000 },
  async (t) => {
    const base = await devApp(
      t,
      "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('one'))\n\n  return () => new Promise(() => {})\n}\n",
      ', grace: 500'
    )

    const output = await dev(t, base)

    const { ipc, ask } = await startCore(base)

    t.is(await ask(), 'one')

    await fs.promises.writeFile(
      path.join(base, 'core.js'),
      "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('two'))\n}\n"
    )

    t.is(await until(ask, 'two'), 'two')
    t.ok(await until(() => output.text, /did not stop within 500 ms/))
    t.is(await ipc.terminate(), 0)
  }
)

test('dev stops a core on an uncaught error until it is fixed', { timeout: 60000 }, async (t) => {
  const base = await devApp(
    t,
    "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('one'))\n  rpc.respond(2, () => {\n    setTimeout(() => {\n      throw new Error('Boom')\n    })\n\n    return new Promise(() => {})\n  })\n}\n"
  )

  const output = await dev(t, base)

  const { ipc, ask } = await startCore(base)

  t.is(await ask(), 'one')

  await t.exception(ask(2), /The core stopped before it answered/)
  await until(() => output.text, /Boom/)

  const asked = ask()

  await fs.promises.writeFile(
    path.join(base, 'core.js'),
    "module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('fixed'))\n}\n"
  )

  t.is(await asked, 'fixed')
  t.is(await ipc.terminate(), 0)
})

test('dev warns once about a core that returns no stop()', { timeout: 60000 }, async (t) => {
  const core = (reply) =>
    `module.exports = function start({ rpc }) {\n  rpc.respond(1, () => Buffer.from('${reply}'))\n}\n`

  const base = await devApp(t, core('one'))

  const output = await dev(t, base)

  const { ipc, ask } = await startCore(base)

  t.is(await ask(), 'one')

  for (const reply of ['two', 'three']) {
    await fs.promises.writeFile(path.join(base, 'core.js'), core(reply))

    await until(ask, reply)
  }

  t.is(output.text.split('returned no stop() function').length - 1, 1)
  t.is(await ipc.terminate(), 0)
})

test(
  'dev tells when an update brings in an addon the app was not built with',
  { timeout: 60000 },
  async (t) => {
    const base = await tmp(t, {
      'package.json': JSON.stringify({ name: 'dev-app' }),
      'core.js': 'module.exports = function start() {}\n',
      'cable.config.js':
        "module.exports = { cores: { core: './core.js' }, targets: { ios: { out: 'cable/ios' } } }"
    })

    const output = await dev(t, base)
    const core = path.join(base, 'core.js')

    // The harness of the development build brings bare-tcp along itself.
    await fs.promises.writeFile(core, "require('bare-tcp')\nmodule.exports = function start() {}\n")
    await until(() => output.text, /core for iOS updated/)

    await fs.promises.writeFile(
      core,
      "require('bare-crypto')\nmodule.exports = function start() {}\n"
    )
    await until(() => output.text, /The app wasn't built with bare-crypto .+, so restart cable dev/)

    t.absent(output.text.includes('bare-tcp '))
  }
)

const echo = `module.exports = function start({ rpc }) {
  rpc.respond(1, (req, data) => data)
  rpc.respond(2, () => {
    throw new Error('Refused')
  })

  return () => console.log('Stopped')
}
`

const schema = `const Schema = require('cable/schema')

const schema = new Schema({ roles: ['host', 'core'] })

schema.struct('greeting', [
  { name: 'name', type: 'string' },
  { name: 'times', type: 'uint' }
])
schema.struct('counter', [
  { name: 'from', type: 'uint' },
  { name: 'next', type: { optional: 'uint' } }
])

schema.request('echo', { server: 'core', request: 'string', response: 'string' })
schema.request('greet', { server: 'core', request: 'greeting', response: { stream: 'string' } })
schema.request('count', { server: 'core', request: 'counter', response: 'counter' })
schema.request('introduce', { server: 'core', response: 'string' })
schema.request('whoami', { server: 'host', response: 'string' })
schema.event('log', { server: 'host', data: 'string' })

module.exports = schema
`

const typed = `module.exports = function start({ rpc }) {
  rpc.handle({
    echo(text) {
      return text
    },
    async *greet({ name, times }) {
      for (let i = 0; i < times; i++) yield 'Hello, ' + name
    },
    count({ from }) {
      return { from, next: from + 1 }
    },
    async introduce() {
      return 'I am ' + (await rpc.whoami())
    }
  })

  return () => console.log('Stopped')
}
`

function schemaApp(t, core, files = {}) {
  return coreApp(t, core, {
    'schema.js': schema,
    'cable.config.js':
      "module.exports = { cores: { core: { entry: './core.js', schema: './schema.js' } } }",
    ...files
  })
}

test('run stops the core once its signal is aborted', { timeout: 30000 }, async (t) => {
  const base = await coreApp(t, echo)

  // The output of the core goes to a file, as the core runs in a process of
  // its own.
  const output = fs.openSync(path.join(base, 'output.log'), 'w')

  t.teardown(() => fs.closeSync(output))

  const controller = new AbortController()
  const types = []

  for await (const event of run({
    base,
    signal: controller.signal,
    stdio: ['ignore', output, 2]
  })) {
    types.push(event.type)

    if (event.type === 'started') controller.abort()
  }

  t.alike(types, ['start', 'started'], 'a core that was stopped does not exit by itself')
  t.ok(read(base, 'output.log').includes('Stopped'), 'the core was given the chance to stop')
})

// Windows has no signal for Ctrl+C that one process can send another.
test(
  'run stops the core on Ctrl+C',
  { timeout: 30000, skip: os.platform() === 'win32' },
  async (t) => {
    const base = await coreApp(t, echo)

    const child = spawn(process.execPath, [path.join(__dirname, 'bin.js'), 'run'], { cwd: base })

    let output = ''

    child.stdout.on('data', (data) => (output += data))

    await until(() => output, /^Started /m)

    child.kill('SIGINT')

    const [code] = await new Promise((resolve) => child.on('exit', (...args) => resolve(args)))

    t.is(code, 0)
    t.ok(output.includes('Stopped'), 'the core was given the chance to stop')
  }
)

test('call prints the reply to a request, and only that', async (t) => {
  const base = await coreApp(t, echo)

  const replied = cable(['call', '1', 'Hello'], base)

  t.is(replied.status, 0)
  t.is(replied.stdout, 'Hello\n')

  const refused = cable(['call', '2'], base)

  t.is(refused.status, 1)
  t.ok(refused.stderr.includes('Refused'))

  const piped = cable(['call'], base, '1 One\n2\n1 Two\n')

  t.is(piped.status, 0)
  t.is(piped.stdout, 'One\nTwo\n')
})

test('call names the commands of a core with a schema, and sends and prints JSON', async (t) => {
  const base = await schemaApp(t, typed, {
    'plain.js': echo,
    'cable.config.js':
      "module.exports = { cores: { core: { entry: './core.js', schema: './schema.js' }, plain: './plain.js' } }"
  })

  const greeted = cable(['call', 'greet', '{"name":"Ada","times":2}', '--core', 'core'], base)

  t.is(greeted.status, 0)
  t.is(greeted.stdout, 'Hello, Ada\nHello, Ada\n', 'each value of a stream is a line')

  const piped = cable(
    ['call', '--core', 'core'],
    base,
    'echo One two\nnope\ncount {"from":1}\ngreet name="Ada Lovelace" times=1\n'
  )

  t.is(piped.stdout, 'One two\n{"from":1,"next":2}\nHello, Ada Lovelace\n')
  t.ok(piped.stderr.includes("Unknown command 'nope', expected one of"))

  t.is(cable(['call', '--core', 'plain', '1', 'Plain'], base).stdout, 'Plain\n')
})

test('call takes the fields of the data of a command, and checks them against the schema', async (t) => {
  const base = await schemaApp(t, typed, { 'counter.json': '{ "from": 3 }' })

  const fields = cable(['call', 'greet', 'name=Ada', 'times=2'], base)

  t.is(fields.stdout, 'Hello, Ada\nHello, Ada\n', 'a number is given with = for a field of numbers')
  t.is(cable(['call', 'count', 'from:=1', 'next:=null'], base).stdout, '{"from":1,"next":2}\n')
  t.is(cable(['call', 'count', '@counter.json'], base).stdout, '{"from":3,"next":4}\n')
  t.is(cable(['call', 'count', '-'], base, '{"from":5}').stdout, '{"from":5,"next":6}\n')
  t.is(cable(['call', 'echo', '@counter.json'], base).stdout, '{ "from": 3 }\n')
  t.is(cable(['call', 'echo', '--', '--core'], base).stdout, '--core\n', 'what follows -- is data')

  const failures = [
    [['greet', 'name=Ada', 'times=2', 'title=Dr'], "Unknown field 'title'"],
    [['greet', 'name=Ada'], "Missing field 'times' of type uint"],
    [['greet', 'name=Ada', 'times=many'], "Field 'times' must be an integer"],
    [['echo', 'One', 'two'], "'echo' takes string as one argument, so quote it"]
  ]

  for (const [args, message] of failures) {
    const failed = cable(['call', ...args], base)

    t.is(failed.status, 1)
    t.ok(failed.stderr.includes(message), message)
  }
})

test('call lists the commands and types of the schema of a core', async (t) => {
  const base = await schemaApp(t, typed)

  const { status, stdout } = cable(['call', '--list'], base)

  t.is(status, 0)
  t.ok(stdout.includes('greet(greeting): stream<string>'))
  t.ok(stdout.includes('whoami(): string'), 'with what the core sends to the app')
  t.ok(stdout.includes('counter: { from: uint, next?: uint }'))
})

test('call shows what the core sends, and refuses its requests', { timeout: 30000 }, async (t) => {
  const base = await schemaApp(
    t,
    `module.exports = function start({ rpc }) {
  rpc.handle({
    echo(text) {
      setTimeout(() => rpc.log('Later'), 100)

      return text
    },
    async introduce() {
      return 'I am ' + (await rpc.whoami())
    }
  })
}
`
  )

  const introduced = cable(['call', 'introduce'], base)

  t.is(introduced.status, 1)
  t.ok(introduced.stderr.includes('<- whoami (refused)'))
  t.ok(introduced.stderr.includes("cable call does not answer 'whoami'"))

  const controller = new AbortController()
  const received = []

  for await (const event of call({
    base,
    command: 'echo',
    args: ['Now'],
    wait: true,
    signal: controller.signal,
    stdio: 'ignore'
  })) {
    received.push(event.type === 'reply' ? event.value : event.command + ' ' + event.value)

    if (event.type === 'receive') controller.abort()
  }

  t.alike(received, ['Now', 'log Later'], 'what the core sends after the reply is waited for')
})

const blobs = `exports.schema = function (schema) {
  const [host, core] = schema.roles

  schema.struct('blob', [{ name: 'data', type: 'string' }])
  schema.request('put', { server: core, request: 'blob', response: 'string' })
  schema.event('changed', { server: host, data: 'string' })
}

exports.start = function ({ rpc }) {
  rpc.handle({
    put(blob) {
      setTimeout(() => rpc.changed(blob.data), 100)

      return 'Put ' + blob.data
    }
  })
}
`

test('call reaches the commands of a module in its namespace', { timeout: 30000 }, async (t) => {
  const base = await schemaApp(
    t,
    `const blobs = require('./blobs')

module.exports = function start({ rpc }) {
  blobs.start({ rpc: rpc.blobs })
  rpc.handle({ echo: (text) => text })
}
`,
    {
      'blobs.js': blobs,
      'schema.js': schema.replace(
        'module.exports = schema',
        "schema.use('blobs', require('./blobs').schema)\n\nmodule.exports = schema"
      )
    }
  )

  t.is(cable(['call', 'blobs/put', 'data=One'], base).stdout, 'Put One\n')
  t.is(cable(['call', 'blobs.put', 'data=Two'], base).stdout, 'Put Two\n')
  t.is(cable(['call', 'echo', 'Three'], base).stdout, 'Three\n', 'the module kept other handlers')

  const controller = new AbortController()
  const received = []

  for await (const event of call({
    base,
    command: 'blobs/put',
    args: ['data=Four'],
    wait: true,
    signal: controller.signal,
    stdio: 'ignore'
  })) {
    received.push(event.type === 'reply' ? event.value : event.command + ' ' + event.value)

    if (event.type === 'receive') controller.abort()
  }

  t.alike(received, ['Put Four', 'blobs/changed Four'])
})

test('a namespace may only send the app events', async (t) => {
  const base = await schemaApp(t, typed, {
    'schema.js': schema.replace(
      'module.exports = schema',
      "schema.use('blobs', (schema) => schema.request('ask', { server: schema.roles[0] }))\n\nmodule.exports = schema"
    )
  })

  const listed = cable(['call', '--list'], base)

  t.is(listed.status, 1)
  t.ok(listed.stderr.includes("Command 'blobs/ask' is a request that the app answers"))
})

test('test exits with the outcome of the tests', async (t) => {
  const base = await coreApp(t, echo, {
    'test/index.js': "require('brittle')('passes', (t) => t.pass())\n",
    'failing.js': "require('brittle')('fails', (t) => t.fail())\n"
  })

  const passed = cable(['test'], base)

  t.is(passed.status, 0)
  t.ok(passed.stdout.startsWith('TAP version'), 'stdout holds only what the tests print')
  t.is(cable(['test', 'failing'], base).status, 1)
})

test('test can start the core and request it as the app would', async (t) => {
  const base = await coreApp(t, echo, {
    'test/index.js': `const test = require('brittle')
const { start } = require('cable/test')

test('core', async (t) => {
  const { rpc } = await start(t, require('../core'))

  const echoed = rpc.request(1)
  echoed.send('Hello')
  t.alike(await echoed.reply(), Buffer.from('Hello'))

  const refused = rpc.request(2)
  refused.send()
  await t.exception(refused.reply(), /Refused/)
})
`
  })

  const { status, stdout } = cable(['test'], base)

  t.is(status, 0)
  t.ok(stdout.includes('Stopped'), 'the core was stopped once the test ended')
})

test('test can start a core with a schema and request it as the app would', async (t) => {
  const base = await schemaApp(t, typed, {
    'test/index.js': `const test = require('brittle')
const { start } = require('cable/test')

test('core', async (t) => {
  const { rpc } = await start(t, require('../core'), {
    schema: require('../schema'),
    handlers: {
      whoami() {
        return 'Ada'
      }
    }
  })

  t.is(await rpc.echo('Hello'), 'Hello')
  t.is(await rpc.introduce(), 'I am Ada')
})
`
  })

  const { status, stdout } = cable(['test'], base)

  t.is(status, 0, stdout)
  t.ok(stdout.includes('Stopped'), 'the core was stopped once the test ended')
})

test('test lowers the tests as for the engine it is given', async (t) => {
  const base = await coreApp(t, echo, {
    'test.mjs':
      "import test from 'brittle'\n\ntest('lowered', (t) => t.is(typeof module, 'object'))\n"
  })

  t.is(cable(['test'], base).status, 1)
  t.is(cable(['test', '--engine', 'quickjs'], base).status, 0)
})

// Run a command to its end, resolving with what it yielded.
function events(command) {
  return async (opts) => {
    const result = []

    for await (const event of command(opts)) result.push(event)

    return result
  }
}

let tmps = 0

function coreApp(t, core, files = {}) {
  return tmp(t, {
    'package.json': JSON.stringify({ name: 'core-app' }),
    'core.js': core,
    'cable.config.js': "module.exports = { cores: { core: './core.js' } }",
    ...files
  })
}
let ports = 19300 + (process.pid % 500) * 4

function devApp(t, core, options = '', files = {}) {
  const entry =
    'schema.js' in files ? "{ entry: './core.js', schema: './schema.js' }" : "'./core.js'"

  return tmp(t, {
    'package.json': JSON.stringify({ name: 'dev-app' }),
    'core.js': core,
    'cable.config.js': `module.exports = { cores: { core: ${entry} }, targets: { node: { out: 'cable/node' } }${options} }`,
    ...files
  })
}

// Resolves once the dev server is watching, with what it has printed so far.
function dev(t, base) {
  const child = spawn(
    process.execPath,
    [path.join(__dirname, 'bin.js'), 'dev', '--port', String(ports++)],
    {
      cwd: base
    }
  )

  const output = { text: '' }

  child.stdout.on('data', (data) => (output.text += data))
  child.stderr.on('data', (data) => (output.text += data))

  t.teardown(() => {
    child.kill()
    return new Promise((resolve) => child.on('exit', resolve))
  })

  return until(() => output.text, /Watching/).then(() => output)
}

async function startCore(base) {
  const harness = await import(
    pathToFileURL(path.join(base, 'cable/node/cores/core/index.js')).href
  )
  const { ipc, rpc } = await harness.start()

  async function ask(command = 1) {
    const req = rpc.request(command)
    req.send('')
    return (await req.reply()).toString()
  }

  return { ipc, ask }
}

async function until(fn, expected) {
  for (;;) {
    const value = await fn()

    if (expected instanceof RegExp ? expected.test(value) : value === expected) return value

    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

async function tmp(t, files = {}) {
  const base = path.join(fixtures, 'tmp', `${process.pid}-${++tmps}`)

  await linkCable()

  // Windows refuses to remove the working directory of a process, so this
  // waits for the teardowns that stop the processes that run in it.
  t.teardown(() => fs.promises.rm(base, { recursive: true, force: true, maxRetries: 10 }), {
    order: 1
  })

  for (const [name, source] of Object.entries(files)) {
    const file = path.join(base, name)

    await fs.promises.mkdir(path.dirname(file), { recursive: true })
    await fs.promises.writeFile(file, source)
  }

  await fs.promises.mkdir(base, { recursive: true })

  return base
}

// What is scaffolded imports from `cable`, as an app that depends on it would.
async function linkCable() {
  const link = path.join(fixtures, 'tmp', 'node_modules', 'cable')

  if (fs.existsSync(link)) return

  await fs.promises.mkdir(path.dirname(link), { recursive: true })
  await fs.promises.symlink(__dirname, link, 'junction')
}

function cable(args, cwd, input) {
  return spawnSync(process.execPath, [path.join(__dirname, 'bin.js'), ...args], {
    cwd,
    input,
    encoding: 'utf8'
  })
}

function git(cwd, ...args) {
  return spawnSync('git', args, { cwd, encoding: 'utf8' }).stdout
}

function read(base, file) {
  return fs.readFileSync(path.join(base, file), 'utf8')
}
