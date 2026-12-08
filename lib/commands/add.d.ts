import { type TargetName } from '../../config'
import { type IdentifierEvent } from './init'

interface AddOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The targets to add. */
  targets: TargetName[]
  /**
   * The identifier of the app, which names its Kotlin package. Defaults to that of the targets
   * already set, or of the app.
   */
  identifier?: string
}

/** `targets` were added to `cable.config.js`. */
interface AddEvent {
  type: 'add'
  targets: TargetName[]
}

/** Add targets to `cable.config.js`, as `cable add` does. */
declare function add(opts: AddOptions): AsyncIterable<AddEvent | IdentifierEvent>

declare namespace add {
  export { type AddOptions, type AddEvent, type IdentifierEvent }
}

export = add
