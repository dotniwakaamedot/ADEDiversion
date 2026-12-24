const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

// Installed only in the isolated renderer. Observe completed writes, including
// acknowledgements split across multiple ConPTY messages.
function install() {
  const write = Terminal.prototype.write;
  const encoder = new TextEncoder();
  const screens = window.screensByKey = {};
  const output = window.output = { lines: 0, errors: 0, markerErrors: 0, mixed: false };
  let record;
  // A marker moves with scrollback trimming. Revisit the cursor row only if
  // its record was incomplete when the previous write finished.
  function observe(term, now) {
    const buffer = term.buffer.active;
    const cursor = buffer.baseY + buffer.cursorY;
    const previous = term.marker;
    if (previous?.isDisposed) ++output.markerErrors;
    const start = previous ? previous.line + Number(term.consumed) : 0;
    previous?.dispose();
    for (let i = Math.max(0, start); i <= cursor; ++i) {
      const text = buffer.getLine(i).translateToString(true);
      const key = text.match(/PTY-([AB])/)?.[1];
      if (key && !screens[key]) screens[key] = term;
      if ((term === screens.B && /LOAD-A-|END-A-|ACK-A-/.test(text)) ||
          (term === screens.A && /ACK-[AB]-/.test(text))) output.mixed = true;
      const load = text.match(/^LOAD-A-(\d{6})\.{32}$/);
      const end = text.match(/^END-A-(\d+)-(\d+)X$/);
      const ack = text.match(/^ACK-B-(\d)(\d{3})X$/);
      term.consumed = !!(load || end || ack);
      if (load && term === screens.A) {
        ++output.lines;
        if (Number(load[1]) !== output.lines || output.expected !== undefined) ++output.errors;
      } else if (end && term === screens.A) {
        if (output.expected !== undefined) ++output.errors;
        output.expected = Number(end[1]);
        output.durationMs = Number(end[2]);
      } else if (ack && term === screens.B) {
        if (record) record(Number(ack[1]), Number(ack[2]), now);
        else ++output.errors;
      }
    }
    // ConPTY can clear the initial screen before the CLI announces its key.
    if (term === screens.A || term === screens.B) {
      term.marker = term.registerMarker();
      if (!term.marker) ++output.markerErrors;
    }
  }
  Terminal.prototype.write = function(data, callback) {
    const bytes = encoder.encode(data).length;
    const stats = this.stats ??= { bytes: 0, pending: 0, peak: 0 };
    stats.bytes += bytes;
    stats.pending += bytes;
    stats.peak = Math.max(stats.peak, stats.pending);
    return write.call(this, data, () => {
      const now = performance.now();
      stats.pending -= bytes;
      stats.lastWrite = now;
      observe(this, now);
      callback?.();
    });
  };
  window.stopLoad = () => {
    output.pendingAtStop = screens.A.stats.pending;
    window.stopTime = performance.now();
  };
  window.summary = () => {
    const { A, B } = screens;
    const buffer = A.buffer.active;
    let retained = 0;
    for (let i = 0; i < buffer.length; ++i)
      if (buffer.getLine(i).translateToString(true).startsWith('LOAD-A-')) ++retained;
    return { ...output, retained, scrollback: A.options.scrollback, rows: A.rows,
      bytes: A.stats.bytes, peak: A.stats.peak, drainMs: A.stats.lastWrite - window.stopTime,
      pendingA: A.stats.pending, pendingB: B.stats.pending };
  };
  window.measure = async phase => {
    const { A, B } = screens;
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    const times = Array(100).fill(Infinity);
    const sent = [];
    const { revision } = await window.workspace.projects();
    let running = phase === 2, searches = 0, invalid = false;
    const load = (async () => {
      while (running) {
        const { result } = await window.workspace.folder(revision, 'find', '', 'missing');
        if (!result || result.partial || result.matches.length) { invalid = true; break; }
        ++searches;
      }
    })();
    let replies = 0, deadline = Infinity;
    record = (id, index, now) => {
      if (id !== phase || index !== replies || sent[index] === undefined || times[index] !== Infinity)
        ++output.errors;
      ++replies;
      if (id === phase && sent[index] !== undefined && times[index] === Infinity && now <= deadline)
        times[index] = now - sent[index];
    };
    B.stats.peak = B.stats.pending;
    const initialBytes = B.stats.bytes;
    const before = A?.stats.bytes;
    for (let i = 0; i < 100; ++i) {
      sent.push(performance.now());
      B.input(phase + String(i).padStart(3, '0') + 'X\r', true);
      await delay(12);
    }
    const backgroundBytes = A ? A.stats.bytes - before : 0;
    running = false;
    deadline = sent[99] + 2000;
    while ((times.includes(Infinity) || B.stats.pending) && performance.now() < deadline) await delay(10);
    record = undefined;
    await load;
    times.sort((a, b) => a - b);
    return { phase, searches, invalid, backgroundBytes, missing: times.filter(x => !isFinite(x)).length,
      p95: times[94], max: times[99], mixed: output.mixed, errors: output.errors, replies,
      bytes: B.stats.bytes - initialBytes, peak: B.stats.peak, pending: B.stats.pending };
  };
}

module.exports = async ({ dirs, run, wait, click, ready, choose, log }) => {
  for (const dir of dirs) fs.mkdirSync(dir, { recursive: true });
  for (let i = 1; i <= 99; ++i) fs.mkdirSync(path.join(dirs[1], String(i)));
  await run('(' + install.toString() + ')()');
  for (const i of [0, 1]) { await click('select'); await ready(i); }
  const start = async key => {
    await click('terminal-start');
    await wait('!!screensByKey.' + key, 'start-' + key);
  };
  const results = [];
  const measure = async phase => {
    const result = await run('window.measure(' + phase + ')');
    log(JSON.stringify(result));
    results.push(result);
  };
  await start('B');
  await measure(1);
  await measure(2);
  await choose(0);
  await start('A');
  await choose(1);
  await run('screensByKey.A.stats.bytes = screensByKey.A.stats.peak = 0');
  const signal = path.join(dirs[0], 'load.mock');
  fs.writeFileSync(signal, '');
  await wait('output.lines > 0', 'load-start');
  await measure(3);
  // Keep generating after the timed inputs until the first lines have aged out.
  await wait('output.lines > screensByKey.A.options.scrollback + screensByKey.A.rows', 'history');
  await run('window.stopLoad()');
  fs.unlinkSync(signal);
  await wait('output.expected !== undefined && !screensByKey.A.stats.pending && !screensByKey.B.stats.pending', 'load-end');
  const summary = await run('window.summary()');
  log(JSON.stringify(summary));
  for (const dir of dirs) fs.writeFileSync(path.join(dir, 'finish.mock'), '');
  await wait("[...document.querySelectorAll('.terminal-badge')].filter(b=>b.textContent.includes('終了')).length===2", 'exit');
  for (const result of results) {
    assert.ok(!result.invalid && !result.mixed && !result.errors && !result.missing &&
      result.replies === 100 && !result.pending, 'responses');
    assert.ok(result.p95 <= 100, 'latency');
  }
  assert.ok(results[1].searches && results[2].backgroundBytes, 'load');
  assert.ok(!summary.markerErrors && !summary.mixed && !summary.errors && summary.expected === summary.lines, 'sequence');
  assert.ok(summary.retained > 0 && summary.retained < summary.lines, 'history');
  assert.ok(!summary.pendingA && !summary.pendingB && summary.drainMs >= 0, 'drain');
};
