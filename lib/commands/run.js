const config = require('../config')
const select = require('../select')
const local = require('../local')

// Run the core until it exits, or until `signal` is aborted, which stops it.
module.exports = async function* run(opts = {}) {
  const { base = process.cwd(), core: name, signal = null, stdio } = opts

  const project = await config(base, { mode: 'run' })
  const core = select.core(project.cores, name)

  yield { type: 'start', core: core.name }

  const { ipc } = await local.start(project, {
    base,
    kind: 'run',
    name: core.name,
    entry: core.entry,
    rpc: core.rpc,
    stdio
  })

  yield { type: 'started', core: core.name }

  const exited = local.exited(ipc)
  const stopped = aborted(signal)

  try {
    const code = await Promise.race([exited, stopped.promise])

    if (code !== null) yield { type: 'exit', core: core.name, code }
  } finally {
    stopped.dispose()

    if (signal !== null && signal.aborted) {
      await ipc.terminate()
      await exited.catch(() => {})
    }
  }
}

// Resolves with `null` once `signal` is aborted.
function aborted(signal) {
  if (signal === null) return { promise: new Promise(() => {}), dispose() {} }

  let onabort = null

  const promise = new Promise((resolve) => {
    onabort = () => resolve(null)

    if (signal.aborted) onabort()
    else signal.addEventListener('abort', onabort, { once: true })
  })

  return { promise, dispose: () => signal.removeEventListener('abort', onabort) }
}
