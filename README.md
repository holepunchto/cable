# cable

Link your app to the internet of peers. Cable builds the Bare cores of an app with <https://github.com/holepunchto/bare-stow>, and wires them into apps written for iOS, macOS, Android, the JVM, React Native, Pear, Python, Node.js, Electron and Bare.

```
npm i [-g] cable
```

## Usage

Set up Cable in an existing app, install the dependencies it adds, and build the core it creates, which also wires it into the app:

```console
cd my-app
npx cable init
npm i
npx cable build
```

Commit what Cable writes to `cable`. It holds the packages that the app depends on, while a `.gitignore` that Cable writes next to them keeps out what `cable build` builds, such as the bundles and the addons. So run `cable build` after a fresh clone, and in CI before the app is built. `cable doctor` points out what is missing.

Or create a core of its own, to share between apps:

```console
npx cable create my-core --target ios --target android
```

A core is a module that exports a `start()` function, as described by `bare-stow`. It receives `{ ipc, rpc }`, with the IPC stream and a `bare-rpc` instance bound to it:

```js
module.exports = function start({ rpc }) {
  rpc.respond(1, (req, data) => data)
}
```

### Schemas

A core can declare its commands in a schema of <https://github.com/holepunchto/bare-rpc-schema> instead, so that they are named and typed in the core and in the app alike. `cable init --schema` and `cable create --schema` start a core with one. The schema is set with the core in `cable.config.js`, as a schema or the path of a module exporting one:

```js
module.exports = {
  cores: { core: { entry: './core.js', schema: './schema.js' } },
  targets: { ios: { out: 'cable/ios' } }
}
```

```js
const Schema = require('cable/schema')

const schema = new Schema({ roles: ['host', 'core'] })

schema.request('echo', { server: 'core', request: 'string', response: 'string' })

module.exports = schema
```

`cable/schema` exports the `Schema` class of `bare-rpc-schema`, so the app needs no other dependency to declare one. The app takes the first role and the core the second. The core then receives the class of its role as `rpc`, and gives it its handlers:

```js
module.exports = function start({ rpc }) {
  rpc.handle({
    echo(text) {
      return text
    }
  })
}
```

The harness of the core binds the class of the role of the app, in every language:

```swift
let core = try await Core.start()

print(try await core.rpc.echo("hello"))
```

See <https://github.com/holepunchto/bare-stow#bare-rpc-schema> for the harness in each language. Changing the schema changes the harness, so run `cable build` again, or restart `cable dev`, and build the app again.

#### Modules

A module brings commands of its own for an app to plug into its core, such as a store of blobs. It exports a function that declares its types and commands in a schema, and a `start()` function that handles them, much as a core does:

```js
// blobs.js
exports.schema = function (schema) {
  const [host, core] = schema.roles

  schema.struct('blob', [{ name: 'data', type: 'buffer' }])
  schema.request('put', { server: core, request: 'blob', response: 'string' })
  schema.event('changed', { server: host, data: 'string' })
}

exports.start = function ({ rpc, store }) {
  rpc.handle({
    async put(blob) {
      const id = await store.put(blob.data)
      rpc.changed(id)
      return id
    }
  })
}
```

The app uses the module within a namespace of its schema, which names its types and commands, such as `blobs/put`:

```js
schema.use('blobs', require('blobs').schema)
```

The core then starts the module with the namespace of its `rpc`, which handles the commands of the module and keeps the handlers of the rest, along with whatever the module needs, such as storage that the core shares with it:

```js
const blobs = require('blobs')

module.exports = function start({ rpc }) {
  blobs.start({ rpc: rpc.blobs, store })

  rpc.handle({ echo: (text) => text })
}
```

