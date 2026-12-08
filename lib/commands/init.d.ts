import { type TargetName } from '../../config'

interface InitOptions {
  /** The directory of the app. Defaults to the current directory. */
  base?: string
  /** The targets to build for. Defaults to those found in the app. */
  targets?: TargetName[]
  /** The identifier of the app, which names its Kotlin package. Defaults to that of the app. */
  identifier?: string
  /** Whether the core declares its commands in a `bare-rpc-schema` schema. */
  schema?: boolean
}

/** Cable was set up in the app in `base` for `targets`. */
interface InitEvent {
  type: 'init'
  /** The absolute path of the app. */
  base: string
  targets: TargetName[]
}

/**
 * No identifier was given or found, so `identifier` was written to `cable.config.js` in its place,
 * and must be changed before the app ships.
 */
interface IdentifierEvent {
  type: 'identifier'
  identifier: string
}

/**
 * Set up Cable in an existing app, as `cable init` does, writing `cable.config.js`, a core in
 * `core.js`, and the development dependencies of `package.json`.
 */
declare function init(opts?: InitOptions): AsyncIterable<InitEvent | IdentifierEvent>

declare namespace init {
  export { type InitOptions, type InitEvent, type IdentifierEvent }
}

export = init
