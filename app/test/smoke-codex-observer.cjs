// Private terminal content stays in memory; results contain counters/booleans only.
function createObserver({ outputWaitMs = 15000, exitWaitMs = 5000, schedule = setTimeout, cancel = clearTimeout } = {}) {
  let session, timer, resolve, settled = false, phase = 'not-started', closeReason = null, text = '';
  const state = { dataEvents: 0, characters: 0, loginRelated: false, interruptAttempted: false,
    writeAccepted: null, closeRequested: false, closeAccepted: null, exitObserved: false, exitCode: null };
  const done = new Promise(r => { resolve = r; });
  function finish(reason) {
    if (settled) return;
    settled = true;
    if (timer) cancel(timer);
    text = '';
    resolve({ reason, ...state, sessionState: session?.state ?? 'unavailable', descendantsConfirmed: false, promptSemanticsConfirmed: false });
  }
  function requestClose(reason) {
    if (settled) return;
    if (timer) cancel(timer);
    phase = 'waiting-close';
    closeReason = reason;
    state.closeRequested = true;
    try { state.closeAccepted = session.close() === true; } catch { state.closeAccepted = false; }
    if (settled) return;
    timer = schedule(() => finish(`${reason}-exit-unconfirmed`), exitWaitMs);
  }
  return {
    done,
    attach(value) {
      if (phase !== 'not-started') throw new Error('Observer already attached');
      session = value;
      phase = 'waiting-output';
      timer = schedule(() => requestClose('output-timeout'), outputWaitMs);
    },
    stop(reason) { requestClose(reason); },
    data(chunk) {
      if (settled || typeof chunk !== 'string') return;
      state.dataEvents++;
      state.characters += chunk.length;
      text = (text + chunk).slice(-32768);
      state.loginRelated ||= /log\s*in|sign\s*in|api\s*key|authentication/i.test(text);
      if (phase !== 'waiting-output' || !state.loginRelated) return;
      state.interruptAttempted = true;
      cancel(timer);
      phase = 'interrupting';
      try { state.writeAccepted = session.write('\x03') === true; } catch { state.writeAccepted = false; }
      if (settled) return;
      if (state.exitObserved) return finish(state.writeAccepted && state.exitCode === 0 ? 'observed-related-output-and-exit' : 'unexpected-exit');
      if (!state.writeAccepted) return requestClose('interrupt-rejected');
      phase = 'waiting-exit';
      timer = schedule(() => requestClose('interrupt-timeout'), exitWaitMs);
    },
    exit(info) {
      if (settled) return;
      state.exitObserved = true;
      state.exitCode = Number.isInteger(info?.exitCode) ? info.exitCode : null;
      if (phase === 'interrupting') return;
      if (phase === 'waiting-exit' && state.exitCode === 0) return finish('observed-related-output-and-exit');
      finish(phase === 'waiting-close' ? `${closeReason}-exit-observed` : 'unexpected-exit');
    }
  };
}
module.exports = { createObserver };
