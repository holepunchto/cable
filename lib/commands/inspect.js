const fs = require('fs')
const { fileURLToPath } = require('url')
const config = require('../config')
const select = require('../select')
const stow = require('../stow')
const { title } = require('../targets')
const { relative, cache } = require('../files')

module.exports = async function inspect(opts = {}) {
  const { base = process.cwd(), targets, cores, files = false, json = false } = opts

  const project = await config(base, { mode: 'build' })

  const reports = []

  for (const target of select(project.targets, targets, 'Target')) {
    for (const core of select(project.cores, cores, 'Core')) {
      reports.push(await report(base, project, target, core))
    }
  }

  if (json) console.log(JSON.stringify(reports, null, 2))
  else print(reports, { files })
}

// The bundle is read as it's packed, before the transforms of the project
// change it, and stowed into the cache to measure what it ships as.
async function report(base, project, target, core) {
  let packed = null

  const capture = {
    name: 'cable-inspect',
    transform(bundle, context) {
      packed = describe(base, bundle, context)

      return bundle
    }
  }

  const out = cache(base, 'inspect', target.name, core.name)

  let size = 0

  for await (const artifact of stow.core(project, target, core, out, { transforms: [capture] })) {
    if (artifact.type === 'bundle') size = fs.statSync(artifact.url).size
  }

  return { core: core.name, target: target.name, size, ...packed }
}

function describe(base, bundle, context) {
  const files = []
  const addons = stow.addons(bundle)

  for (const key of bundle.keys()) {
    files.push({ path: relative(base, fileURLToPath(key)), size: bundle.size(key) })
  }

  files.sort((a, b) => b.size - a.size || a.path.localeCompare(b.path))
  addons.sort((a, b) => a.name.localeCompare(b.name))

  return {
    runtime: { target: context.target, language: context.language },
    hosts: context.hosts,
    files,
    addons,
    assets: bundle.assets.map((url) => relative(base, fileURLToPath(url)))
  }
}

const languages = { javascript: 'JavaScript', kotlin: 'Kotlin', python: 'Python', swift: 'Swift' }

function print(reports, opts) {
  for (const [i, report] of reports.entries()) {
    if (i > 0) console.log()

    const source = report.files.reduce((size, file) => size + file.size, 0)

    const rows = [
      ['Target', `${report.runtime.target} with a ${languages[report.runtime.language]} harness`],
      ['Hosts', report.hosts.join(', ')],
      ['Bundle', `${bytes(report.size)}, from ${report.files.length} files of ${bytes(source)}`],
      ['Addons', list(report.addons.map((addon) => `${addon.name} ${addon.version}`))],
      ['Assets', list(report.assets)]
    ]

    console.log(`${report.core} for ${title(report.target)}`)

    for (const [name, value] of rows) console.log(`  ${name.padEnd(8)}${value}`)

    if (opts.files) {
      console.log('  Files')

      for (const file of report.files) {
        console.log(`    ${bytes(file.size).padStart(9)}  ${file.path}`)
      }
    }
  }
}

function list(items) {
  return items.length > 0 ? items.join(', ') : 'None'
}

function bytes(n) {
  return n < 1000 ? `${n} B` : `${(n / 1000).toFixed(1)} kB`
}
