import RPC from 'bare-rpc'
import Schema from 'bare-rpc-schema'
import { Duplex } from 'bare-stream'

interface Test {
  teardown(fn: () => unknown): void
}

interface StartOptions {
  /** Register the handlers of the requests and events that the core sends to the app. */
  handlers?: (router: RPC.CommandRouter) => void
}

interface SchemaStartOptions {
  /**
   * The schema of the core. The app takes its first role and the core its second, as in a stowed
   * core.
   */
  schema: Schema
  /** The handlers of the commands that the app serves, keyed by the name of their method. */
  handlers?: Record<string, (...args: any[]) => unknown>
}

interface Started<T> {
  /** The app side of the IPC of the core. */
  ipc: Duplex
  /** An RPC client connected to the core, as the app would hold. */
  rpc: T
  /**
   * Run the stop() function that the core returned, if any, and close its IPC, as is done once the
   * test has ended. Only the first call stops the core.
   */
  stop(): Promise<void>
}

/**
 * Start a core in this process, as the worker of a stowed core would, and connect an RPC client to
 * it, as the app would. Resolves once the core is ready, and stops it once the test has ended.
 * With a schema, the core is given the class of its role, and the client is the class of the role
 * of the app.
 * @param t - The test to stop the core at the end of.
 * @param core - The module of the core, which exports its start() function.
 */
export function start(t: Test, core: unknown, opts?: StartOptions): Promise<Started<RPC>>
export function start(t: Test, core: unknown, opts: SchemaStartOptions): Promise<Started<any>>
