// A queue of values that are pushed from callbacks and taken as an async
// iterator, which ends once the channel is closed and the queue is empty.
module.exports = function channel() {
  const queue = []

  let wake = null
  let closed = false

  const notify = () => {
    if (wake === null) return

    const resolve = wake

    wake = null
    resolve()
  }

  return {
    push(value) {
      if (closed) return

      queue.push(value)
      notify()
    },
    close() {
      closed = true
      notify()
    },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        if (queue.length > 0) {
          yield queue.shift()
        } else if (closed) {
          return
        } else {
          await new Promise((resolve) => {
            wake = resolve
          })
        }
      }
    }
  }
}
