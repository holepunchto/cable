const fs = require('fs')
const path = require('path')
const { subdirectories, readdir, read, readJSON } = require('./files')

// Tell what kinds of app live in `base` from the files that each leaves
// behind, along with the identifier of an Android app.
module.exports = function detect(base) {
  const targets = []

  const pkg = readJSON(path.join(base, 'package.json'))

  if (pkg) targets.push(javascript(pkg))

  const react = targets.includes('react-native') || targets.includes('expo')
  const gradle = gradleFiles(base, react ? ['android/app'] : ['', 'app'])

  // The native projects of a React Native app are its own.
  if (!react) {
    targets.push(...apple(base))

    if (gradle.length > 0) {
      const android = gradle.some((source) => /android\.(application|library)/.test(source))

      targets.push(android ? 'android' : 'jvm')
    }
  }

  if (
    ['pyproject.toml', 'setup.py', 'requirements.txt'].some((file) =>
      fs.existsSync(path.join(base, file))
    )
  ) {
    targets.push('python')
  }

  return { targets, identifier: expoPackage(base) || kotlinPackage(gradle) }
}

function javascript(pkg) {
  const dependencies = { ...pkg.dependencies, ...pkg.devDependencies }

  if ('expo' in dependencies) return 'expo'
  if ('react-native' in dependencies) return 'react-native'
  if ('pear-runtime' in dependencies || 'pear' in pkg) return 'pear'
  if ('electron' in dependencies) return 'electron'

  return 'node'
}

function apple(base) {
  const found = new Set()

  for (const dir of [base, ...subdirectories(base)]) {
    for (const entry of readdir(dir)) {
      if (!entry.endsWith('.xcodeproj')) continue

      const source = read(path.join(dir, entry, 'project.pbxproj'))

      if (/SDKROOT = iphoneos;/.test(source)) found.add('ios')
      if (/SDKROOT = macosx;/.test(source)) found.add('macos')
    }
  }

  const manifest = read(path.join(base, 'Package.swift'))

  if (/\.iOS\(/.test(manifest)) found.add('ios')
  if (/\.macOS\(/.test(manifest)) found.add('macos')

  return [...found]
}

function gradleFiles(base, dirs) {
  const sources = []

  for (const dir of dirs) {
    for (const file of ['build.gradle', 'build.gradle.kts']) {
      const source = read(path.join(base, dir, file))

      if (source) sources.push(source)
    }
  }

  return sources
}

function expoPackage(base) {
  const app = readJSON(path.join(base, 'app.json'))

  return (app?.expo ?? app)?.android?.package ?? null
}

function kotlinPackage(sources) {
  for (const key of ['namespace', 'applicationId']) {
    for (const source of sources) {
      const match = source.match(new RegExp(`${key}\\s*=?\\s*["']([\\w.]+)["']`))

      if (match) return match[1]
    }
  }

  return null
}
