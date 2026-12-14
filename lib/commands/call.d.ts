import { type AbortSignal } from 'bare-abort-controller'
import { type Stdio } from './stdio'

interface CallOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The core to call. Defaults to the only one. */
  core?: string
  /**
   * The command to request: a number for a core without a schema, or its name in the schema, in
   * kebab-case or camelCase.
   */
  command?: string
  /**
   * The data to send with `command`, as on the command line: either one argument that holds all of
   * it, or for a struct, a variant or a record, its fields as `name=value` or `name:=json`. Data
   * given whole is bytes for a core without a schema, and JSON for a type of the schema, unless the
   * command takes a `string` or a `buffer`. An argument of `@file` is read from a file, and one of
   * `-` from stdin.
   */
  args?: string[]
  /**
   * The data to send with `command` as it is, in place of `args`: bytes or a string for a core
   * without a schema, or a value of the type of the command.
   */
  data?: unknown
  /** Lines to send as requests instead of `command`, each a command followed by its data. */
  input?: AsyncIterable<string> | Iterable<string>
  /**
   * Yield the commands and types of the schema of the core as a `SchemaEvent`, without running the
   * core.
   */
  list?: boolean
  /** Keep yielding what the core sends after the replies, until `signal` is aborted. */
  wait?: boolean
  /** Stops the core once aborted, which ends what is yielded. */
  signal?: AbortSignal
  /** Read a file named in `args`, where `-` is stdin. Defaults to reading from disk and stdin. */
  read?: (file: string) => Promise<Uint8Array>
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

/**
 * The core sent the app an event, or a request, which is refused, as there's no app to answer it.
 * `command` is a number for a core without a schema, and a name in the schema otherwise. `value` is
 * the data, which is left out for a request that streams it.
 */
interface ReceiveEvent {
  type: 'receive'
  kind: 'event' | 'request'
  command: string | number
  value?: unknown
}

/** A line of `input` failed, and the rest are still sent, or the core failed. */
interface FailureEvent {
  type: 'failure'
  error: Error
}

/** The type of data of a command, as `bare-rpc-schema` resolves it. */
type TypeReference = { kind: string; [key: string]: unknown }

/**
 * A command of the schema, as `bare-rpc-schema` resolves it, with its name in JavaScript: `path`
 * holds its namespaces and its method, such as `['blobs', 'put']`, and `method` joins them with
 * dots, such as `'blobs.put'`.
 */
interface SchemaCommand {
  kind: 'request' | 'event'
  name: string
  path: string[]
  method: string
  request?: { stream: boolean; type: TypeReference } | null
  response?: { stream: boolean; type: TypeReference } | null
  data?: TypeReference | null
}

/** The commands that the core answers, those it sends to the app, and the types of the schema. */
interface SchemaEvent {
  type: 'schema'
  core: string
  serves: SchemaCommand[]
  sends: SchemaCommand[]
  types: Array<{ kind: string; name: string; [key: string]: unknown }>
}

/** Run a core on this machine and send it requests, as `cable call` does. */
declare function call(
  opts: CallOptions
): AsyncIterable<ReplyEvent | ReceiveEvent | FailureEvent | SchemaEvent>

declare namespace call {
  export {
    type CallOptions,
    type ReplyEvent,
    type ReceiveEvent,
    type FailureEvent,
    type SchemaEvent,
    type SchemaCommand,
    type TypeReference
  }
}

export = call
