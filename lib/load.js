const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const { readJSON } = require('./files')

// Load a module of the app, such as its config, again whenever it has changed,
// and resolve with its default export. An ES module can't be dropped from the
// cache, so it's imported again under the time it was changed.
module.exports = async function load(file) {
  let loaded

  if (isModule(file)) {
    const url = pathToFileURL(file)

    url.searchParams.set('mtime', fs.statSync(file).mtimeMs)

    loaded = await import(url.href)
  } else {
    delete require.cache[file]

    loaded = require(file)
  }

  return loaded !== null && typeof loaded === 'object' && 'default' in loaded
    ? loaded.default
    : loaded
}

// Whether the package of the app makes `.js` files ES modules.
module.exports.esm = esm

function isModule(file) {
  if (file.endsWith('.mjs')) return true
  if (file.endsWith('.cjs')) return false

  return esm(path.dirname(file))
}

function esm(dir) {
  for (;;) {
    const pkg = readJSON(path.join(dir, 'package.json'))

    if (pkg !== null) return pkg.type === 'module'

    if (dir === path.dirname(dir)) return false

    dir = path.dirname(dir)
  }
}
