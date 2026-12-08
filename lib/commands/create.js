const fs = require('fs')
const path = require('path')
const scaffold = require('../scaffold')

module.exports = async function* create(opts = {}) {
  const { dir, targets: given = [], schema = false } = opts

  const base = path.resolve(dir)

  if (fs.existsSync(base) && fs.readdirSync(base).length > 0) {
    throw new Error(`${dir} is not empty`)
  }

  const name = scaffold.slug(opts.name || path.basename(base))

  if (name === '') throw new Error(`Cannot name a core after '${opts.name || dir}'`)

  const names = given.length > 0 ? given : ['node']
  const identifier = opts.identifier || scaffold.identifier(name)
  const targets = scaffold.targets(names, identifier)

  const pkg = {
    name,
    version: '1.0.0',
    main: 'index.js',
    devDependencies: scaffold.devDependencies({ schema })
  }

  fs.mkdirSync(base, { recursive: true })

  fs.writeFileSync(path.join(base, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
  fs.writeFileSync(path.join(base, 'index.js'), scaffold.core({ schema }))
  if (schema) fs.writeFileSync(path.join(base, 'schema.js'), scaffold.schema())
  fs.writeFileSync(
    path.join(base, 'cable.config.js'),
    scaffold.config({ core: schema ? { schema: './schema.js' } : null, targets })
  )

  scaffold.ignore(base)

  yield { type: 'create', name, base }

  if (!opts.identifier && scaffold.needsIdentifier(names)) {
    yield { type: 'identifier', identifier }
  }
}
