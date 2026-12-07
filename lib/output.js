const path = require('path')
const { styleText } = require('util')

exports.status = function status(message) {
  console.log(styleText('dim', message))
}

exports.failure = function failure(message) {
  console.error(styleText('red', `\n${message}\n`))
}

// Paths are shown as they would be typed from where the command was run.
exports.location = function location(file) {
  return path.relative(process.cwd(), file) || '.'
}
