interface CleanOptions {
  /** The directory of the app, which holds `cable.config.js`. Defaults to the current directory. */
  base?: string
}

/** What Cable wrote to `path` was removed. */
interface RemoveEvent {
  type: 'remove'
  /** The absolute path that was removed. */
  path: string
}

/** Remove what Cable has written, as `cable clean` does. */
declare function clean(opts?: CleanOptions): AsyncIterable<RemoveEvent>

declare namespace clean {
  export { type CleanOptions, type RemoveEvent }
}

export = clean
