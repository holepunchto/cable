const fs = require('fs')
const path = require('path')
const detect = require('../detect')
const scaffold = require('../scaffold')
const { title } = require('../targets')
const { readJSON } = require('../files')
const { status, location } = require('../output')

module.exports = function init(opts = {}) {
  const { base = process.cwd(), targets: given = [] } = opts

  for (const file of ['cable.config.js', 'core.js']) {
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
  const kotlinPackage = opts.identifier || detected.package || scaffold.kotlinPackage(name)
  const targets = scaffold.targets(names, kotlinPackage)

  pkg.name ??= name
  pkg.private ??= true
  pkg.devDependencies = { ...scaffold.devDependencies, ...pkg.devDependencies }

  fs.writeFileSync(manifest, JSON.stringify(pkg, null, 2) + '\n')
  fs.writeFileSync(path.join(base, 'core.js'), scaffold.core)
  fs.writeFileSync(
    path.join(base, 'cable.config.js'),
    scaffold.config({ cores: { core: './core.js' }, targets })
  )

  scaffold.ignore(base)

  status(
    `Set up Cable for ${targets.map((target) => title(target.name)).join(', ')} in ${location(base)}`
  )

  if (!opts.identifier && !detected.package && scaffold.needsPackage(names)) {
    status(`Change the package ${kotlinPackage} in cable.config.js before you ship the app`)
  }

  console.log('\n  npm install\n  npx cable build\n')
}
