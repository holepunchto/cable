const { AbortController, AbortSignal } = require('bare-abort-controller')
const Bundle = require('bare-bundle')
const Refresh = require('bare-refresh')
const RPC = require('bare-rpc')
const { Duplex } = require('bare-stream')
const connect = require('bare-refresh-transport-tcp/connect')

const { RUNTIME } = Refresh.constants.phase

// Run a core from what the dev server sends, and start it again whenever its
// graph is reloaded. The host is started empty, so the first update from the
// server builds the graph. With a `schema`, the core is given the class of its
// role of the schema rather than plain RPC.
module.exports = function dev(opts) {
  const { hosts, port, grace, entry, protocol = null, schema = null } = opts

  return ({ ipc }) => {
    const refresh = new Refresh(new Bundle(), { protocol: offloading(protocol, entry), entry })

    // A single RPC outlives every start of the core, so that no message is cut
    // in half and no request id is used twice across a reload.
    const rpc = schema === null ? plain(ipc, ready) : typed(ipc, schema, ready)

    let session = null
    let queue = Promise.resolve()
    let onready = null
    let warned = false
    let closing = false

    // What the app sends while no core is ready, such as while one is broken,
    // waits for the next one.
    let waiting = []

    ipc.on('data', (data) => {
      if (session !== null) session.ipc.push(data)
    })

    // The exports of the entry that the running core was started from.
    let started = null

    // The old core is stopped before the new one starts, so that it lets go of
    // what the new one needs, such as its storage. A refresh that evaluates the
    // entry again starts the core again too, as a reload does.
    const sync = () => {
      if (refresh.graph === null) return

      const { exports } = refresh.graph

      if (exports === started) return

      started = exports

      queue = queue.then(stop).then(() => run(exports))
    }

    refresh
      .on('dispose', () => {
        started = null
        queue = queue.then(stop)
      })
      .on('reload', sync)
      .on('refresh', sync)

    const connection = keepConnected(refresh, hosts, port)

    // An uncaught error stops the core rather than the worker, and what the app
    // sends waits for the next update to start one again.
    const onuncaught = (err) => {
      refresh.report(err, RUNTIME)

      started = null
      queue = queue.then(stop)
    }

    Bare.on('uncaughtException', onuncaught).on('unhandledRejection', onuncaught)

    function ready() {
      if (session !== null && session.ready) return Promise.resolve(session)

      return new Promise((resolve) => waiting.push(resolve))
    }

    async function run(exports) {
      const fn = typeof exports === 'function' ? exports : exports && exports.default

      if (typeof fn !== 'function') {
        refresh.report(new TypeError('The core must export a start() function'), RUNTIME)
        return
      }

      // Each start of the core registers its handlers and listens on an IPC
      // stream of its own, so that what the old one left behind goes away with
      // it.
      const current = (session = start(ipc, rpc))

      const signal = () => {
        if (current.ready) return

        current.ready = true

        if (session !== current) return

        for (const resolve of waiting) resolve(current)

        waiting = []

        // The app is told that the core is ready the first time, and that it
        // reloaded every time after, so that it can set up what it kept in
        // the core again.
        if (onready === null) ipc.send('reload')
        else onready()

        onready = null
      }

      try {
        const stop = await fn({ ipc: current.ipc, rpc: current.rpc }, signal)

        if (typeof stop === 'function') current.stop = stop

        current.started = true

        signal()
      } catch (err) {
        refresh.report(err, RUNTIME)
      }
    }

    async function stop() {
      const current = session

      session = null

      if (current === null) return

      // Said once, as it holds for every start of the core until it's fixed.
      if (current.started && current.stop === null && !closing && !warned) {
        warned = true

        refresh.report(
          warning(
            'The core returned no stop() function, so what it left open, such as timers, sockets and storage, outlives it and can keep the next one from starting'
          ),
          RUNTIME
        )
      }

      try {
        // A core that takes longer than its grace to stop is left behind, so
        // that it can't hold up the next one and what the app sends to it.
        if (current.stop !== null) await within(current.stop(), grace)
      } catch (err) {
        refresh.report(err, RUNTIME)
      }

      current.end(new Error('The core stopped before it answered'))
    }

    // The app is told the core is ready once it first is.
    return new Promise((resolve) => {
      onready = () =>
        resolve(async () => {
          connection.close()

          Bare.off('uncaughtException', onuncaught).off('unhandledRejection', onuncaught)

          closing = true

          queue = queue.then(stop)

          await queue
        })
    })
  }
}

// What a single start of the core is given in place of the RPC and IPC that
// it shares with the others, as the server does for the bundle in a stowed
// core.
function start(ipc, rpc) {
  let end = null

  const stopped = new Promise((resolve, reject) => {
    end = reject
  })

  stopped.catch(noop)

  const stream = new Duplex({
    write(data, encoding, cb) {
      ipc.write(data)
      cb(null)
    }
  })

  const session = {
    ipc: stream,
    rpc: null,
    stopped,
    stop: null,
    started: false,
    ready: false,
    end(err) {
      end(err)
      cancel(err)
      stream.destroy()
    }
  }

  const cancel = rpc.attach(session)

  return session
}

