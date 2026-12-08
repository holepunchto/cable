const kinds = {
  npm: require('./wire/npm'),
  swift: require('./wire/swift'),
  gradle: require('./wire/gradle'),
  python: require('./wire/python'),
  expo: require('./wire/expo')
}

// Wire the cores of a target into the app, returning what was changed, as
// `change` events, and what is left to do by hand, as `step` events.
exports.write = function write(project, target) {
  if (project.shared) return []

  return each(target, (kind, wiring) => kind.write(project, target, wiring))
}

// The files that `write()` adds to the output of a target, relative to it.
exports.files = function files(target) {
  return each(target, (kind, wiring) => kind.files?.(wiring) ?? [])
}

exports.check = function check(project, target) {
  if (project.shared) return []

  return each(target, (kind, wiring) => kind.check(project, target, wiring))
}

function each(target, fn) {
  return target.wiring.flatMap((wiring) =>
    fn(kinds[wiring.kind], { dir: '', resources: [], requires: [], ...wiring })
  )
}
