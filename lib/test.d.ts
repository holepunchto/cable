import RPC from 'bare-rpc'
import { Duplex } from 'bare-stream'

interface Test {
  teardown(fn: () => unknown): void
}

interface StartOptions {
  /** Register the handlers of the requests and events that the core sends to the app. */
  handlers?: (router: RPC.CommandRouter) => void
}

interface Started {
  /** The app side of the IPC of the core. */
  ipc: Duplex
  /** An RPC client connected to the core, as the app would hold. */
  rpc: RPC
  /**
   * Run the stop() function that the core returned, if any, and close its IPC, as is done once the
   * test has ended. Only the first call stops the core.
   */
  stop(): Promise<void>
}

/**
 * Start a core in this process, as the worker of a stowed core would, and connect an RPC client to
 * it, as the app would. Resolves once the core is ready, and stops it once the test has ended.
 * @param t - The test to stop the core at the end of.
 * @param core - The module of the core, which exports its start() function.
 */
export function start(t: Test, core: unknown, opts?: StartOptions): Promise<Started>
