const RPC = require('bare-rpc')
const c = require('compact-encoding')
const generate = require('bare-rpc-schema/javascript')
const { Duplex } = require('bare-stream')

// Start a core in this process, as the worker of a stowed core would, and
// connect an RPC client to it, as the app would. The core is ready once its
// start() resolves or it signals so itself, whichever comes first. The core is
// stopped once the test has ended, unless it was stopped before.
exports.start = async function start(t, core, opts = {}) {
  const { schema = null, handlers = null } = opts

  const fn = typeof core === 'function' ? core : core && core.default

  if (typeof fn !== 'function') throw new TypeError('The core must export a start() function')

  const [app, worker] = pair()
  const { server, rpc } =
    schema === null ? plain(app, worker, handlers) : typed(app, worker, schema, handlers)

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

function plain(app, worker, handlers) {
  const router = new RPC.CommandRouter()
  const server = new RPC(worker, router)

  server.respond = router.respond.bind(router)

  const client = new RPC.CommandRouter()

  if (handlers !== null) handlers(client)

  return { server, rpc: new RPC(app, client) }
}

// The app takes the first role of the schema and the core the second, as they
// do in a stowed core.
function typed(app, worker, schema, handlers) {
  const classes = load(generate(schema, { module: 'cjs' }).source)
  const [Client, Server] = schema.toJSON().roles.map((role) => classes[generate.className(role)])

  return { server: new Server(worker), rpc: new Client(app, handlers) }
}

// The classes are generated as the tests run, as the schema is only known
// then, so there is no module on disk to require.
function load(source) {
  const modules = { 'bare-rpc': RPC, 'compact-encoding': c }
  const module = { exports: {} }

  new Function('require', 'module', 'exports', source)(
    (name) => modules[name],
    module,
    module.exports
  )

  return module.exports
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
