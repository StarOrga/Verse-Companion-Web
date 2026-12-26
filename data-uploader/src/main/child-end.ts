import type { ChildProcess } from 'node:child_process';

/**
 * How long the output may stay open after the process itself is gone. A
 * grandchild that outlives the sidecar (a stuck converter) can hold the pipe;
 * without this limit the run would wait for it forever.
 */
export const OUTPUT_GRACE_MS = 5_000;

/**
 * Call `done` once the child has ended AND its output is read to the end.
 * `exit` alone can fire before the last stdout line arrived: the result line of
 * a finished build was then missing, and the build counted as failed.
 */
export function onChildEnd(
  child: ChildProcess,
  done: (code: number | null, signal: NodeJS.Signals | null) => void,
  graceMs = OUTPUT_GRACE_MS,
): void {
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = (code: number | null, signal: NodeJS.Signals | null): void => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    done(code, signal);
  };
  child.on('close', settle);
  child.on('exit', (code, signal) => {
    if (!settled) timer = setTimeout(() => settle(code, signal), graceMs);
  });
}
