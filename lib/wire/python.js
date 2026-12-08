const { spawnSync } = require('child_process')
const { pathToFileURL } = require('url')
const python = require('bare-stow/language/python')
const { relative } = require('../files')
const wire = require('./events')

const OK = 'ok'
const FAIL = 'fail'

// Python has no one way to depend on a local package, so installing the cores
// is left to the app, and only checked here.
exports.write = function write(project, target) {
  const missing = uninstalled(project, target)

  return missing.length === 0 ? [] : [wire.step(step(project, target, missing))]
}

exports.check = function check(project, target) {
  const missing = uninstalled(project, target)

  return [
    missing.length === 0 ? [OK, 'Python finds the cores'] : [FAIL, step(project, target, missing)]
  ]
}

function uninstalled(project, target) {
  return project.cores.filter((core) => !installed(project.base, module(target, core)))
}

function module(target, core) {
  return python.layout(pathToFileURL(target.coreDir(core.name) + '/')).name
}

function installed(base, name) {
  for (const command of ['python3', 'python']) {
    const result = spawnSync(
      command,
      [
        '-c',
        'import importlib.util, sys; sys.exit(importlib.util.find_spec(sys.argv[1]) is None)',
        name
      ],
      { cwd: base, stdio: 'ignore' }
    )

    if (result.error) continue

    return result.status === 0
  }

  return false
}

function step(project, target, cores) {
  const dirs = cores.map((core) => relative(project.base, target.coreDir(core.name)))

  return `Install the cores into the Python environment of the app, such as with pip install ${dirs.map((dir) => `-e ${dir}`).join(' ')}`
}
