const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('選択失敗やキャンセルは現在の表示を保持し、成功した選択だけが切り替わる', async () => {
  const elements = {
    '#status': { textContent: '', dataset: {} },
    '#selected': { textContent: '' },
    '#select': { disabled: true, addEventListener(_event, handler) { this.click = handler; } }
  };
  let next = { status: 'error', message: '保存できません。' };
  const context = {
    document: { querySelector: id => elements[id] },
    window: { workspace: {
      load: async () => ({ status: 'valid', path: 'C:\\旧領域' }),
      select: async () => next
    } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements['#selected'].textContent, 'C:\\旧領域');
  await elements['#select'].click();
  assert.equal(elements['#selected'].textContent, 'C:\\旧領域');
  assert.match(elements['#status'].textContent, /保存できません/);
  next = null;
  await elements['#select'].click();
  assert.equal(elements['#selected'].textContent, 'C:\\旧領域');
  next = { status: 'valid', path: 'C:\\新領域' };
  await elements['#select'].click();
  assert.equal(elements['#selected'].textContent, 'C:\\新領域');
  next = { status: 'empty' };
  await elements['#select'].click();
  assert.equal(elements['#selected'].textContent, '未選択');
});