The app reaches the commands of the module through the same namespace, such as `core.rpc.blobs.put(blob)`, and handles its events with handlers for the namespace, which it may leave out. So that a module works in any app without changes to it, a namespace may only send the app events, and `cable` refuses a schema with a request in a namespace that the app answers. A module may use other modules in namespaces of its own. See <https://github.com/holepunchto/bare-rpc-schema#namespaces> for how namespaces are named in each language.

### Configuration

The cores of an app are configured in `cable.config.js`, which exports either an object or a function that returns one. It's a CommonJS or an ES module, as `package.json` makes `.js` files, which is how `cable init` writes it. The function is called with `{ mode }`, the command the cores are configured for, such as `build`. The type of the config, which lists the modes and the options of every target, is exported from `cable/config`:

```js
/** @type {import('cable/config').Config} */
module.exports = ({ mode }) => ({
  cores: { core: './core.js', push: './push.js' },
  targets: {
    ios: { out: './ios/cores', options: { engine: 'javascriptcore' } },
    android: { out: './android/cores', options: { identifier: 'com.example.app' } }
  },
  obfuscate: mode === 'build' && { level: 'high' }
})
```

The options are:

| Option       | Default                                           | Description                                                                                                                                |
| :----------- | :------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------- |
| `cores`      | `main` of `package.json`, named after the package | The cores of the app, keyed by their names, which are lowercase letters, digits and hyphens. Each is its entry, or `{ entry, schema }`.    |
| `core`       | None                                              | The options of the core without `cores`, as `{ entry, schema }`, where `entry` defaults to `main` of `package.json`.                       |
| `targets`    | None, so at least one must be set                 | The targets to build the cores for, keyed by their names, each with an `out` directory and `options`.                                      |
| `obfuscate`  | `true` for `build`, otherwise `false`             | Whether to obfuscate the cores with <https://github.com/holepunchto/bare-stow-transform-obfuscate>, or its options. Not for `bare`.        |
| `transforms` | `[]`                                              | More `bare-stow` transforms to pass the bundle of each core through, before it is obfuscated. Not for `bare`.                              |
| `grace`      | `5000`                                            | How long a core may take to stop when `cable dev` starts it again, in milliseconds, before it's left behind and the new one starts anyway. |

Without `cores`, the package is a single core, such as a core shared by several apps, and `core` sets its options.

### Targets

Each core is written as a package of its own to `<out>/cores/<core>`, which the app depends on. The cores are kept apart from what Cable writes next to them, so that no name of a core can clash with it. Where the target supports it, cores run in a worklet with <https://github.com/holepunchto/bare-kit>, and the addons and assets of every core are linked once into a package of resources, which the app also depends on.

| Target         | Runs in | Options                                                                               | Resources                                                      |
| :------------- | :------ | :------------------------------------------------------------------------------------ | :------------------------------------------------------------- |
| `ios`          | Worklet | `engine`: `'v8'` or `'javascriptcore'`                                                | `<out>/CableResources`                                         |
| `macos`        | Worklet | `engine`: `'v8'` or `'javascriptcore'`                                                | `<out>/CableResources`                                         |
| `android`      | Worklet | `identifier`, required, and `engine`: `'v8'` or `'quickjs'`                           | `<out>/cable-resources`                                        |
| `jvm`          | Worklet | `identifier`, required                                                                | None, as each core brings its own                              |
| `react-native` | Worklet | `identifier`, required, `ios.engine` and `android.engine`, as for `ios` and `android` | `<out>/ios/CableResources` and `<out>/android/cable-resources` |
| `expo`         | Worklet | As for `react-native`                                                                 | As for `react-native`                                          |
| `pear`         | Sidecar | None                                                                                  | None                                                           |
| `python`       | Sidecar | None                                                                                  | None                                                           |
| `node`         | Sidecar | `module`: `'esm'` or `'cjs'`                                                          | None                                                           |
| `electron`     | Sidecar | `module`: `'esm'` or `'cjs'`                                                          | None                                                           |
| `bare`         | Worker  | `module`: `'esm'` or `'cjs'`                                                          | None                                                           |

