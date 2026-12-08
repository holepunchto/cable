import { type TargetName } from '../../config'

interface DoctorOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
}

/** A check of the project, with a `target` of `null`, or of a target. */
interface CheckEvent {
  type: 'check'
  target: TargetName | null
  status: 'ok' | 'warn' | 'fail'
  message: string
}

/** Check what the app and this machine are missing, as `cable doctor` does. */
declare function doctor(opts?: DoctorOptions): AsyncIterable<CheckEvent>

declare namespace doctor {
  export { type DoctorOptions, type CheckEvent }
}

export = doctor
