import { type TargetName } from '../../config'

interface InspectOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The targets to inspect the cores for. Defaults to every target. */
  targets?: TargetName[]
  /** The cores to inspect. Defaults to every core. */
  cores?: string[]
}

/** What the bundle of a core holds for a target. Paths are relative to the app. */
interface ReportEvent {
  type: 'report'
  core: string
  target: TargetName
  /** The size of the bundle as it ships, in bytes. */
  size: number
  /** The `bare-stow` target and the language of the harness. */
  runtime: { target: string; language: 'javascript' | 'kotlin' | 'python' | 'swift' }
  hosts: string[]
  /** The files of the bundle, largest first, as they are before transforms. */
  files: { path: string; size: number }[]
  addons: { name: string; version: string }[]
  assets: string[]
}

/** Report what the bundle of each core holds for each target, as `cable inspect` does. */
declare function inspect(opts?: InspectOptions): AsyncIterable<ReportEvent>

declare namespace inspect {
  export { type InspectOptions, type ReportEvent }
}

export = inspect