`identifier` is the identifier of the app, such as `com.example.app`. The Kotlin packages of the cores are named under it, such as `com.example.app.cable.core` for the core `core`, and the resources as `com.example.app.cable`. Cable starts the names of everything it writes for itself with `cable`, so a core can't be named `cable` or start with `cable-`.

### Wiring

`cable build` also wires the cores and the resources into the app, unless the package is itself the core. The app is pointed once at files that Cable writes to `out`, so that adding, renaming, or removing a core doesn't change the app again:

| Target                             | Wiring                                                                                                                                                                                                                                                                       |
| :--------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node`, `electron`, `bare`, `pear` | Each core is added to the dependencies in `package.json` as `"<core>": "file:<out>/cores/<core>"`, and removed again once it's gone. Run `npm install` after.                                                                                                                |
| `ios`, `macos`                     | `<out>/Package.swift` is a package with a single `Cable` library, which brings along every core and the resources. Add it to the app once in Xcode, with File > Add Package Dependencies > Add Local, and then `import Cable`.                                               |
| `android`, `jvm`                   | `<out>/include.gradle` includes every core and the resources in the Gradle build as `:cable:<name>`, and `<out>/dependencies.gradle` makes the app module depend on them. Cable applies them at the end of `settings.gradle` and the `build.gradle` of the app module.       |
| `react-native`                     | As for `node`, along with `react-native-bare-kit`, which React Native only links for the direct dependencies of the app. The resources are wired as for `ios` in `<out>/ios` and as for `android` in `<out>/android`.                                                        |
| `expo`                             | As for `react-native`, though the native projects are generated by prebuild, so the config plugin of <https://github.com/holepunchto/expo-cable> wires the resources into them. Cable adds `expo-cable` to the plugins in `app.json`. Install it with `npm i -D expo-cable`. |
| `python`                           | Left to the app, such as with `pip install -e <out>/cores/<core>`. Each core is installed as the distribution `cable-<core>` and imported as `<core>`.                                                                                                                       |

What is left to do by hand is printed by `cable build` until it's done, and checked by `cable doctor`. As the cores are added to `package.json` under their own names, only one of the targets that add them can be set at a time. With more than one core, Swift names what they share by the module of the core, such as `CoreA.start()`.

### Testing

A core is tested at two levels. Its modules, and the commands it answers, are tested in Bare on this machine with `cable test`, which is quick and needs no app. The core as the app runs it, with the harness, the engine and the addons of the target, is tested from the language of the app against a build, as its own tests.

#### In Bare

`cable test` runs tests that import the modules of the core as any module. To test the commands of the core, `start()` from `cable/test` starts it in the same process and connects an RPC client to it, as the app would:

```js
const test = require('brittle')
const { start } = require('cable/test')

test('echo', async (t) => {
  const { rpc } = await start(t, require('./core'))

  const req = rpc.request(1)
  req.send('hello')

  t.alike(await req.reply(), Buffer.from('hello'))
})
```

`start(t, core, { handlers })` resolves once the core is ready, and `handlers` registers what the app answers when the core sends requests or events of its own. The core is stopped once the test has ended: the `stop()` that it returned is run and its IPC is closed. To stop it before then, such as to start it again on the same storage, call `stop()` on what `start()` resolves with.

For a core with a schema, pass the schema as `schema`. The core then receives the class of its role, `rpc` is the class of the role of the app, and `handlers` are the handlers of that class:

```js
const { rpc } = await start(t, require('./core'), { schema: require('./schema') })

