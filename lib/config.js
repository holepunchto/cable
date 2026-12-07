const fs = require('fs')
const path = require('path')
const obfuscate = require('bare-stow-transform-obfuscate')
const targets = require('./targets')
const { readJSON } = require('./files')

const known = new Set(['cores', 'targets', 'obfuscate', 'transforms', 'grace'])

module.exports = async function config(base, { mode }) {
  base = path.resolve(base)

  const file = path.join(base, 'cable.config.js')

  if (!fs.existsSync(file)) throw new Error(`No cable.config.js in ${base}`)

  let config = load(file)

  if (typeof config === 'function') config = await config({ mode })

  for (const key of Object.keys(config)) {
    if (!known.has(key)) throw new Error(`Unknown option '${key}' in cable.config.js`)
  }

  const {
    cores = defaultCores(base),
    obfuscate: obfuscation = mode === 'build',
    transforms = [],
    grace = 5000
  } = config

  if (!Number.isFinite(grace) || grace < 0) {
    throw new Error(`Option 'grace' must be a number of milliseconds, got '${grace}'`)
  }

  const resolved = {
    base,
    // Without `cores`, the package is itself the core, shared by apps of its
    // own, so there is no app to wire it into.
    shared: config.cores === undefined,
    cores: resolveCores(base, cores),
    targets: [],
    transforms: [...transforms],
    transformOptions: {},
    grace
  }

  if (obfuscation) {
    resolved.transforms.push(obfuscate)
    resolved.transformOptions.obfuscate = obfuscation === true ? {} : obfuscation
  }

  for (const [name, entry] of Object.entries(config.targets || {})) {
    resolved.targets.push(resolveTarget(base, name, entry))
  }

  // The cores are added to package.json under their own names, which only one
  // target can do.
  const npm = resolved.targets.filter((target) =>
    target.wiring.some((wiring) => wiring.kind === 'npm')
  )

  if (npm.length > 1) {
    throw new Error(
      `Targets ${npm.map((target) => `'${target.name}'`).join(' and ')} both add the cores to package.json, so keep one of them`
    )
  }

  return resolved
}

// The config is loaded again whenever it's asked for, as it may have changed.
function load(file) {
  delete require.cache[file]

  const module = require(file)

  return 'default' in module ? module.default : module
}

// Without `cores`, the package is a single core, named after the package.
function defaultCores(base) {
  const pkg = readJSON(path.join(base, 'package.json')) || {}

  if (!pkg.name) throw new Error('cable.config.js must set cores, or package.json a name')

  return { [pkg.name.replace(/^@[^/]+\//, '')]: pkg.main || 'index.js' }
}

// The name of a core names its harness package in every language, so it's
// kept to what each of them accepts once hyphens are rewritten.
function resolveCores(base, cores) {
  const result = []

  for (const [name, entry] of Object.entries(cores)) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) {
      throw new Error(
        `Core name '${name}' must start with a lowercase letter and hold only lowercase letters, digits and hyphens`
      )
    }

    // Everything that Cable names itself, such as the `Cable` Swift library
    // and the `CableResources` package, starts with `cable`, so that no core
    // can take its name.
    if (name === 'cable' || name.startsWith('cable-')) {
      throw new Error(
        `Core name '${name}' is taken by Cable, as are 'cable' and all that start with 'cable-'`
      )
    }

    result.push({ name, entry: path.resolve(base, entry) })
  }

  if (result.length === 0) throw new Error('cable.config.js must set at least one core')

  return result
}

function resolveTarget(base, name, entry) {
  const { out, options = {}, ...unknown } = entry

  for (const key of Object.keys(unknown)) {
    throw new Error(`Unknown option '${key}' for target '${name}', expected 'out' or 'options'`)
  }

  if (typeof out !== 'string') throw new Error(`Target '${name}' must set out`)

  // Each core is written to a directory of its own in `out`, which must not
  // be mixed up with the sources of the app.
  if (path.resolve(base, out) === path.resolve(base)) {
    throw new Error(
      `Target '${name}' must set out to a directory other than that of cable.config.js`
    )
  }

  const target = targets.get(name)
  const resolved = target.options(options)
  const resolvedOut = path.resolve(base, out)

  return {
    name,
    title: targets.title(name),
    local: target.local,
    out: resolvedOut,
    // The cores are kept apart from what Cable writes next to them, so that
    // no name of a core clashes with it, whatever the case.
    coreDir: (core) => path.join(resolvedOut, 'cores', core),
    options: resolved,
    stow: (core) => target.stow(resolved, core),
    resources: target.resources ? target.resources(resolved) : [],
    wiring: target.wiring
  }
}
