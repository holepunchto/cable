const fs = require('fs')
const path = require('path')
const config = require('../config')
const local = require('../local')
const stow = require('../stow')

const extensions = ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts']

module.exports = async function* test(opts = {}) {
  const { base = process.cwd(), entry = 'test', engine } = opts

  const project = await config(base, { mode: 'test' })
  const file = resolve(path.resolve(base, entry))

  // The tests are loaded by an entry of their own that lets the process exit
  // once nothing is left to run, as the IPC would otherwise keep it going.
  const wrapper = path.join(path.dirname(file), 'cable.test.cjs')
  const source = `\
module.exports = function start() {
  Bare.IPC.unref()

  require(${JSON.stringify('./' + path.basename(file))})
}
`

  const { ipc } = await local.start(project, {
    base,
    kind: 'test',
    name: 'test',
    entry: wrapper,
    engine,
    server: false,
    readModule: stow.readModule({ [wrapper]: source })
  })

  yield { type: 'exit', code: await local.exited(ipc) }
}

// The entry is found as `require()` would find it, with any of the extensions
// of a module.
function resolve(entry) {
  const candidates = [
    entry,
    ...extensions.map((extension) => entry + extension),
    ...extensions.map((extension) => path.join(entry, 'index' + extension))
  ]

  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  }

  throw new Error(`Cannot find the tests at ${entry}`)
}