t.is(await rpc.echo('hello'), 'hello')
```

#### From the app

Tests in the language of the app start the core as the app does, so run `cable build` before them. A development build only runs while `cable dev` serves it, so tests of the app wait for it, which `cable doctor` points out.

- `ios` and `macos`: write XCTest tests in a test target that adds the `Cable` library, and run them with `xcodebuild test`, for `ios` on a simulator.
- `android`: write instrumented tests in `androidTest`, and run them on an emulator or a device with `connectedAndroidTest`. Tests on the JVM can't load Bare Kit.
- `jvm`, `python` and the JavaScript targets: the core runs on this machine, so JUnit, pytest or any test runner of JavaScript starts it as the app does.

For example, in Swift:

```swift
import Cable
import XCTest

final class CoreTests: XCTestCase {
  func testEcho() async throws {
    let core = try await Core.start()

    let reply = try await core.rpc.request(1, data: Data("hello".utf8))

    XCTAssertEqual(reply, Data("hello".utf8))

    await core.ipc.terminate()
  }
}
```

Only these tests run the core on the engine of the target, as `cable test --engine` lowers the tests as for an engine but runs them on V8.

### Expo

An Expo app uses the `expo` target, which `cable init` picks for it. Unlike for `react-native`, `npx expo prebuild` builds the cores with the config plugin of `expo-cable`, so a build from a fresh clone, such as on EAS Build, has them without running `cable build` first. A development build of `cable dev` is left in place.

For workers without the rest of Cable, such as RPC, `cable dev` and `cable test`, <https://github.com/holepunchto/expo-bare-kit> packs them with Metro instead.

### Bare and Bark

The `bare` target runs each core in a worker of <https://github.com/holepunchto/bare-worker>, and leaves packing the core to the app. The package of the core holds a shim that boots the core from its source, rather than a bundle, so the app packs the core along with its own modules and links its addons for every host it's built for. This is how a core runs in an app built with <https://github.com/holepunchto/bark>, on the desktop and on phones alike. As the app packs the core, `obfuscate` and `transforms` don't apply to it.

```js
module.exports = {
  cores: { core: './core.js' },
  targets: { bare: { out: './cable/bare' } }
}
```

```js
const { start } = require('core')

const { rpc } = await start()
```

`cable dev` serves the core to an app on this machine, such as one that `bark dev` runs on the desktop. Run both, and a change to the core reloads it in its worker, while `bark dev` refreshes the rest of the app. The worker loads the addons of the core from the cache of `cable dev`, so an app on a phone runs a build of `cable build` instead.

### API

Each command is also exported from `cable/commands/<command>`, such as for other tools to build on. A command takes the options of its flags, prints nothing, and yields what it does as events, which the `cable` command line prints:

```js
const build = require('cable/commands/build')

for await (const event of build({ base: process.cwd(), targets: ['expo'] })) {
  if (event.type === 'step') console.log(event.message)
}
```

The events of each command are typed in its declarations. Errors are thrown from the iteration. `dev` and `run` run until the `signal` they're given is aborted, and `call` reads requests from `input`, an iterable of lines, unless given a `command`.

`target(base, name)` from `cable/config` resolves a target of `cable.config.js` to the absolute path of its output, its options with their defaults, and whether `cable dev` left a development build in its output:

```js
const { target } = require('cable/config')

