const fs = require('fs')
const path = require('path')
const detect = require('../detect')
const scaffold = require('../scaffold')
const { readJSON } = require('../files')

module.exports = async function* init(opts = {}) {
  const { base = process.cwd(), targets: given = [], schema = false } = opts

  for (const file of ['cable.config.js', 'core.js', ...(schema ? ['schema.js'] : [])]) {
    if (fs.existsSync(path.join(base, file))) throw new Error(`${file} already exists in ${base}`)
  }

  const detected = detect(base)
  const names = given.length > 0 ? given : detected.targets

  if (names.length === 0) {
    throw new Error('Cannot tell what kind of app this is, so pass --target')
  }

  const manifest = path.join(base, 'package.json')
  const pkg = readJSON(manifest) || {}

  const name = scaffold.slug(pkg.name || path.basename(base))
  const identifier = opts.identifier || detected.identifier || scaffold.identifier(name)
  const targets = scaffold.targets(names, identifier)

  pkg.name ??= name
  pkg.private ??= true
  pkg.devDependencies = { ...scaffold.devDependencies({ schema }), ...pkg.devDependencies }

  const core = schema ? { entry: './core.js', schema: './schema.js' } : './core.js'
  const esm = pkg.type === 'module'

  fs.writeFileSync(manifest, JSON.stringify(pkg, null, 2) + '\n')
  fs.writeFileSync(path.join(base, 'core.js'), scaffold.core({ schema, esm }))
  if (schema) fs.writeFileSync(path.join(base, 'schema.js'), scaffold.schema({ esm }))
  fs.writeFileSync(
    path.join(base, 'cable.config.js'),
    scaffold.config({ cores: { core }, targets, esm })
  )

  scaffold.ignore(base)

  yield { type: 'init', base: path.resolve(base), targets: targets.map((target) => target.name) }

  if (!opts.identifier && !detected.identifier && scaffold.needsIdentifier(names)) {
    yield { type: 'identifier', identifier }
  }
}
