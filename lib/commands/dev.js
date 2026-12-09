const fs = require('fs')
const os = require('os')
const path = require('path')
const { fileURLToPath, pathToFileURL } = require('url')
const RefreshServer = require('bare-refresh/server')
const listen = require('bare-refresh-transport-tcp/listen')
const watch = require('bare-refresh-watch')
const config = require('../config')
const select = require('../select')
const stow = require('../stow')
const schemas = require('../schema')
const channel = require('../channel')
const { relative, cache } = require('../files')

const runtime = require.resolve('../dev/runtime')

// Build the cores for development and serve them until `signal` is aborted,
// yielding what happens to them.
module.exports = async function* dev(opts = {}) {
  const { base = process.cwd(), targets: names, port = 9300, signal = null } = opts

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Port must be a number from 1 to 65535, got '${port}'`)
  }

  const project = await config(base, { mode: 'dev' })

  if (project.targets.length === 0) {
    throw new Error('cable.config.js sets no targets, so add one with cable add')
  }

  const targets = select(project.targets, names, 'Target')
  const address = localAddress()

  const builds = []

  for (const target of targets) {
    for (const core of project.cores) {
      builds.push({
        target,
        core,
        port: port + builds.length,
        cache: cache(base, 'dev', target.name, core.name),
        files: new Set()
      })
    }
  }

  // Packed first, so that the harnesses aren't written for cores that don't
  // pack.
  for (const build of builds) await pack(project, build)

  for (const target of targets) {
    const own = builds.filter((build) => build.target === target)
    const entries = own.map((build) => harnessEntry(build, address, project.grace))
    const linked = new Set()

    for (const { written, sources } of entries) {
      if (!written) continue

      for (const [file, source] of Object.entries(sources)) {
        await fs.promises.mkdir(path.dirname(file), { recursive: true })
        await fs.promises.writeFile(file, source)
      }
    }

    yield* stow.target(project, target, {
      entries: Object.fromEntries(entries.map(({ core, entry }) => [core, entry])),
      transforms: [record(linked)],
      readModule: stow.readModule(Object.assign({}, ...entries.map(({ sources }) => sources))),
      dev: true
    })

    // An app on another machine is built with the addons linked now, which an
    // update can't bring along. One on this machine loads them from the cache.
    if (!target.local) for (const build of own) build.linked = linked
  }

  const events = channel()
  const sockets = []

  for (const build of builds) {
    sockets.push(serve(project, build, events))

    yield { type: 'serve', ...describe(build), port: build.port }
  }

  const watcher = watch(watched(builds), async (changed) => {
    for (const build of builds) {
      if (!changed.some((file) => build.files.has(file))) continue

      try {
        await build.server.update()
      } catch (err) {
        events.push({ type: 'failure', ...describe(build), error: err })
      }
    }

    watcher.update(watched(builds))
  })

  const close = () => events.close()

  if (signal !== null) {
    if (signal.aborted) close()
    else signal.addEventListener('abort', close, { once: true })
  }

  try {
    yield { type: 'watch', files: watcher.files.length }

    yield* events
  } finally {
    if (signal !== null) signal.removeEventListener('abort', close)

    watcher.close()

    for (const socket of sockets) socket.close()
  }
}

// The bundle that the server sends, along with the files it loads from next to
// it, which only a target on this machine can read.
async function pack(project, build) {
  const { bundle, base, files } = await stow.bundle(project, build.target, build.core)

  if (build.linked) {
    const missing = stow.addons(bundle).filter((addon) => !build.linked.has(addonName(addon)))

    if (missing.length > 0) {
      const names = missing.map((addon) => addon.name + ' ' + addon.version).join(', ')

      throw new Error(
        `The app wasn't built with ${names}, so restart cable dev and build the app again`
      )
    }
  }

  build.files = new Set()

  for (const key of bundle.keys()) {
    const url = new URL('.' + key, base)

    if (url.protocol === 'file:') build.files.add(fileURLToPath(url))
  }

  for (const file of files) {
    const target = path.join(build.cache, file.path)

    await fs.promises.mkdir(path.dirname(target), { recursive: true })
    await fs.promises.writeFile(target, file.source)
  }

  return bundle
}

function serve(project, build, events) {
  const server = new RefreshServer(() => pack(project, build))

  build.server = server

  server
    .on('connection', () => events.push({ type: 'connect', ...describe(build) }))
    .on('update', () => events.push({ type: 'update', ...describe(build) }))
    .on('report', (report) => events.push({ type: 'failure', ...describe(build), error: report }))
    .on('error', (err) => events.push({ type: 'failure', ...describe(build), error: err }))

  return listen(server, { port: build.port })
}

// The entry of the harness of a development build, and the classes of the
// schema of the core if it has one. They sit next to the core, so that they
// resolve what the core resolves, and are never written to disk. A target that
// leaves packing to the app has them written next to the shim instead, for the
// app to pack.
function harnessEntry(build, address, grace) {
  const { target, core, port, cache } = build

  const devDir = stow.devDir(target, core)
  const written = devDir !== null
  const dir = written ? devDir : path.dirname(core.entry)
  const [entry, classes] = stow.devFiles(dir, core)

  // A target on this machine reaches the server over the loopback address and
  // reads what the bundle offloads from the cache. Any other reaches it from a
  // simulator or emulator, or over the local network.
  const options = target.local
    ? {
        hosts: ['127.0.0.1'],
        port,
        grace,
        entry: pathToFileURL(path.join(cache, `${core.name}.bundle`)).href
      }
    : { hosts: ['127.0.0.1', '10.0.2.2', address].filter(Boolean), port, grace }

  const sources = {}
  const fields = [`...${JSON.stringify(options)}`, 'protocol: module.protocol']

  if (core.rpc.name === 'bare-rpc-schema') {
    const { schema, server } = core.rpc.options
    const { serves, sends } = schemas.commands(schema, server)

    sources[classes] = schemas.source(schema, {
      'bare-rpc': specifier(dir, require.resolve('bare-rpc')),
      'compact-encoding': specifier(dir, require.resolve('compact-encoding'))
    })

    const Server = `require(${JSON.stringify(specifier(dir, classes))}).${schemas.className(server)}`

    fields.push(`schema: { Server: ${Server}, ...${JSON.stringify({ serves, sends })} }`)
  }

  sources[entry] = `\
const dev = require(${JSON.stringify(specifier(dir, runtime))})

module.exports = dev({ ${fields.join(', ')} })
`

  return { core: core.name, entry, sources, written }
}

// A transform that records the addons of what is linked, leaving it as is.
function record(addons) {
  return {
    name: 'cable-addons',
    transform(bundle) {
      for (const addon of stow.addons(bundle)) addons.add(addonName(addon))

      return bundle
    }
  }
}

function addonName(addon) {
  return addon.name + '@' + addon.version
}

function watched(builds) {
  const files = new Set()

  for (const build of builds) for (const file of build.files) files.add(file)

  return files
}

function localAddress() {
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses) {
      if (address.family === 'IPv4' && !address.internal) return address.address
    }
  }

  return null
}

function describe(build) {
  return { target: build.target.name, core: build.core.name }
}

function specifier(from, to) {
  const result = relative(from, to)

  return result.startsWith('.') ? result : './' + result
}
