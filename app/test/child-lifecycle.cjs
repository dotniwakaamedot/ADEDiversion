// Register both events immediately: a failed spawn emits error without necessarily emitting exit.
function observeChild(child) {
  let outcome = null;
  const done = new Promise(resolve => {
    const finish = result => {
      if (outcome) return;
      outcome = result;
      resolve(result);
    };
    child.once('error', error => finish({ error }));
    child.once('exit', (code, signal) => finish({ code, signal }));
  });
  return {
    get outcome() { return outcome; },
    async stop(timeoutMs = 5000) {
      // Failed spawns have no PID and emit their error on the next tick.
      if (!outcome && child.pid !== undefined) child.kill();
      let timer;
      try {
        return await Promise.race([
          done,
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Electron termination timed out')), timeoutMs); })
        ]);
      } finally { clearTimeout(timer); }
    }
  };
}

module.exports = { observeChild };
