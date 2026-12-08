import { type AbortSignal } from 'bare-abort-controller'
import { type TargetName } from '../../config'
import { type BuildEvent } from './build'

interface DevOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The names of the targets to build. Defaults to every target. */
  targets?: TargetName[]
  /** The first port to serve updates on, counting up for each core of each target. Defaults to `9300`. */
  port?: number
  /** Stops serving the cores once aborted, which ends what is yielded. */
  signal?: AbortSignal
}

/** A core of a target is served on `port`. */
interface ServeEvent {
  type: 'serve'
  target: TargetName
  core: string
  port: number
}

/** The cores are watched for changes to `files` files. */
interface WatchEvent {
  type: 'watch'
  files: number
}

/** An app connected to a core of a target. */
interface ConnectEvent {
  type: 'connect'
  target: TargetName
  core: string
}

/** A core of a target was updated in the apps connected to it. */
interface UpdateEvent {
  type: 'update'
  target: TargetName
  core: string
}

/** A failure of a core reported from an app, whose stack points into the core. */
interface Report {
  name: string
  message: string
  stack: string | null
}

/** A core of a target failed to update, or failed in an app. */
interface FailureEvent {
  type: 'failure'
  target: TargetName
  core: string
  error: Error | Report
}

type DevEvent = BuildEvent | ServeEvent | WatchEvent | ConnectEvent | UpdateEvent | FailureEvent

/**
 * Build the cores for development and refresh them in the apps as their files change, as
 * `cable dev` does, until `signal` is aborted.
 */
declare function dev(opts?: DevOptions): AsyncIterable<DevEvent>

declare namespace dev {
  export {
    type DevOptions,
    type DevEvent,
    type ServeEvent,
    type WatchEvent,
    type ConnectEvent,
    type UpdateEvent,
    type FailureEvent,
    type Report
  }
}

export = dev
