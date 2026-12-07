const fs = require('fs')
const path = require('path')
const config = require('../config')
const detect = require('../detect')
const scaffold = require('../scaffold')
const { title } = require('../targets')
const { status } = require('../output')

module.exports = async function add(opts = {}) {
  const { base = process.cwd(), targets: names } = opts

  const project = await config(base, { mode: 'build' })

  for (const name of names) {
    if (project.targets.some((target) => target.name === name)) {
      throw new Error(`Target '${name}' is already set in cable.config.js`)
    }
  }

  const known =
    project.targets.map((target) => target.options.package).find(Boolean) || detect(base).package

  const kotlinPackage = opts.identifier || known || scaffold.kotlinPackage(project.cores[0].name)
  const targets = scaffold.targets(names, kotlinPackage)

  const file = path.join(base, 'cable.config.js')

  fs.writeFileSync(file, scaffold.addTargets(fs.readFileSync(file, 'utf8'), targets))

  status(`Added ${targets.map((target) => title(target.name)).join(', ')} to cable.config.js`)

  if (!opts.identifier && !known && scaffold.needsPackage(names)) {
    status(`Change the package ${kotlinPackage} in cable.config.js before you ship the app`)
  }
}
