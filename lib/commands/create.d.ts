import { type TargetName } from '../../config'
import { type IdentifierEvent } from './init'

interface CreateOptions {
  /** The directory to create the core in, which must be empty or not exist yet. */
  dir: string
  /** The name of the core. Defaults to the name of the directory. */
  name?: string
  /** The targets to build for. Defaults to `['node']`. */
  targets?: TargetName[]
  /** The identifier of the core, which names its Kotlin package. */
  identifier?: string
  /** Whether the core declares its commands in a `bare-rpc-schema` schema. */
  schema?: boolean
}

/** The core `name` was created in `base`. */
interface CreateEvent {
  type: 'create'
  name: string
  /** The absolute path of the core. */
  base: string
}

/** Create a core of its own, to share between apps, as `cable create` does. */
declare function create(opts: CreateOptions): AsyncIterable<CreateEvent | IdentifierEvent>

declare namespace create {
  export { type CreateOptions, type CreateEvent, type IdentifierEvent }
}

export = create
