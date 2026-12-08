const fs = require('fs')
const path = require('path')
const config = require('../config')
const detect = require('../detect')
const scaffold = require('../scaffold')

module.exports = async function* add(opts = {}) {
  const { base = process.cwd(), targets: names } = opts

  const project = await config(base, { mode: 'build' })

  for (const name of names) {
    if (project.targets.some((target) => target.name === name)) {
      throw new Error(`Target '${name}' is already set in cable.config.js`)
    }
  }

  const known =
    project.targets.map((target) => target.options.identifier).find(Boolean) ||
    detect(base).identifier

  const identifier = opts.identifier || known || scaffold.identifier(project.cores[0].name)
  const targets = scaffold.targets(names, identifier)

  const file = path.join(base, 'cable.config.js')

  fs.writeFileSync(file, scaffold.addTargets(fs.readFileSync(file, 'utf8'), targets))

  yield { type: 'add', targets: targets.map((target) => target.name) }

  if (!opts.identifier && !known && scaffold.needsIdentifier(names)) {
    yield { type: 'identifier', identifier }
  }
}
