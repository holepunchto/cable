const fs = require('fs')
const path = require('path')
const config = require('../config')
const wire = require('../wire')
const { MARKER } = require('../stow')
const { cache } = require('../files')

// Remove what Cable writes, and the directories that are left empty by it, but
// nothing else the app may keep next to it.
module.exports = async function* clean(opts = {}) {
  const { base = process.cwd() } = opts

  const project = await config(base, { mode: 'build' })

  for (const target of project.targets) {
    const written = [
      ...project.cores.map((core) => target.coreDir(core.name)),
      ...[
        ...target.resources.map((resource) => resource.dir),
        ...wire.files(target),
        MARKER,
        '.gitignore'
      ].map((file) => path.join(target.out, file))
    ]

    for (const dir of written) {
      if (!(await remove(dir))) continue

      yield { type: 'remove', path: dir }

      await prune(path.dirname(dir), path.dirname(target.out))
    }
  }

  const dir = cache(project.base)

  if (await remove(dir)) {
    yield { type: 'remove', path: dir }

    await prune(path.dirname(dir), project.base)
  }
}

async function remove(dir) {
  if (!fs.existsSync(dir)) return false

  await fs.promises.rm(dir, { recursive: true, force: true })

  return true
}

async function prune(dir, stop) {
  while (dir !== stop && dir.startsWith(stop + path.sep)) {
    try {
      await fs.promises.rmdir(dir)
    } catch {
      return
    }

    dir = path.dirname(dir)
  }
}
