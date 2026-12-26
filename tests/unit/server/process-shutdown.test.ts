import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { exitOnShutdownRequest } from '../../../src/server/process-shutdown.js';

function setup(shutdown: () => Promise<void> = async () => {}) {
  const signals = new EventEmitter();
  const clientInput = new PassThrough();
  const exited = new EventEmitter();
  const exit = vi.fn((code: number) => void exited.emit('exit', code));
  const run = vi.fn(shutdown);
  return { signals, clientInput, exited, exit, run };
}

describe('process shutdown', () => {
  it.each(['SIGINT', 'SIGTERM'])('shuts down and exits on %s', async (signal) => {
    const { signals, exited, exit, run } = setup();
    exitOnShutdownRequest({ shutdown: run, signals, exit });

    const done = once(exited, 'exit');
    signals.emit(signal);

    await expect(done).resolves.toEqual([0]);
    expect(run).toHaveBeenCalledOnce();
  });

  it('shuts down once when the client closes its input and then sends a signal', async () => {
    const { signals, clientInput, exited, exit, run } = setup();
    exitOnShutdownRequest({ shutdown: run, clientInput, signals, exit });

    const done = once(exited, 'exit');
    const closed = once(clientInput, 'close');
    clientInput.resume();
    clientInput.end();
    await done;
    await closed;
    signals.emit('SIGTERM');

    expect(run).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledOnce();
  });

  it('stops when the input closes without ending', async () => {
    const { signals, clientInput, exited, exit, run } = setup();
    exitOnShutdownRequest({ shutdown: run, clientInput, signals, exit });

    const done = once(exited, 'exit');
    clientInput.destroy();

    await expect(done).resolves.toEqual([0]);
  });

  it('ends the process itself when no exit function is given', async () => {
    const { signals, exited, run } = setup();
    const exit = vi.spyOn(process, 'exit').mockImplementation((code) => {
      exited.emit('exit', code);
      return undefined as never;
    });
    try {
      exitOnShutdownRequest({ shutdown: run, signals });
      const done = once(exited, 'exit');
      signals.emit('SIGTERM');

      await expect(done).resolves.toEqual([0]);
    } finally {
      exit.mockRestore();
    }
  });

  it('still exits when shutdown fails', async () => {
    const { signals, exited, exit, run } = setup(async () => {
      throw new Error('storage is busy');
    });
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      exitOnShutdownRequest({ shutdown: run, signals, exit });
      const done = once(exited, 'exit');
      signals.emit('SIGTERM');

      await expect(done).resolves.toEqual([0]);
      expect(stderr).toHaveBeenCalledWith('Shutdown error: Error: storage is busy\n');
    } finally {
      stderr.mockRestore();
    }
  });
});
