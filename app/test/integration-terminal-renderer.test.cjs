const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('新しい端末開始時に前の端末の履歴を消去してからイベントを有効化する', async () => {
  const element = () => ({ disabled: false, textContent: '', dataset: {}, addEventListener(_event, fn) { this.click = fn; } });
  const elements = Object.fromEntries(['#status', '#selected', '#select', '#terminal-start', '#terminal-stop', '#terminal-acknowledge', '#terminal-status', '#terminal-screen'].map(id => [id, element()]));
  const order = [];
  class Screen {
    constructor() { this.cols = 80; this.rows = 24; }
    open() {} loadAddon() {} onData() {} write() {} attachCustomKeyEventHandler() {} reset() { order.push('reset'); }
  }
  const context = {
    document: { querySelector: id => elements[id] },
    window: {
      addEventListener() {},
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\project' }) },
      terminal: {
        onEvent() {}, start: async () => ({ ok: true, id: 7 }),
        activate: async () => { order.push('activate'); return true; }
      }
    },
    Terminal: Screen, FitAddon: { FitAddon: class { fit() {} } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  await elements['#terminal-start'].click();
  assert.deepEqual(order, ['reset', 'activate']);
});
