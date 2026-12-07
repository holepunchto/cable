const fs = require('fs')
const path = require('path')
const pkg = require('../package')
const targets = require('./targets')

const kotlin = new Set(['android', 'jvm', 'react-native', 'expo'])

exports.devDependencies = {
  cable: `^${pkg.version}`
}

exports.ignored = ['node_modules', '/.cache']

exports.core = `\
module.exports = function start({ rpc }) {
  rpc.respond(1, (req, data) => data)
}
`

exports.config = function config({ cores = null, targets }) {
  let source = 'module.exports = {\n'

  if (cores) {
    const entries = Object.entries(cores).map(([name, entry]) => `${key(name)}: ${quote(entry)}`)

    source += `  cores: { ${entries.join(', ')} },\n`
  }

  source += '  targets: {\n'
  source += targets.map((target) => `    ${entry(target)}`).join(',\n')
  source += '\n  }\n}\n'

  return source
}

// Insert targets at the start of the `targets` of the config, keeping the rest
// of it as written.
exports.addTargets = function addTargets(source, targets) {
  const matches = [...source.matchAll(/^([ \t]*)targets:\s*\{/gm)]

  if (matches.length !== 1) {
    const lines = targets.map((target) => `  ${entry(target)}`).join(',\n')

    throw new Error(
      `Cannot find the targets of cable.config.js, so add these to them:\n\n${lines}\n`
    )
  }

  const [match] = matches
  const indent = match[1] + '  '
  const at = match.index + match[0].length
  const empty = /^\s*\}/.test(source.slice(at))

  const lines = targets.map((target) => `\n${indent}${entry(target)}`).join(',')

  return source.slice(0, at) + lines + (empty ? `\n${match[1]}` : ',') + source.slice(at)
}

// The identifier of an app that none could be found for, which must be
// changed before it ships.
exports.identifier = function identifier(name) {
  return `com.example.${name.replace(/[^a-z0-9]/g, '')}`
}

// Only the targets written in Kotlin are given the identifier.
exports.targets = function resolveTargets(names, identifier) {
  for (const name of names) targets.get(name)

  return [...new Set(names)].map((name) => ({
    name,
    identifier: kotlin.has(name) ? identifier : null
  }))
}

exports.needsIdentifier = function needsIdentifier(names) {
  return names.some((name) => kotlin.has(name))
}

exports.ignore = function ignore(base) {
  const file = path.join(base, '.gitignore')
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const lines = new Set(existing.split(/\r?\n/))
  const missing = exports.ignored.filter((line) => !lines.has(line))

  if (missing.length === 0) return

  const separator = existing === '' || existing.endsWith('\n') ? '' : '\n'

  fs.writeFileSync(file, existing + separator + missing.join('\n') + '\n')
}

// Turn a name into one that npm and every core accept.
exports.slug = function slug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-$/g, '')
}

function entry({ name, identifier }) {
  const options = identifier ? `, options: { identifier: ${quote(identifier)} }` : ''

  return `${key(name)}: { out: ${quote(`cable/${name}`)}${options} }`
}

function key(name) {
  return /^[a-z]+$/.test(name) ? name : quote(name)
}

function quote(value) {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
}