const { out, options, development } = await target(process.cwd(), 'expo')
```

### Commands

#### `cable create`

Create a core of its own in a directory that is empty or does not exist yet, such as one shared between apps. It's built for `node`, unless told otherwise.

```console
cable create <dir> [--name <name>] [--target|-t <name>]... [--identifier <id>] [--schema]
```

With `--schema`, the core declares its commands in `schema.js`, with the `Schema` class from `cable/schema`.

#### `cable init`

Set up Cable in the app in the current directory. It writes `cable.config.js` with a core in `core.js`, adds `cable` to the development dependencies in `package.json`, creating it if there is none, and leaves `.cache` out of version control. The targets are those of the app, unless told otherwise:

| Target         | Found by                                                                |
| :------------- | :---------------------------------------------------------------------- |
| `expo`         | `expo` in the dependencies of `package.json`                            |
| `react-native` | `react-native` in the dependencies of `package.json`                    |
| `pear`         | `pear-runtime` in the dependencies of `package.json`, or a `pear` field |
| `electron`     | `electron` in the dependencies of `package.json`                        |
| `node`         | Any other `package.json`                                                |
| `ios`, `macos` | The SDK of an Xcode project, or the platforms of `Package.swift`        |
| `android`      | A Gradle build that applies the Android plugin                          |
| `jvm`          | Any other Gradle build                                                  |
| `python`       | `pyproject.toml`, `setup.py` or `requirements.txt`                      |

The identifier names the Kotlin packages of the cores, and is the `android.package` of an Expo app or the `namespace` or `applicationId` of the Android project, unless told otherwise.

```console
cable init [--target|-t <name>]... [--identifier <id>] [--schema]
```

With `--schema`, the core declares its commands in `schema.js`, with the `Schema` class from `cable/schema`.

#### `cable add`

Add targets to `cable.config.js`, built into `cable/<target>`. The identifier is that of the targets already set, or that of the Android project, unless told otherwise.

```console
cable add <target>... [--identifier <id>]
```

#### `cable dev`

Build the cores of every target for development, or only those given, and refresh them in the running app as their files change. A development build is written where `cable build` writes the cores, so the app runs it without changes, and `cable build` puts the release build back. Press Ctrl+C to stop.

A development build only runs while `cable dev` serves it, and otherwise waits for it, saying so in the output of the app. It's marked with a `.cable-dev` file in the output of its target, so that `cable doctor` points out one that is left behind. What it builds is kept out of git just as what `cable build` builds, so it never shows up as a change.

```console
cable dev [--target|-t <name>]... [--port <port>]
```

Each core of each target is served on a port of its own, counting up from `--port`, which defaults to 9300. The build reaches it over the loopback address, and for `ios`, `android` and `react-native` also from an Android emulator and over the local network, so a device must be on the same network as this machine.

When a module of a core changes, the modules that accept the change are evaluated again, as described by <https://github.com/holepunchto/bare-refresh>. Any other change stops the core and starts it again over the same connection to the app. The new core registers its handlers again, and those of the old one are dropped. Failures are printed as they happen.

A core must return `stop()` to reload cleanly. Otherwise, what it leaves open, such as timers, sockets and storage, outlives it and can keep the next one from starting, which `cable dev` warns about once. A core that takes longer than `grace` to stop is left behind, and the new one starts anyway. An uncaught exception or unhandled rejection stops the core rather than the app, and the next change starts it again.

Requests that the old core had not answered once it stopped fail with an error that the app can retry on. What the app sends while no core is ready, such as while one is broken, waits for the next one.

Once the new core is ready, the app is told, so that it can set up what it kept in the core again, such as subscriptions. The `ipc` that the app gets from starting a core emits `reload` in JavaScript, yields on `ipc.reloads` in Swift and Kotlin, and on `ipc.reloads()` in Python:

```swift
let core = try await Core.start()

Task {
  for await _ in core.ipc.reloads {
    // Subscribe again.
  }
}
```

An app on another machine, such as a phone, is built with the addons that `cable dev` links when it starts. An update that brings in another addon isn't sent, and `cable dev` says to restart it and build the app again.

The hooks for refreshing modules by hand are exported from `cable/hot`, and do nothing outside a development build:

```js
const hot = require('cable/hot')

