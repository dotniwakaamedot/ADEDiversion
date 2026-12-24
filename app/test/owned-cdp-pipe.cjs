'use strict';

// NUL-framed DevTools transport over two child-owned streams. Windows Chromium
// requires separately configured inheritable HANDLEs; Node fd 3/4 alone is not
// established as a valid Electron launch method. No TCP or URL is accepted.
function createOwnedCdp(child, { timeoutMs = 5000, maxFrameBytes = 1048576 } = {}) {
  const input = child?.stdio?.[3], output = child?.stdio?.[4];
  if (!input || !output || typeof input.write !== 'function' || typeof output.on !== 'function') throw new Error('Owned CDP pipes unavailable');
  let nextId = 0, buffered = Buffer.alloc(0), closed = false;
  const pending = new Map();
  function failAll() {
    if (closed) return;
    closed = true;
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error('Owned CDP pipe closed')); }
    pending.clear();
    input.destroy(); output.destroy();
  }
  function receive(chunk) {
    if (closed) return;
    buffered = Buffer.concat([buffered, Buffer.from(chunk)]);
    for (;;) {
      const end = buffered.indexOf(0);
      if (end < 0) { if (buffered.length > maxFrameBytes) failAll(); return; }
      if (end > maxFrameBytes) return failAll();
      const frame = buffered.subarray(0, end);
      buffered = buffered.subarray(end + 1);
      let message;
      try { message = JSON.parse(frame.toString('utf8')); } catch { return failAll(); }
      if (!message || typeof message !== 'object' || Array.isArray(message)) return failAll();
      if (!Number.isSafeInteger(message.id)) continue;
      const item = pending.get(message.id);
      if (!item) continue;
      if (message.sessionId !== item.sessionId) return failAll();
      pending.delete(message.id); clearTimeout(item.timer);
      if (message.error) item.reject(new Error('Owned CDP command failed'));
      else item.resolve(message.result);
    }
  }
  input.on('error', failAll); output.on('error', failAll);
  output.on('data', receive); output.on('end', failAll); output.on('close', failAll);
  // Node can emit an asynchronous spawn error after the caller closes this
  // transport. Keep an error listener until the child itself emits close.
  child.once('exit', failAll);
  child.on('error', failAll);
  child.once('close', () => { child.removeListener('exit', failAll); child.removeListener('error', failAll); });
  return {
    send(method, params = {}, sessionId) {
      if (closed) return Promise.reject(new Error('Owned CDP pipe closed'));
      if (typeof method !== 'string' || (sessionId !== undefined && typeof sessionId !== 'string')) return Promise.reject(new Error('Invalid CDP request'));
      const id = ++nextId;
      const request = { id, method, params, ...(sessionId === undefined ? {} : { sessionId }) };
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error('Owned CDP command timed out')); failAll(); }, timeoutMs);
        pending.set(id, { resolve, reject, timer, sessionId });
        try { input.write(Buffer.concat([Buffer.from(JSON.stringify(request)), Buffer.from([0])]), error => { if (error) failAll(); }); }
        catch { failAll(); }
      });
    },
    close() { failAll(); }
  };
}

async function attachOwnedPage(cdp, expectedUrl) {
  const targets = await cdp.send('Target.getTargets');
  if (!Array.isArray(targets?.targetInfos)) throw new Error('Owned CDP target list unavailable');
  const matches = targets.targetInfos.filter(t => t.type === 'page' && t.url === expectedUrl && typeof t.targetId === 'string');
  if (matches.length !== 1) throw new Error('Owned CDP page not uniquely identified');
  const targetId = matches[0].targetId;
  const attached = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  if (!attached || typeof attached.sessionId !== 'string' || !attached.sessionId) throw new Error('Owned CDP attachment failed');
  return { targetId, sessionId: attached.sessionId };
}
module.exports = { createOwnedCdp, attachOwnedPage };
