const fs = require('fs')
const path = require('path')
const { pathToFileURL, fileURLToPath } = require('url')
const stow = require('bare-stow')

const languages = {
  javascript: require('bare-stow/language/javascript'),
  kotlin: require('bare-stow/language/kotlin'),
  python: require('bare-stow/language/python'),
  swift: require('bare-stow/language/swift')
}
const wire = require('./wire')
const { relative } = require('./files')

// A development build is marked in the output of its target, which is kept
// with the app, so that one left behind can be told apart from a build.
exports.MARKER = '.cable-dev'

// Stow the cores of a target and link its resources into its output, then wire
// them into the app, yielding events for each. A development build stows the
// entry that `entries` gives for each core in its place. `transforms` are
// applied to what is linked, before those of the project.
exports.target = async function* stowTarget(project, target, opts = {}) {
  const { entries = {}, transforms, readModule, dev = false } = opts

  for (const core of project.cores) {
    const out = target.coreDir(core.name)

    yield { type: 'build', target: target.name, core: core.name, out }

    await drain(
      exports.core(project, target, core, out, { entry: entries[core.name], readModule, dev })
    )
  }

  for (const resource of target.resources) {
    const out = path.join(target.out, resource.dir)

    yield { type: 'link', target: target.name, out }

    await drain(
      exports.resources(project, resource, out, {
        entries: Object.values(entries),
        transforms,
        readModule
      })
    )
  }

  for (const event of wire.write(project, target)) yield { ...event, target: target.name }

  fs.writeFileSync(path.join(target.out, '.gitignore'), ignored(project, target))

  const marker = path.join(target.out, exports.MARKER)

  if (dev) {
    fs.writeFileSync(
      marker,
      'This is a development build, which the app only runs while cable dev serves it. Run cable build before you test, commit or ship the app.\n'
    )
  } else {
    fs.rmSync(marker, { force: true })

    for (const core of project.cores) {
      const dir = exports.devDir(target, core)

      if (dir !== null) for (const file of devFiles(dir, core)) fs.rmSync(file, { force: true })
    }
  }
}

// What `cable build` builds for a target, as the bundle of each core, where
// its language lays it out, or the shim that boots a core the app packs, and
// the resources.
exports.built = function built(project, target) {
  return [
    ...project.cores.map((core) => {
      const { artifacts, harness } = layout(target, core)

      return packedByApp(target, core)
        ? path.join(harness, 'main.cjs')
        : path.join(artifacts, 'index.bundle')
    }),
    ...target.resources.map((resource) => path.join(target.out, resource.dir))
  ]
}

// Where the entry of a development build of a core is written for a target
// that leaves packing to the app, which packs it from disk, or null for any
// other target.
exports.devDir = function devDir(target, core) {
  return packedByApp(target, core) ? layout(target, core).harness : null
}

exports.devFiles = devFiles

exports.packedByApp = packedByApp

function devFiles(dir, core) {
  return [
    path.join(dir, `cable.${core.name}.dev.cjs`),
    path.join(dir, `cable.${core.name}.rpc.cjs`)
  ]
}

function packedByApp(target, core) {
  const { targetOptions } = target.stow(core.name)

  return targetOptions !== undefined && targetOptions.packing === 'app'
}

function layout(target, core) {
  const { language: name, languageOptions } = target.stow(core.name)
  const language = languages[name]
  const layout = language.layout(
    pathToFileURL(target.coreDir(core.name) + '/'),
    language.options(languageOptions)
  )

  return {
    harness: fileURLToPath(new URL('.', layout.harness)),
    artifacts: fileURLToPath(layout.artifacts ?? new URL('.', layout.harness)),
    addons: layout.addons ? fileURLToPath(layout.addons) : null
  }
}

