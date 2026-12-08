const config = require('../config')
const select = require('../select')
const stow = require('../stow')

module.exports = async function* build(opts = {}) {
  const { base = process.cwd(), targets: names } = opts

  const project = await config(base, { mode: 'build' })

  if (project.targets.length === 0) {
    throw new Error('cable.config.js sets no targets, so add one with cable add')
  }

  for (const target of select(project.targets, names, 'Target')) {
    yield* stow.target(project, target)
  }
}
