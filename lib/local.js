const fs = require('fs')
const path = require('path')
const stow = require('bare-stow')
const sidecar = require('bare-stow/target/bare-sidecar')
const { drain } = require('./stow')
const { cache } = require('./files')

// A bundle meant for a smaller engine is lowered as it would be for it, though
// it still runs on V8.
const engines = {
  v8: {},
  javascriptcore: { syntax: 'es2021', modules: 'cjs' },
  quickjs: { syntax: 'es2024', modules: 'cjs' }
}

// Stow `entry` for this machine into the cache, and start it through its
// harness in a sidecar.
exports.start = async function start(project, opts) {
  const {
    base,
    kind,
    name,
    entry,
    rpc = { name: 'bare-rpc' },
    readModule,
    engine = 'v8',
    server = true,
    handlers,
    stdio
  } = opts

  if (!Object.hasOwn(engines, engine)) {
    const names = Object.keys(engines).map((name) => `'${name}'`)

    throw new Error(`Engine must be ${names.join(', ')}, got '${engine}'`)
  }

  const out = cache(base, kind, name)

  await drain(
    stow(entry, { ...sidecar, ...engines[engine] }, out, {
      languageOptions: { module: 'cjs' },
      hosts: [`${process.platform}-${process.arch}`],
      client: rpc.name,
      server: server ? rpc.name : undefined,
      rpcOptions: rpc.options,
      compress: false,
      transforms: project.transforms,
      transformOptions: project.transformOptions,
      readModule
    })
  )

  await linkDependencies(out)

  const harness = path.join(out, 'index.js')

  delete require.cache[harness]

  return require(harness).start({ handlers, stdio })
}

// Resolve with the exit code of the core once it has gone, failing with what
// it reported if it failed.
exports.exited = function exited(ipc) {
  return new Promise((resolve, reject) => {
    let code = null
    let error = null

    ipc
      .on('exit', (exitCode) => {
        code = exitCode
      })
      .on('error', (err) => {
        error = err
      })
      .on('close', () => (error ? reject(error) : resolve(code ?? 0)))
  })
}

// The harness imports what its manifest declares, which the app would install.
// Here it's found among the dependencies of Cable instead.
async function linkDependencies(out) {
  const pkg = JSON.parse(await fs.promises.readFile(path.join(out, 'package.json'), 'utf8'))
  const dir = path.join(out, 'node_modules')

  for (const name of Object.keys(pkg.dependencies || {})) {
    const link = path.join(dir, name)

    await fs.promises.rm(link, { recursive: true, force: true })
    await fs.promises.mkdir(path.dirname(link), { recursive: true })
    await fs.promises.symlink(packageDir(name), link, 'junction')
  }
}

function packageDir(name) {
  for (let dir = path.dirname(require.resolve(name)); ; dir = path.dirname(dir)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))

      if (pkg.name === name) return dir
    } catch {}

    if (dir === path.dirname(dir)) throw new Error(`Cannot find the package of ${name}`)
  }
}
