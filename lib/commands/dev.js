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
const onexit = require('../exit')
const { relative, cache } = require('../files')
const { status, failure } = require('../output')

const runtime = require.resolve('../dev/runtime')

module.exports = async function dev(opts = {}) {
  const { base = process.cwd(), targets: names, port = 9300 } = opts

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

    await stow.target(project, target, {
      entries: Object.fromEntries(entries.map(({ core, entry }) => [core, entry])),
      transforms: [record(linked)],
      readModule: stow.readModule(
        Object.fromEntries(entries.map(({ entry, source }) => [entry, source]))
      ),
      dev: true
    })

    // An app on another machine is built with the addons linked now, which an
    // update can't bring along. One on this machine loads them from the cache.
    if (!target.local) for (const build of own) build.linked = linked
  }

  const sockets = builds.map((build) => serve(project, build))

  const watcher = watch(watched(builds), async (changed) => {
    for (const build of builds) {
      if (!changed.some((file) => build.files.has(file))) continue

      try {
        await build.server.update()
      } catch (err) {
        failure(`${name(build)}: ${err.message}`)
      }
    }

    watcher.update(watched(builds))
  })

  status(`Watching ${watcher.files.length} files`)

  await new Promise((resolve) => {
    onexit(() => {
      watcher.close()

      for (const socket of sockets) socket.close()

      resolve()
    })
  })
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

function serve(project, build) {
  const server = new RefreshServer(() => pack(project, build))

  build.server = server

  server
    .on('connection', () => status(`${name(build)} connected`))
    .on('update', () => status(`${name(build)} updated`))
    .on('report', (report) => failure(`${name(build)}: ${report.stack || report.message}`))
    .on('error', (err) => failure(`${name(build)}: ${err.message}`))

  status(`Serving ${name(build)} on port ${build.port}`)

  return listen(server, { port: build.port })
}

// The entry of the harness of a development build, which is never written to
// disk. It sits next to the core, so that it resolves what the core resolves.
function harnessEntry(build, address, grace) {
  const { target, core, port, cache } = build

  const entry = path.join(path.dirname(core.entry), `cable.${core.name}.dev.cjs`)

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

  const source = `\
const dev = require(${JSON.stringify(specifier(path.dirname(entry), runtime))})

module.exports = dev({ ...${JSON.stringify(options)}, protocol: module.protocol })
`

  return { core: core.name, entry, source }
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

function name(build) {
  return `${build.core.name} for ${build.target.title}`
}

function specifier(from, to) {
  const result = relative(from, to)

  return result.startsWith('.') ? result : './' + result
}
