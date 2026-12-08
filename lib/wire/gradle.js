const fs = require('fs')
const path = require('path')
const { relative, subdirectories, read } = require('../files')
const { change, step } = require('./events')

const OK = 'ok'
const FAIL = 'fail'

// The modules of the cores and the resources are listed in two scripts that
// Cable writes, which the settings and the app module of the Gradle build each
// apply with a line added to their end. The modules are projects of their own,
// under `:cable` so that their names don't clash with those of the app.
exports.write = function write(project, target, wiring) {
  const dir = exports.generate(project, target, wiring)
  const messages = []

  for (const hook of hooks(project, wiring, dir)) {
    if (hook.file === null) {
      messages.push(step(hook.step))
    } else if (!applied(hook)) {
      const source = read(hook.file)
      const separator = source === '' || source.endsWith('\n') ? '' : '\n'

      fs.writeFileSync(hook.file, source + separator + '\n' + line(hook) + '\n')
      messages.push(change(`Applied ${hook.script} in ${relative(project.base, hook.file)}`))
    }
  }

  return messages
}

// Write the scripts that include the modules and depend on them, and return
// their directory.
exports.generate = function generate(project, target, wiring) {
  const dir = path.join(target.out, wiring.dir)
  const root = path.join(project.base, wiring.dir)
  const modules = [
    ...(wiring.cores
      ? project.cores.map((core) => ({ name: core.name, dir: target.coreDir(core.name) }))
      : []),
    ...(wiring.resources ?? []).map((name) => ({ name, dir: path.join(dir, name) }))
  ]

  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'include.gradle'), include(root, dir, modules))
  fs.writeFileSync(path.join(dir, 'dependencies.gradle'), dependencies(modules))

  return dir
}

exports.files = function files(wiring) {
  return [path.join(wiring.dir, 'include.gradle'), path.join(wiring.dir, 'dependencies.gradle')]
}

exports.check = function check(project, target, wiring) {
  const dir = path.join(target.out, wiring.dir)

  return hooks(project, wiring, dir).map((hook) => {
    if (hook.file === null) return [FAIL, hook.step]

    const file = relative(project.base, hook.file)

    return applied(hook)
      ? [OK, `${file} applies ${hook.script}`]
      : [FAIL, `${file} does not apply ${hook.script}, so run cable build`]
  })
}

function include(root, dir, modules) {
  const lines = [
    "include ':cable'",
    `project(':cable').projectDir = new File(settingsDir, ${quote(relative(root, dir))})`
  ]

  for (const module of modules) {
    lines.push(
      '',
      `include ':cable:${module.name}'`,
      `project(':cable:${module.name}').projectDir = new File(settingsDir, ${quote(relative(root, module.dir))})`
    )
  }

  return lines.join('\n') + '\n'
}

function dependencies(modules) {
  const lines = modules.map(({ name }) => `  implementation project(':cable:${name}')`)

  return `dependencies {\n${lines.join('\n')}\n}\n`
}

// The settings apply the script that includes the modules, and the app module
// the one that depends on them. A missing file is left to the app.
function hooks(project, wiring, dir) {
  const root = path.join(project.base, wiring.dir)
  const settings = buildFile(root, 'settings')
  const app = appModule(root, wiring.app)

  return [
    {
      file: settings,
      script: 'include.gradle',
      path: settings && relative(path.dirname(settings), path.join(dir, 'include.gradle')),
      step: `Apply ${relative(project.base, path.join(dir, 'include.gradle'))} in the settings of the Gradle build`
    },
    {
      file: app,
      script: 'dependencies.gradle',
      path: app && relative(path.dirname(app), path.join(dir, 'dependencies.gradle')),
      step: `Apply ${relative(project.base, path.join(dir, 'dependencies.gradle'))} in the build of the app module`
    }
  ]
}

function applied(hook) {
  return read(hook.file).includes(hook.path)
}

function line(hook) {
  return hook.file.endsWith('.kts')
    ? `apply(from = ${JSON.stringify(hook.path)})`
    : `apply from: ${quote(hook.path)}`
}

function buildFile(dir, name) {
  for (const file of [`${name}.gradle`, `${name}.gradle.kts`]) {
    if (fs.existsSync(path.join(dir, file))) return path.join(dir, file)
  }

  return null
}

// The app module of an Android app is the one that applies the application
// plugin. A JVM app is either the build itself or its `app` module.
function appModule(root, kind) {
  if (kind === 'jvm') return buildFile(path.join(root, 'app'), 'build') || buildFile(root, 'build')

  for (const dir of [path.join(root, 'app'), ...subdirectories(root), root]) {
    const file = buildFile(dir, 'build')

    if (file && /android\.application/.test(read(file))) return file
  }

  return null
}

function quote(value) {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`
}
