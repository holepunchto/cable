const fs = require('fs')
const { fileURLToPath } = require('url')
const config = require('../config')
const select = require('../select')
const stow = require('../stow')
const { relative, cache } = require('../files')

module.exports = async function* inspect(opts = {}) {
  const { base = process.cwd(), targets, cores } = opts

  const project = await config(base, { mode: 'build' })

  for (const target of select(project.targets, targets, 'Target')) {
    for (const core of select(project.cores, cores, 'Core')) {
      yield { type: 'report', ...(await report(project.base, project, target, core)) }
    }
  }
}

// The bundle is read as it's packed, before the transforms of the project
// change it, and stowed into the cache to measure what it ships as. A core
// that the app packs ships as part of the app, so it's measured as packed.
async function report(base, project, target, core) {
  let packed = null

  const capture = {
    name: 'cable-inspect',
    transform(bundle, context) {
      packed = describe(base, bundle, context)

      return bundle
    }
  }

  if (stow.packedByApp(target, core)) {
    const { bundle } = await stow.bundle(project, target, core, { transforms: [capture] })

    return { core: core.name, target: target.name, size: bundle.toBuffer().byteLength, ...packed }
  }

  const out = cache(base, 'inspect', target.name, core.name)

  let size = 0

  for await (const artifact of stow.core(project, target, core, out, { transforms: [capture] })) {
    if (artifact.type === 'bundle') size = fs.statSync(artifact.url).size
  }

  return { core: core.name, target: target.name, size, ...packed }
}

function describe(base, bundle, context) {
  const files = []
  const addons = stow.addons(bundle)

  for (const key of bundle.keys()) {
    files.push({ path: relative(base, fileURLToPath(key)), size: bundle.size(key) })
  }

  files.sort((a, b) => b.size - a.size || a.path.localeCompare(b.path))
  addons.sort((a, b) => a.name.localeCompare(b.name))

  return {
    runtime: { target: context.target, language: context.language },
    hosts: context.hosts,
    files,
    addons,
    assets: bundle.assets.map((url) => relative(base, fileURLToPath(url)))
  }
}
