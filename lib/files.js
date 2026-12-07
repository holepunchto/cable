const fs = require('fs')
const path = require('path')

// What Cable builds that neither ships nor is used by the app, kept apart from
// the caches of other tools.
exports.cache = function cache(base, ...parts) {
  return path.join(base, '.cache', 'cable', ...parts)
}

// The directories of `dir` that may hold a project of the app.
exports.subdirectories = function subdirectories(dir) {
  return exports
    .readdir(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .filter((entry) => entry.name !== 'node_modules')
    .map((entry) => path.join(dir, entry.name))
}

exports.readdir = function readdir(dir, opts) {
  try {
    return fs.readdirSync(dir, opts)
  } catch {
    return []
  }
}

exports.read = function read(file) {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

exports.readJSON = function readJSON(file) {
  const source = exports.read(file)

  return source ? JSON.parse(source) : null
}

// A path written into a file of the app is separated by `/` on every platform.
exports.relative = function relative(from, to) {
  return path.relative(from, to).split(path.sep).join('/')
}
