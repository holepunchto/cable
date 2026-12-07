const config = require('../config')
const select = require('../select')
const local = require('../local')
const onexit = require('../exit')
const { status } = require('../output')

module.exports = async function run(opts = {}) {
  const { base = process.cwd(), core: name } = opts

  const project = await config(base, { mode: 'run' })
  const core = select.core(project.cores, name)

  status(`Starting ${core.name}`)

  const { ipc } = await local.start(project, {
    base,
    kind: 'run',
    name: core.name,
    entry: core.entry
  })

  status(`Started ${core.name}`)

  let stopping = false

  onexit(() => {
    stopping = true

    ipc.terminate()
  })

  const code = await local.exited(ipc)

  if (stopping) return

  status(`${core.name} exited with code ${code}`)

  process.exitCode = code
}
