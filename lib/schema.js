const path = require('path')
const generate = require('bare-rpc-schema/javascript')
const provider = require('bare-stow/rpc/bare-rpc-schema')
const load = require('./load')

// The RPC library of a core, which is `bare-rpc` unless the core has a schema,
// given as one or as the path of a module exporting one.
exports.rpc = async function rpc(base, core, schema) {
  if (schema === undefined || schema === null) return { name: 'bare-rpc', options: undefined }

  try {
    if (typeof schema === 'string') schema = await load(path.resolve(base, schema))

    checkModules(schema)

    return { name: 'bare-rpc-schema', options: provider.options({ schema }) }
  } catch (err) {
    throw new Error(`The schema of core '${core}' does not load: ${err.message}`)
  }
}

// The commands that `role` serves and those it sends, with the path of the
// method each one is in JavaScript, such as `['blobs', 'put']`.
exports.commands = function commands(schema, role) {
  const all = schema.toJSON().commands.map((command) => {
    const path = command.name.split('/').map(camel)

    return { ...command, path, method: path.join('.') }
  })

  return {
    serves: all.filter((command) => command.server === role),
    sends: all.filter((command) => command.client === role)
  }
}

// The JavaScript module of the classes of the roles, which imports `bare-rpc`
// and `compact-encoding` with `imports`.
exports.source = function source(schema, imports = {}) {
  return generate(schema, { module: 'cjs', imports }).source
}

exports.className = generate.className

// A module that an app plugs into its core must work without changes to the
// app, so it may only send the app events, which the app may leave unhandled.
function checkModules(schema) {
  const [app] = schema.roles

  for (const command of schema.toJSON().commands) {
    if (command.kind === 'request' && command.server === app && command.name.includes('/')) {
      throw new Error(
        `Command '${command.name}' is a request that the app answers, but a namespace may only send the app events`
      )
    }
  }
}

function camel(name) {
  return name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())
}
