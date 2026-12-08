/** Where the output of a core goes, as for `child_process.spawn()`. Defaults to `'inherit'`. */
export type Stdio =
  'pipe' | 'ignore' | 'inherit' | Array<'pipe' | 'ignore' | 'inherit' | number | null | undefined>
