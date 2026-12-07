const RPC = require('bare-rpc')
const { Duplex } = require('bare-stream')

// Start a core in this process, as the worker of a stowed core would, and
// connect an RPC client to it, as the app would. The core is ready once its
// start() resolves or it signals so itself, whichever comes first. The core is
// stopped once the test has ended, unless it was stopped before.
exports.start = async function start(t, core, opts = {}) {
  const { handlers = () => {} } = opts

  const fn = typeof core === 'function' ? core : core && core.default

  if (typeof fn !== 'function') throw new TypeError('The core must export a start() function')

  const [app, worker] = pair()

  const router = new RPC.CommandRouter()
  const server = new RPC(worker, router)

  server.respond = router.respond.bind(router)

  const client = new RPC.CommandRouter()

  handlers(client)

  const rpc = new RPC(app, client)

  let stop = null
  let ready = null

  const signalled = new Promise((resolve) => {
    ready = resolve
  })

  const started = Promise.resolve()
    .then(() => fn({ ipc: worker, rpc: server }, ready))
    .then((result) => {
      if (typeof result === 'function') stop = result
    })

  let stopped = null

  const close = () => {
    if (stopped === null) {
      stopped = Promise.resolve()
        .then(() => stop !== null && stop())
        .finally(() => {
          app.destroy()
          worker.destroy()
        })
    }

    return stopped
  }

  t.teardown(close)

  await Promise.race([started, signalled])

  return { ipc: app, rpc, stop: close }
}

function pair() {
  const a = new Duplex({
    write(data, encoding, cb) {
      b.push(data)
      cb(null)
    },
    final(cb) {
      b.push(null)
      cb(null)
    }
  })

  const b = new Duplex({
    write(data, encoding, cb) {
      a.push(data)
      cb(null)
    },
    final(cb) {
      a.push(null)
      cb(null)
    }
  })

  return [a, b]
}
