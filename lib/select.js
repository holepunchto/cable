// Pick the targets or cores of the project with the given names, or all of
// them if none are given.
module.exports = function select(items, names = [], kind) {
  for (const name of names) {
    if (!items.some((item) => item.name === name)) {
      throw new Error(`${kind} '${name}' is not set in cable.config.js`)
    }
  }

  return items.filter((item) => names.length === 0 || names.includes(item.name))
}

// Pick the core with the given name, or the only one if there is just one.
module.exports.core = function core(cores, name) {
  if (name) return module.exports(cores, [name], 'Core')[0]

  if (cores.length > 1) {
    throw new Error('cable.config.js sets more than one core, so name one with --core')
  }

  return cores[0]
}