hot.hot(module).accept()
```

#### `cable run`

Run a core on this machine in a sidecar, through a harness of its own in `.cache/cable`, and print what it prints until it exits or Ctrl+C is pressed, which stops it. The core is the only one, unless told otherwise.

```console
cable run [--core|-c <name>]
```

#### `cable call`

Run a core on this machine, send it a request for `command` with `data`, and print the reply. Without a command, each line read from stdin is a request, as a command followed by its data. Replies go to stdout, each value of a stream on a line of its own, and everything else goes to stderr, so that stdout holds only the replies. Data that starts with `-`, other than a negative number or `-` itself, goes after `--`, as it would otherwise be read as a flag.

```console
cable call [--core|-c <name>] [--list|-l] [--wait|-w] [command] [data...]
```

For a core without a schema, the command is a number, and the data is sent as it is, as one argument.

For a core with a schema, the command is its name in the schema, in kebab-case or camelCase, such as `blobs/put` or `blobs.put` for a command in a namespace. The data of a struct, a variant or a record can be given as fields, one argument each, much as with [HTTPie](https://httpie.io/docs/cli/request-items):

```console
cable call add-todo title="Buy milk" priority=2 tags:='["home"]' author.name=Ada
```

| Field         | Value                                                                                       |
| :------------ | :------------------------------------------------------------------------------------------ |
| `name=value`  | Text for a field of text, a number for one of numbers, and `true` or `false` for a boolean. |
| `name:=json`  | JSON, for a field of any type, such as an array or an object.                               |
| `name=@file`  | The text of a file, as for `=`.                                                             |
| `name:=@file` | The JSON of a file.                                                                         |
| `a.b=value`   | A field of a nested object.                                                                 |

The data can also be given whole, as one argument: as JSON, or as it is for a `string` or a `buffer`. `@file` reads it from a file and `-` from stdin. A value that starts with `@` is given as it is by starting it with `\@`. The fields are checked against the schema before the core starts, so a field that is unknown, missing or of the wrong type fails with a message that says so.

```console
cable call add-todo @todo.json
cable call echo 'Hello there'
```

A line of stdin takes the same data, with its arguments quoted as in a shell:

```console
printf 'echo Hello\nadd-todo title="Buy milk" priority:=2\n' | cable call
```

`--list` prints the commands that the core answers and those it sends to the app, as signatures, and the types of the schema, without running the core.

What the core sends to the app is printed to stderr as it arrives, marked with `<-`, and its requests are refused, as there's no app to answer them. `--wait` keeps the core running after the replies, to show what it sends later, until Ctrl+C is pressed. Commands that stream their request can't be sent.

#### `cable build`

Build every core for every target, or only those given, and wire them into the app as described in [Wiring](#wiring).

```console
cable build [--target|-t <name>]...
```

#### `cable test`

Run the tests of the app in Bare on this machine, and exit with their outcome. The tests are read from `test` with any of the extensions of a module, such as `test.js` or `test/index.js`, unless told otherwise. They're bundled as a core is, so they can be written with <https://github.com/holepunchto/brittle> or anything else that runs in Bare. Nothing but what the tests print reaches stdout, such as the TAP of `brittle`.

```console
cable test [entry] [--engine <name>]
```

`--engine` lowers the tests as for `javascriptcore` or `quickjs`, which catches syntax and modules that the engine can't load before they reach a device, though the tests still run on V8. See [Testing](#testing) for testing the commands of a core, and the core as the app runs it.

#### `cable inspect`

Show what the bundle of each core holds for each target, or only those given: where it runs, the hosts it's built for, its size, and the addons and assets it brings along. The bundle is built as `cable build` builds it, into `.cache/cable`.

```console
cable inspect [--target|-t <name>]... [--core|-c <name>]... [--files] [--json]
```

`--files` lists every file of the bundle by size, before it's obfuscated and compressed.

#### `cable doctor`

Check what the app and this machine are missing, such as the dependencies a core imports, the wiring of the cores into the app, the tools that build the app for each target, or JitPack in the Gradle build of an Android app. It also points out cores that aren't built, as in a fresh clone, and a development build left behind.

```console
cable doctor
```

#### `cable clean`

Remove what Cable has written: the packages of the cores, the resources and the wiring of each target, and `.cache/cable`. The app is left pointing at the wiring, so run `cable build` again after. Anything else in `out` is left alone.

```console
cable clean
```

## License

Apache-2.0