// What is built is kept out of git, so that only what is written from the
// config is kept with the app, which is the same for a development build.
function ignored(project, target) {
  const patterns = []

  for (const core of project.cores) {
    const { artifacts, addons } = layout(target, core)
    const dir = '/' + relative(target.out, artifacts)

    if (packedByApp(target, core)) {
      const harness = '/' + relative(target.out, layout(target, core).harness)

      patterns.push(
        `${harness}/main.cjs`,
        `${harness}/cable.${core.name}.dev.cjs`,
        `${harness}/cable.${core.name}.rpc.cjs`
      )
    } else {
      patterns.push(`${dir}/index.bundle*`, `${dir}/index/`, `${dir}/index.assets`)
    }

    if (addons !== null) patterns.push('/' + relative(target.out, addons) + '/')
  }

  for (const resource of target.resources) patterns.push(`/${resource.dir}/`)

  return `\
# Written by Cable. The bundles, or the shims of cores that the app packs, and
# what is linked with them are built by cable build, so only the rest is kept
# with the app.
${patterns.join('\n')}
/${exports.MARKER}

# What the tools of the app build here.
build/
.build/
.gradle/
.swiftpm/
`
}

// Stow a core for a target, applying `transforms` before those of the project.
// A development build stows `entry` in place of the core, which brings the RPC
// server along itself, and leaves it uncompressed. A target that leaves packing
// to the app takes no transforms, as the app packs the core.
exports.core = function stowCore(project, target, core, out, opts = {}) {
  const { entry = core.entry, transforms = [], readModule, dev = false } = opts
  const { target: provider, ...options } = target.stow(core.name)

  return stow(entry, provider, out, {
    ...options,
    client: core.rpc.name,
    server: dev ? undefined : core.rpc.name,
    rpcOptions: core.rpc.options,
    compress: !dev,
    ...(packedByApp(target, core) ? null : transformsOf(project, transforms)),
    readModule
  })
}

// The resources of every core of the app are linked together, so that addons
// and assets they share are only brought along once. `entries` are linked
// along with the cores, such as the entries of a development build.
exports.resources = function linkResources(project, resource, out, opts = {}) {
  const { entries = [], transforms = [], readModule } = opts
  const { dir, target: provider, ...options } = resource

  return stow.link([...project.cores.map((core) => core.entry), ...entries], provider, out, {
    ...options,
    server: 'bare-rpc',
    transforms: [...transforms, ...project.transforms],
    transformOptions: project.transformOptions,
    readModule
  })
}

// Bundle a core as it's stowed, for a development build to run, applying
// `transforms` before those of the project, which a core that the app packs
// doesn't take. The host of the build provides `bare-refresh/hot`.
exports.bundle = function bundleCore(project, target, core, opts = {}) {
  const { transforms = [] } = opts
  const { target: provider, ...options } = target.stow(core.name)

  return stow.bundle(core.entry, provider, {
    ...options,
    name: core.name,
    compress: false,
    builtins: ['bare-refresh/hot'],
    ...(packedByApp(target, core) ? { transforms } : transformsOf(project, transforms))
  })
}

function transformsOf(project, transforms) {
  return {
    transforms: [...transforms, ...project.transforms],
    transformOptions: project.transformOptions
  }
}

// Read modules from disk, apart from those that `sources` gives by path, which
// are never written to it.
exports.readModule = function readModule(sources) {
  const hrefs = new Map(
    Object.entries(sources).map(([file, source]) => [pathToFileURL(file).href, source])
  )

  return async function readModule(url) {
    if (hrefs.has(url.href)) return hrefs.get(url.href)

    try {
      return await fs.promises.readFile(url)
    } catch {
      return null
    }
  }
}

// The addons that a bundle loads, which are the packages in it that declare
// themselves as such.
exports.addons = function addons(bundle) {
  const result = []

  for (const key of bundle.keys()) {
    if (!key.endsWith('/package.json')) continue

    const pkg = JSON.parse(bundle.read(key).toString())

    if (pkg.addon === true) result.push({ name: pkg.name, version: pkg.version })
  }

  return result
}

exports.drain = drain

async function drain(artifacts) {
  for await (const _ of artifacts) {
    //
  }
}
