// The supervisor never launches an ordinary child as a fallback. Its adapter must
// synchronously return a handle created with assignment to a non-breakaway OS job
// before any test code can execute. No production Windows adapter is supplied.
// Not suitable for real GUI runs: no external watchdog or verified Windows Job
// implementation exists, and the event-loop timer cannot stop a stalled process.
function deadline(promise, ms, message) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })
  ]).finally(() => clearTimeout(timer));
}

async function supervise(adapter, run, options = {}) {
  const operationMs = options.operationMs ?? 30000;
  const cleanupMs = options.cleanupMs ?? 5000;
  if (!Number.isSafeInteger(operationMs) || operationMs < 1 || !Number.isSafeInteger(cleanupMs) || cleanupMs < 1)
    throw new RangeError('Invalid supervisor deadline');
  if (!adapter || adapter.kind !== 'verified-atomic-job' || typeof adapter.startAssigned !== 'function' ||
      typeof adapter.terminate !== 'function' || typeof adapter.waitEmpty !== 'function' || typeof run !== 'function')
    return { status: 'unavailable', preserveProfile: true };

  let job;
  try { job = adapter.startAssigned(); }
  catch { return { status: 'launch-unconfirmed', preserveProfile: true }; }
  // An asynchronous start could launch after a deadline. It is not safe here.
  if (!job) return { status: 'launch-unconfirmed', preserveProfile: true };
  try {
    if (typeof job.then === 'function') {
      // A rejected contract-violating promise must not become unhandled.
      // It may still have created a process; ownership remains unconfirmed.
      Promise.resolve(job).catch(() => {});
      return { status: 'launch-unconfirmed', preserveProfile: true };
    }
  } catch { return { status: 'launch-unconfirmed', preserveProfile: true }; }

  let status = 'ok';
  const controller = new AbortController();
  try {
    await deadline(Promise.resolve().then(() => run(job, controller.signal)), operationMs, 'operation deadline');
  } catch (error) {
    status = error?.message === 'operation deadline' ? 'timeout' : 'failed';
  } finally {
    controller.abort();
  }
  try {
    await deadline(Promise.resolve().then(() => adapter.terminate(job)), cleanupMs, 'termination deadline');
    const empty = await deadline(Promise.resolve().then(() => adapter.waitEmpty(job)), cleanupMs, 'exit deadline');
    if (empty !== true) return { status: 'termination-unconfirmed', operationStatus: status, preserveProfile: true };
  } catch {
    return { status: 'termination-unconfirmed', operationStatus: status, preserveProfile: true };
  }
  return { status, preserveProfile: status !== 'ok' };
}
module.exports = { supervise };
