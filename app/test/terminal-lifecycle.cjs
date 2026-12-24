const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

module.exports = async ({ stage, base, dirs, run, wait, click, choose, log, disconnect }) => {
  const signal = name => fs.writeFileSync(path.join(base, stage + '.' + name), '');
  const until = async name => {
    for (let i = 0; i < 200; i++) {
      if (fs.existsSync(path.join(base, stage + '.' + name))) return;
      await delay(50);
    }
    throw new Error(name);
  };
  const finish = path.join(dirs[0], 'finish.mock');
  const load = path.join(dirs[0], 'load.mock');
  for (const file of [finish, load]) fs.rmSync(file, { force: true });
  await run('(' + install.toString() + ')()');
  for (const [i, key] of ['A', 'B'].entries()) {
    await choose(i);
    await click('terminal-start');
    await wait("seen('PTY-" + key + "')", 'start-' + key);
    if (!i) { signal('first'); await until('identified'); }
  }
  const interact = async tag => {
    await run("active().input('" + tag + "\\r', true)");
    await wait("seen('ACK-B-" + tag + "') && !seen('LOAD-A-')", 'reply-' + tag);
  };
  await interact('before');
  await until('armed');
  if (stage === 'life-natural') {
    await run("active().input('\\x03', true)");
    await wait("seen('INTERRUPTED-B')", 'ctrl-c');
    await interact('resumed');
    log('CTRL_C');
    fs.writeFileSync(finish, '');
    await wait("document.querySelectorAll('.terminal-badge')[0].textContent === '終了済み'", 'hidden-exit');
    await interact('after');
    await choose(0);
    await wait("document.querySelector('#terminal-status').textContent.includes('コード 0')", 'exit-code');
  } else {
    await choose(0);
    fs.writeFileSync(load, '');
    // At least as many lines as the #25 measurement, still producing output.
    await wait('latest() >= 5248', 'load');
    const first = await run('latest()');
    await wait('latest() > ' + first, 'continued-load');
    log('LOAD_LINES>' + first);
    if (stage === 'life-crash' || stage === 'life-quit') {
      signal('ready');
      if (stage === 'life-quit') app.quit();
      return;
    }
    if (stage === 'life-disconnect') disconnect();
    else await click('terminal-stop');
  }
  const lost = stage === 'life-disconnect';
  const expected = lost ? '子プロセスの終了は未確認' : '子プロセスの終了を確認しました';
  await wait("!document.querySelector('#terminal-acknowledge').disabled && " +
    "document.querySelector('#terminal-start').disabled && " +
    "document.querySelector('#terminal-status').textContent.includes('" + expected + "')", 'exit-status');
  if (lost) {
    await click('terminal-acknowledge');
    await wait("!document.querySelector('#terminal-start').disabled && " +
      "document.querySelector('#terminal-status').textContent.includes('未確認')", 'acknowledged-risk');
    log('RISK_ACKNOWLEDGED');
  }
  if (stage === 'life-stop' || lost) {
    await choose(1);
    await interact('after');
  }
  log('B_INTERACTIVE PTY_EXIT ' + (lost ? 'UNCONFIRMED' : 'CONFIRMED'));
  signal('ready');
  await until('observed');
  app.quit();
};

function install() {
  const screens = new Set();
  const write = Terminal.prototype.write;
  Terminal.prototype.write = function (...args) {
    screens.add(this);
    return write.apply(this, args);
  };
  window.active = () => [...screens].find(t => document.querySelector('#terminal-screen').contains(t.element));
  window.latest = () => {
    const buffer = active().buffer.active;
    for (let i = buffer.length - 1; i >= buffer.baseY; --i) {
      const line = buffer.getLine(i).translateToString(true);
      if (line.startsWith('END-A-')) throw new Error('load-ended');
      const match = line.match(/^LOAD-A-(\d{6})\.{32}$/);
      if (match) return Number(match[1]);
    }
    return 0;
  };
  window.seen = marker => {
    const buffer = active()?.buffer.active;
    if (!buffer) return false;
    for (let i = buffer.length - 1; i >= 0; --i) {
      if (buffer.getLine(i).translateToString(true).includes(marker)) return true;
    }
    return false;
  };
}
