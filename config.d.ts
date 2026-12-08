import { type Transform } from 'bare-stow'
import type Schema from 'bare-rpc-schema'

type ObfuscateOptions = ReturnType<(typeof import('bare-stow-transform-obfuscate'))['options']>

/**
 * The command that `cable.config.js` is loaded for:
 *
 * - `build`: `cable build`, as well as `cable add`, `cable clean`, `cable doctor`, `cable inspect`,
 *   `build()` and `target()`.
 * - `dev`: `cable dev`.
 * - `run`: `cable run`.
 * - `call`: `cable call`.
 * - `test`: `cable test`.
 */
type Mode = 'build' | 'dev' | 'run' | 'call' | 'test'

/** A core of the app, given as the path of its entry or with its options. */
type CoreConfig = string | CoreOptions

interface CoreOptions {
  /** The path of the entry of the core, from the directory of `cable.config.js`. */
  entry: string
  /**
   * The schema of `bare-rpc-schema` that declares the commands of the core, or the path of a
   * module exporting one. The app takes its first role and the core its second. Without it, the
   * core uses `bare-rpc`.
   */
  schema?: Schema | string
}

interface AppleOptions {
  /** The JavaScript engine of the worklet. Defaults to `'v8'`. */
  engine?: 'v8' | 'javascriptcore'
}

interface AndroidOptions {
  /** The identifier of the app, such as `com.example.app`, which names the Kotlin packages. */
  identifier: string
  /** The JavaScript engine of the worklet. Defaults to `'v8'`. */
  engine?: 'v8' | 'quickjs'
}

interface JVMOptions {
  /** The identifier of the app, such as `com.example.app`, which names the Kotlin packages. */
  identifier: string
}

interface ReactNativeOptions {
  /** The identifier of the app, such as `com.example.app`, which names the Kotlin packages. */
  identifier: string
  ios?: AppleOptions
  android?: Omit<AndroidOptions, 'identifier'>
}

interface JavaScriptOptions {
  /** The module system of the harness. Defaults to `'esm'`. */
  module?: 'esm' | 'cjs'
}

/** The options of each target, by its name. */
interface TargetOptions {
  ios: AppleOptions
  macos: AppleOptions
  android: AndroidOptions
  jvm: JVMOptions
  'react-native': ReactNativeOptions
  expo: ReactNativeOptions
  pear: {}
  python: {}
  node: JavaScriptOptions
  electron: JavaScriptOptions
  bare: JavaScriptOptions
}

type TargetName = keyof TargetOptions

interface TargetConfig<T extends TargetName> {
  /**
   * The directory to write the cores, their resources and the wiring to, from the directory of
   * `cable.config.js`. It must not be that directory itself.
   */
  out: string
  options?: TargetOptions[T]
}

interface ConfigOptions {
  /**
   * The cores of the app, keyed by their names, which are lowercase letters, digits and hyphens
   * that don't start with `cable`. Without it, the package is itself the core, named after the
   * package.
   */
  cores?: Record<string, CoreConfig>
  /**
   * The options of the core when the package is itself the core, whose entry defaults to `main` of
   * `package.json`. It can't be set along with `cores`.
   */
  core?: Partial<CoreOptions>
  /** The targets to build the cores for, keyed by their names. */
  targets?: { [T in TargetName]?: TargetConfig<T> }
  /**
   * Whether to obfuscate the cores, or the options of the obfuscator. Defaults to `true` for the
   * `build` mode and `false` otherwise.
   */
  obfuscate?: boolean | ObfuscateOptions
  /** More `bare-stow` transforms to pass the bundle of each core through, before it's obfuscated. */
  transforms?: Transform<any>[]
  /**
   * How long a core may take to stop when `cable dev` starts it again, in milliseconds, before it's
   * left behind. Defaults to `5000`.
   */
  grace?: number
}

/**
 * What `cable.config.js` exports: the options, or a function that returns them, or a promise of
 * them, for the mode it's loaded in. Use it as `@type {import('cable/config').Config}`.
 */
type Config = ConfigOptions | ((context: { mode: Mode }) => ConfigOptions | Promise<ConfigOptions>)

interface Target<T extends TargetName = TargetName> {
  /** The name of the target, such as `'expo'`. */
  name: T
  /** The absolute path of the output of the target. */
  out: string
  /** The options of the target, with their defaults. */
  options: Required<TargetOptions[T]>
  /** Whether `cable dev` has left a development build in the output. */
  development: boolean
}

/** Resolve the target `name` that the `cable.config.js` in `base` sets. */
export function target<T extends TargetName>(base: string, name: T): Promise<Target<T>>

export {
  type Config,
  type ConfigOptions,
  type CoreConfig,
  type CoreOptions,
  type Mode,
  type TargetName,
  type TargetOptions,
  type TargetConfig,
  type Target
}
