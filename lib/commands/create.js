const fs = require('fs')
const path = require('path')
const scaffold = require('../scaffold')
const { status, location } = require('../output')

module.exports = function create(opts = {}) {
  const { dir, targets: given = [] } = opts

  const base = path.resolve(dir)

  if (fs.existsSync(base) && fs.readdirSync(base).length > 0) {
    throw new Error(`${dir} is not empty`)
  }

  const name = scaffold.slug(opts.name || path.basename(base))

  if (name === '') throw new Error(`Cannot name a core after '${opts.name || dir}'`)

  const names = given.length > 0 ? given : ['node']
  const kotlinPackage = opts.identifier || scaffold.kotlinPackage(name)
  const targets = scaffold.targets(names, kotlinPackage)

  const pkg = {
    name,
    version: '1.0.0',
    main: 'index.js',
    devDependencies: scaffold.devDependencies
  }

  fs.mkdirSync(base, { recursive: true })

  fs.writeFileSync(path.join(base, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  fs.writeFileSync(path.join(base, 'index.js'), scaffold.core)
  fs.writeFileSync(path.join(base, 'cable.config.js'), scaffold.config({ targets }))

  scaffold.ignore(base)

  status(`Created ${name} in ${location(base)}`)

  if (!opts.identifier && scaffold.needsPackage(names)) {
    status(`Change the package ${kotlinPackage} in cable.config.js before you ship the core`)
  }

  console.log(`\n  cd ${location(base)}\n  npm install\n  npx cable build\n`)
}
