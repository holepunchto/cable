const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')
const swift = require('bare-stow/language/swift')
const { relative, subdirectories, readdir, read } = require('../files')
const wire = require('./events')

const OK = 'ok'
const FAIL = 'fail'

// The cores and the resources are brought together in a single package, which
// the app adds once by hand, as Cable doesn't edit Xcode projects.
exports.write = function write(project, target, wiring) {
  const dir = exports.generate(project, target, wiring)

  return added(project, wiring, dir) ? [] : [wire.step(step(project, dir))]
}

// Write the package that brings the cores and the resources together, and
// return its directory.
exports.generate = function generate(project, target, wiring) {
  const dir = path.join(target.out, wiring.dir)
  const modules = packages(project, target, wiring, dir).map((location) => ({
    path: relative(dir, location),
    identity: path.basename(location).toLowerCase(),
    module: module(location)
  }))

  fs.mkdirSync(path.join(dir, 'Sources', 'Cable'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'Package.swift'), manifest(wiring, modules))
  fs.writeFileSync(
    path.join(dir, 'Sources', 'Cable', 'Cable.swift'),
    modules.map(({ module }) => `@_exported import ${module}\n`).join('')
  )

  return dir
}

exports.files = function files(wiring) {
  return [path.join(wiring.dir, 'Package.swift'), path.join(wiring.dir, 'Sources', 'Cable')]
}

exports.check = function check(project, target, wiring) {
  const dir = path.join(target.out, wiring.dir)

  return [
    added(project, wiring, dir)
      ? [OK, `The app adds the package in ${relative(project.base, dir)}`]
      : [FAIL, step(project, dir)]
  ]
}

function packages(project, target, wiring, dir) {
  return [
    ...(wiring.cores ? project.cores.map((core) => target.coreDir(core.name)) : []),
    ...(wiring.resources ?? []).map((name) => path.join(dir, name))
  ]
}

function module(location) {
  return swift.layout(pathToFileURL(location + '/')).name
}

function manifest(wiring, modules) {
  const packages = modules.map(({ path }) => `    .package(path: ${JSON.stringify(path)}),`)

  // A local package is identified by the name of its directory, in lowercase.
  const products = modules.map(
    ({ identity, module }) =>
      `        .product(name: ${JSON.stringify(module)}, package: ${JSON.stringify(identity)}),`
  )

  return `\
// swift-tools-version: 5.10
import PackageDescription

let package = Package(
  name: "Cable",
  platforms: [${wiring.platform}],
  products: [
    .library(name: "Cable", targets: ["Cable"])
  ],
  dependencies: [
${packages.join('\n')}
  ],
  targets: [
    .target(
      name: "Cable",
      dependencies: [
${products.join('\n')}
      ]
    )
  ]
)
`
}

// An Xcode project refers to a local package by its path from the directory of
// the project, and a package manifest by its path from the manifest.
function added(project, wiring, dir) {
  const root = path.join(project.base, wiring.dir)

  for (const parent of [root, ...subdirectories(root)]) {
    for (const entry of readdir(parent)) {
      if (!entry.endsWith('.xcodeproj')) continue

      const source = read(path.join(parent, entry, 'project.pbxproj'))
      const reference = relative(parent, dir)

      if (
        source.includes(`relativePath = ${reference};`) ||
        source.includes(`relativePath = "${reference}";`)
      ) {
        return true
      }
    }
  }

  return read(path.join(root, 'Package.swift')).includes(`path: "${relative(root, dir)}"`)
}

function step(project, dir) {
  return `Add the local package in ${relative(project.base, dir)} to the app in Xcode, and its Cable library to the app target`
}
