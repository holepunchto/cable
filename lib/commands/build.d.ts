import { type TargetName } from '../../config'

interface BuildOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The names of the targets to build. Defaults to every target. */
  targets?: TargetName[]
}

/** A core is being built for a target into `out`. */
interface BuildCoreEvent {
  type: 'build'
  target: TargetName
  core: string
  /** The absolute path of the package of the core. */
  out: string
}

/** The resources of the cores are being linked for a target into `out`. */
interface BuildLinkEvent {
  type: 'link'
  target: TargetName
  /** The absolute path of the package of the resources. */
  out: string
}

/** Wiring the cores into the app changed it, such as by adding a core to `package.json`. */
interface BuildChangeEvent {
  type: 'change'
  target: TargetName
  message: string
}

/**
 * Wiring the cores into the app left a step to do by hand, such as adding a package in Xcode. It's
 * yielded by every build until it's done.
 */
interface BuildStepEvent {
  type: 'step'
  target: TargetName
  message: string
}

type BuildEvent = BuildCoreEvent | BuildLinkEvent | BuildChangeEvent | BuildStepEvent

/**
 * Build the cores of the app for its targets, as `cable build` does, yielding what is built and
 * what wiring them into the app changed or left to do.
 */
declare function build(opts?: BuildOptions): AsyncIterable<BuildEvent>

declare namespace build {
  export {
    type BuildOptions,
    type BuildEvent,
    type BuildCoreEvent,
    type BuildLinkEvent,
    type BuildChangeEvent,
    type BuildStepEvent
  }
}

export = build
