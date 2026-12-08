const fs = require('fs')
const path = require('path')
const config = require('./lib/config')
const { MARKER } = require('./lib/stow')

// Resolve the target `name` that the `cable.config.js` in `base` sets.
exports.target = async function target(base, name) {
  const project = await config(base, { mode: 'build' })
  const found = project.targets.find((target) => target.name === name)

  if (found === undefined) {
    throw new Error(`cable.config.js sets no ${name} target, so add one with cable add ${name}`)
  }

  return {
    name,
    out: found.out,
    options: found.options,
    development: fs.existsSync(path.join(found.out, MARKER))
  }
}
