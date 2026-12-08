// What wiring a target into the app changed in it, and what it left to do by
// hand.
exports.change = function change(message) {
  return { type: 'change', message }
}

exports.step = function step(message) {
  return { type: 'step', message }
}
