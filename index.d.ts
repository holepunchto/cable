interface BuildOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The names of the targets to build. Defaults to every target. */
  targets?: string[]
}

interface Target {
  /** The name of the target, such as `'expo'`. */
  name: string
  /** The absolute path of the output of the target. */
  out: string
  /** The options of the target, with their defaults. */
  options: Record<string, unknown>
  /** Whether `cable dev` has left a development build in the output. */
  development: boolean
}

/** Build the cores of the app for its targets, as `cable build` does. */
export function build(opts?: BuildOptions): Promise<void>

/** Resolve the target `name` that the `cable.config.js` in `base` sets. */
export function target(base: string, name: string): Promise<Target>
