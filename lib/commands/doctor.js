const fs = require('fs')
const path = require('path')
const { styleText } = require('util')
const stow = require('bare-stow')
const config = require('../config')
const targets = require('../targets')
const wire = require('../wire')
const { MARKER, built } = require('../stow')
const { read } = require('../files')

const OK = 'ok'
const WARN = 'warn'
const FAIL = 'fail'

const colors = { [OK]: 'green', [WARN]: 'yellow', [FAIL]: 'red' }

module.exports = async function doctor(opts = {}) {
  const { base = process.cwd() } = opts

  let failed = false

  for (const [name, checks] of await groups(path.resolve(base))) {
    console.log(name)

    for (const [status, message] of checks) {
      console.log(`  ${styleText(colors[status], status.padEnd(4))}  ${message}`)

      if (status === FAIL) failed = true
    }
  }

  if (failed) process.exitCode = 1
}

async function groups(base) {
  if (!fs.existsSync(path.join(base, 'cable.config.js'))) {
    return [['Project', [[FAIL, `No cable.config.js in ${base}, so the project is not checked`]]]]
  }

  let project

  try {
    project = await config(base, { mode: 'build' })
  } catch (err) {
    return [['Project', [[FAIL, `cable.config.js does not load: ${err.message}`]]]]
  }

  const result = [['Project', [[OK, 'cable.config.js loads'], ...(await cores(project))]]]

  for (const target of project.targets) {
    const checks = [
      ...development(base, target),
      ...unbuilt(base, project, target),
      ...wire.check(project, target),
      ...(toolchains[target.name] ? toolchains[target.name](base) : [])
    ]

    if (checks.length > 0) result.push([target.title, checks])
  }

  return result
}

// Each core must bundle for each target, which finds everything it imports.
// Without targets, it's bundled for Bare.
async function cores(project) {
  const checks = []

  const bare = targets.get('bare')
  const builds =
    project.targets.length > 0
      ? project.targets
      : [{ stow: (core) => bare.stow(bare.options({}), core) }]

  for (const core of project.cores) {
    if (!fs.existsSync(core.entry)) {
      checks.push([FAIL, `Core '${core.name}' has no entry at ${core.entry}`])
      continue
    }

    try {
      for (const target of builds) {
        const { target: provider, ...options } = target.stow(core.name)

        await stow.bundle(core.entry, provider, { ...options, compress: false })
      }

      checks.push([OK, `Core '${core.name}' finds what it imports`])
    } catch (err) {
      checks.push([FAIL, `Core '${core.name}' does not bundle: ${err.message}`])
    }
  }

  return checks
}

// A development build only runs while `cable dev` serves it, so one left
// behind hangs the tests of the app, or the app itself, as it waits for it.
function development(base, target) {
  if (!fs.existsSync(path.join(target.out, MARKER))) return []

  return [
    [
      FAIL,
      `${path.relative(base, target.out)} holds a development build, so run cable build unless cable dev is running`
    ]
  ]
}

// What is built is kept out of git, so a fresh clone of the app has none of
// it until `cable build` runs.
function unbuilt(base, project, target) {
  const missing = built(project, target).filter((file) => !fs.existsSync(file))

  if (missing.length === 0) return [[OK, 'The cores and their resources are built']]

  return [
    [FAIL, `${path.relative(base, missing[0])} is missing, so run cable build to build the cores`]
  ]
}

const toolchains = {
  ios: () => [xcode('iOS')],
  macos: () => [xcode('macOS')],
  android: (base) => [androidSdk(), java(), ...jitpack(base)],
  jvm: (base) => [java(), ...jitpack(base)],
  'react-native': (base) => [
    xcode('iOS'),
    androidSdk(),
    java(),
    ...jitpack(path.join(base, 'android'))
  ],
  expo: () => [xcode('iOS'), androidSdk(), java()],
  python: () => [
    which('python3') || which('python')
      ? [OK, 'Python is installed']
      : [WARN, 'Python is not installed, so the app cannot run']
  ]
}

function xcode(platform) {
  if (process.platform !== 'darwin') {
    return [WARN, `Apps for ${platform} can only be built on macOS`]
  }

  return which('xcodebuild')
    ? [OK, 'Xcode is installed']
    : [WARN, `Xcode is not installed, so the app cannot be built for ${platform}`]
}

function androidSdk() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT

  return sdk && fs.existsSync(sdk)
    ? [OK, `The Android SDK is in ${sdk}`]
    : [WARN, 'ANDROID_HOME does not point to the Android SDK, so the app cannot be built']
}

function java() {
  return which('java')
    ? [OK, 'Java is installed']
    : [WARN, 'Java is not installed, so the app cannot be built']
}

// Bare Kit for Kotlin is published to JitPack, which the Gradle build of the
// app must list among its repositories. A core of its own has no Gradle build
// to check.
function jitpack(dir) {
  const sources = ['settings.gradle', 'settings.gradle.kts', 'build.gradle', 'build.gradle.kts']
    .map((file) => read(path.join(dir, file)))
    .filter(Boolean)

  if (sources.length === 0) return []

  return sources.some((source) => source.includes('jitpack.io'))
    ? [[OK, 'The Gradle build lists JitPack']]
    : [[WARN, 'The Gradle build does not list https://jitpack.io, where Bare Kit is published']]
}

function which(command) {
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : ['']

  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const extension of extensions) {
      if (dir && fs.existsSync(path.join(dir, command + extension))) return true
    }
  }

  return false
}
