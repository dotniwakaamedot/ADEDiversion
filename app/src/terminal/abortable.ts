/** Stop waiting on an asynchronous lookup without claiming the underlying I/O stopped. */
export class StartCancelled extends Error {}

export function waitForStart<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    // Work was already started by the caller; consume a later rejection as well.
    void work.catch(() => {});
    return Promise.reject(new StartCancelled());
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => { cleanup(); reject(new StartCancelled()); };
    const cleanup = () => signal.removeEventListener('abort', abort);
    signal.addEventListener('abort', abort, { once: true });
    work.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    if (signal.aborted) abort();
  });
}
