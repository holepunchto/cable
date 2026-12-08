import { type Stdio } from './stdio'

interface CallOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The core to call. Defaults to the only one. */
  core?: string
  /**
   * The command to request: a number for a core without a schema, or its name in the schema. Either
   * it or `input` must be given.
   */
  command?: string
  /**
   * The data to send with `command`: bytes for a core without a schema, or JSON for a type of the
   * schema, unless the command takes a `string` or a `buffer`. Defaults to `''`.
   */
  data?: string
  /** Lines to send as requests instead of `command`, each a command followed by its data. */
  input?: AsyncIterable<string> | Iterable<string>
  stdio?: Stdio
}

/**
 * A reply: bytes for a core without a schema, or the value of the schema, for each value of a
 * stream.
 */
interface ReplyEvent {
  type: 'reply'
  value: unknown
}

/** A line of `input` failed, and the rest are still sent. */
interface FailureEvent {
  type: 'failure'
  error: Error
}

/** Run a core on this machine and send it requests, as `cable call` does. */
declare function call(opts: CallOptions): AsyncIterable<ReplyEvent | FailureEvent>

declare namespace call {
  export { type CallOptions, type ReplyEvent, type FailureEvent }
}

export = call
