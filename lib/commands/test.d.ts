interface TestOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
  /** The entry of the tests, found with any of the extensions of a module. Defaults to `'test'`. */
  entry?: string
  /** The engine to lower the tests for, though they still run on V8. Defaults to `'v8'`. */
  engine?: 'v8' | 'javascriptcore' | 'quickjs'
}

/** The tests exited with `code`, which is `0` if they passed. */
interface ExitEvent {
  type: 'exit'
  code: number
}

/**
 * Run the tests of the app in Bare on this machine, as `cable test` does. What the tests print goes
 * to the output of this process.
 */
declare function test(opts?: TestOptions): AsyncIterable<ExitEvent>

declare namespace test {
  export { type TestOptions, type ExitEvent }
}

export = test
