const fs = require('fs')
const path = require('path')
const { relative, readJSON } = require('../files')
const { change, step } = require('./events')

const OK = 'ok'
const FAIL = 'fail'

// The app depends on the package of each core, and on the packages that the
// packages of the cores need it to depend on itself, such as those that React
// Native only links for the direct dependencies of the app.
exports.write = function write(project, target, wiring) {
  const file = path.join(project.base, 'package.json')

  if (!fs.existsSync(file)) {
    return [
      step(
        `Create package.json in ${project.base}, so that the cores of ${target.title} can be added to it`
      )
    ]
  }

  const source = fs.readFileSync(file, 'utf8')
  const pkg = JSON.parse(source)
  const dependencies = { ...pkg.dependencies }
  const all = { ...pkg.dependencies, ...pkg.devDependencies }
  const prefix = directory(project, target)
  const cores = expected(project, target)
  const messages = []

  for (const [name, value] of Object.entries(dependencies)) {
    if (ours(value, prefix) && !(name in cores)) {
      delete dependencies[name]
      messages.push(change(`Removed ${name} from package.json`))
    }
  }

  for (const [name, value] of Object.entries(cores)) {
    if (all[name] === value) continue

    if (name in all && !ours(dependencies[name], prefix)) {
      throw new Error(`package.json already depends on '${name}', so rename the core`)
    }

    messages.push(
      change(name in all ? `Updated ${name} in package.json` : `Added ${name} to package.json`)
    )
    dependencies[name] = value
  }

  for (const name of wiring.requires) {
    if (name in all) continue

    const version = required(project, target, name)

    if (version === null) continue

    dependencies[name] = version
    messages.push(change(`Added ${name} to package.json`))
  }

  if (messages.length === 0) return []

  pkg.dependencies = sort(dependencies)

  fs.writeFileSync(file, JSON.stringify(pkg, null, indent(source)) + '\n')

  return [...messages, step('Run npm install to install them')]
}

exports.check = function check(project, target, wiring) {
  const pkg = readJSON(path.join(project.base, 'package.json')) || {}
  const all = { ...pkg.dependencies, ...pkg.devDependencies }

  const missing = Object.entries(expected(project, target))
    .filter(([name, value]) => all[name] !== value)
    .map(([name]) => name)

  const checks = [
    missing.length === 0
      ? [OK, 'package.json depends on the cores']
      : [FAIL, `package.json does not depend on ${missing.join(', ')}, so run cable build`]
  ]

  for (const name of wiring.requires) {
    checks.push(
      name in all
        ? [OK, `package.json depends on ${name}`]
        : [FAIL, `package.json does not depend on ${name}, so run cable build`]
    )
  }

  return checks
}

function expected(project, target) {
  return Object.fromEntries(
    project.cores.map((core) => [
      core.name,
      `file:${relative(project.base, target.coreDir(core.name))}`
    ])
  )
}

function ours(value, prefix) {
  return typeof value === 'string' && value.startsWith(prefix)
}

function directory(project, target) {
  return `file:${relative(project.base, target.out)}/`
}

// The version that the packages of the cores ask for.
function required(project, target, name) {
  for (const core of project.cores) {
    const pkg = readJSON(path.join(target.coreDir(core.name), 'package.json'))
    const version = pkg?.dependencies?.[name]

    if (version) return version
  }

  return null
}

function sort(object) {
  return Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

function indent(source) {
  const match = source.match(/^([ \t]+)"/m)

  return match ? match[1] : 2
}