// Each request goes to the handlers of the core that is ready when it arrives,
// and fails if that core stops before it answers. An event that fails destroys
// the IPC, so it's left to finish instead.
function plain(ipc, ready) {
  const rpc = new RPC(ipc, async (req) => {
    const current = await ready()
    const handled = current.router.route(req)

    await (req.id === undefined ? handled : Promise.race([handled, current.stopped]))
  })

  return {
    attach(session) {
      const router = new RPC.CommandRouter()
      const requests = new Set()

      session.router = router
      session.rpc = {
        get idle() {
          return rpc.idle
        },
        respond: router.respond.bind(router),
        event: (command) => rpc.event(command),
        request(command, opts) {
          const req = rpc.request(command, opts)

          requests.add(req)

          return req
        }
      }

      return (err) => {
        for (const req of requests) req.cancel(err)
      }
    }
  }
}

// The handlers of the class of the role go to those that the core that is
// ready gives to `handle()`, as `plain()` routes requests, and what the core
// requests is aborted once it stops.
function typed(ipc, { Server, serves, sends }, ready) {
  const server = new Server(ipc)
  const handlers = {}

  for (const command of serves) handlers[command.method] = forward(command, ready)

  server.handle(handlers)

  return {
    attach(session) {
      const controller = new AbortController()

      session.handlers = {}
      session.rpc = {
        get rpc() {
          return server.rpc
        },
        handle(handlers) {
          session.handlers = handlers
        }
      }

      for (const { kind, method, request } of sends) {
        if (kind === 'event') {
          session.rpc[method] = (...args) => server[method](...args)
          continue
        }

        // The options of a request follow its data, if it has any.
        const at = request === null ? 0 : 1

        session.rpc[method] = (...args) => {
          args[at] = withSignal(args[at], controller.signal)

          return server[method](...args)
        }
      }

      return (err) => controller.abort(err)
    }
  }
}

function forward(command, ready) {
  const { kind, method, response } = command

  const handle = (current, args) => {
    const handler = current.handlers[method]

    if (typeof handler === 'function') return handler.apply(current.handlers, args)

    const err = new Error(`Unknown command ${command.id}`)

    err.code = 'UNKNOWN_COMMAND'

    throw err
  }

  if (kind === 'event') {
    return async (...args) => {
      const current = await ready()

      if (typeof current.handlers[method] === 'function') await handle(current, args)
    }
  }

  if (response !== null && response.stream) {
    return async function* (...args) {
      const current = await ready()

      yield* until(handle(current, args), current.stopped)
    }
  }

  return async (...args) => {
    const current = await ready()

    return Promise.race([handle(current, args), current.stopped])
  }
}

function withSignal(opts, signal) {
  if (!opts) return { signal }

  return { ...opts, signal: opts.signal ? AbortSignal.any([opts.signal, signal]) : signal }
}

// The values of a response stream end once the core stops, though the core may
// never end them itself.
async function* until(values, stopped) {
  const iterator =
    Symbol.asyncIterator in values ? values[Symbol.asyncIterator]() : values[Symbol.iterator]()

  let done = false

  try {
    while (!done) {
      const next = await Promise.race([iterator.next(), stopped])

      done = next.done

      if (!done) yield next.value
    }
  } finally {
    if (!done && typeof iterator.return === 'function') {
      Promise.resolve(iterator.return()).catch(noop)
    }
  }
}

// The server is reached through whichever of `hosts` answers, such as the
// loopback address from a simulator or the local network from a device, and
// can go away and come back.
function keepConnected(refresh, hosts, port, retry = 1000) {
  let index = 0
  let closed = false
  let socket = null
  let timer = null
  let failures = 0
  let reached = false

  attempt()

  return {
    close() {
      closed = true

      clearTimeout(timer)

      if (socket !== null) socket.destroy()
    }
  }

  function attempt() {
    if (closed) return

    let connected = false

    socket = connect({ host: hosts[index], port })

    refresh.connect(socket)

    socket
      .on('connect', () => {
        connected = true
        reached = true
      })
      .on('error', noop)
      .on('close', () => {
        if (!connected) index = (index + 1) % hosts.length

        // A development build left behind waits for a server that never
        // comes, which is said once every host has been tried.
        if (!reached && ++failures === hosts.length) {
          console.error(
            `Waiting for cable dev on port ${port}, as this is a development build. Start cable dev, or run cable build for a build that runs without it.`
          )
        }

        if (!closed) timer = setTimeout(attempt, retry)
      })
  }
}

function within(promise, ms) {
  const err = warning(`The core did not stop within ${ms} ms, so it was left behind`)

  let timer = null

  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(reject, ms, err)
  })

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

// The stack of a warning would only point into this runtime, not at the core.
function warning(message) {
  const err = new Error(message)

  err.stack = message

  return err
}

function noop() {}

// What the bundle offloads is written next to `entry`, which only a core on
// this machine is given. The protocol of a thread booted from a bundle, such as
// a worker of an app, only knows of the addons of that bundle, so it's told of
// the offloaded files too. They're loaded rather than read, so it need not read
// them.
function offloading(protocol, entry) {
  if (protocol === null || entry === undefined) return protocol

  const dir = entry + '.d/'

  return protocol.extend({
    exists(context, url) {
      return url.href.startsWith(dir) || context.exists(url)
    },

    existsSync(context, url) {
      return url.href.startsWith(dir) || context.existsSync(url)
    }
  })
}
