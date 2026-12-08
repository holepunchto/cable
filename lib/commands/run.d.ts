import { type AbortSignal } from 'bare-abort-controller'
import { type Stdio } from './stdio'

interface RunOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The core to run. Defaults to the only one. */
  core?: string
  /** Stops the core once aborted, which ends what is yielded. */
  signal?: AbortSignal
  stdio?: Stdio
}

/** The core is starting. */
interface StartEvent {
  type: 'start'
  core: string
}

/** The core has started. */
interface StartedEvent {
  type: 'started'
  core: string
}

/** The core exited by itself with `code`. It's not yielded when `signal` stopped it. */
interface ExitEvent {
  type: 'exit'
  core: string
  code: number
}

/** Run a core on this machine until it exits or `signal` is aborted, as `cable run` does. */
declare function run(opts?: RunOptions): AsyncIterable<StartEvent | StartedEvent | ExitEvent>

declare namespace run {
  export { type RunOptions, type StartEvent, type StartedEvent, type ExitEvent }
}

export = run
