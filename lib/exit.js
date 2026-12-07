// A second signal exits without waiting for the cleanup to finish.
module.exports = function onexit(cleanup) {
  let exiting = false

  const handler = async () => {
    if (exiting) process.exit(1)

    exiting = true

    try {
      await cleanup()
    } finally {
      process.exit(0)
    }
  }

  process.on('SIGINT', handler).on('SIGTERM', handler)
}
