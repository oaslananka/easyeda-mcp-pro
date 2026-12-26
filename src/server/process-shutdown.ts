import type { Readable } from 'node:stream';

type SignalSource = Pick<NodeJS.EventEmitter, 'once'>;

export interface ProcessShutdownOptions {
  shutdown: () => Promise<void>;
  /**
   * The client's end of a stdio connection. The bridge listener and its timers
   * keep the process alive, so without this the server outlives its client and
   * keeps the bridge port. Leave it out for HTTP, where stdin carries nothing.
   */
  clientInput?: Pick<Readable, 'once'>;
  signals?: SignalSource;
  exit?: (code: number) => void;
}

/** Shuts down once and exits on SIGINT, SIGTERM or the end of the client's input. */
export function exitOnShutdownRequest({
  shutdown,
  clientInput,
  signals = process,
  exit = (code) => process.exit(code),
}: ProcessShutdownOptions): void {
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void shutdown()
      .catch((error: unknown) => {
        process.stderr.write(`Shutdown error: ${String(error)}\n`);
      })
      .finally(() => {
        exit(0);
      });
  };

  signals.once('SIGINT', stop);
  signals.once('SIGTERM', stop);
  clientInput?.once('end', stop);
  clientInput?.once('close', stop);
}
