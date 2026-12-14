// One mesher per active browsing session. Never send a backlog to the
// worker itself: the newly selected page can overtake a speculative request.
export function createCharacterQueue(createWorker, install, ready = () => false) {
  let worker;
  let running;
  let failed = false;
  const waiting = [];
  let timeout;

  function clear() {
    clearTimeout(timeout);
    worker?.terminate();
    worker = null;
    running?.finish();
    running = null;
    for (const job of waiting.splice(0)) job.finish();
  }

  function fallback() {
    failed = true;
    clear();
  }

  function pump() {
    if (running || !waiting.length) return;
    running = waiting.shift();
    try {
      if (!worker) {
        const channel = worker = createWorker();
        channel.onerror = channel.onmessageerror = event => {
          if (worker !== channel) return;
          event.preventDefault?.();
          fallback();
        };
        channel.onmessage = ({ data }) => {
          if (worker !== channel || !running) return;
          clearTimeout(timeout);
          try {
            if (data) install(running.sheet, data);
          } catch {
            return fallback();
          }
          running.finish();
          running = null;
          pump();
        };
      }
      timeout = setTimeout(fallback, 4000);
      worker.postMessage(running.sheet);
    } catch {
      fallback();
    }
  }

  function prepare(sheet, selected = false) {
    if (!sheet || failed || ready(sheet)) return Promise.resolve();
    if (running?.sheet === sheet) return running.promise;
    const index = waiting.findIndex(job => job.sheet === sheet);
    if (index >= 0) {
      const job = waiting[index];
      if (selected) waiting.unshift(...waiting.splice(index, 1));
      return job.promise;
    }
    let finish;
    const promise = new Promise(resolve => { finish = resolve; });
    const job = { sheet, promise, finish };
    if (selected) waiting.unshift(job);
    else waiting.push(job);
    // Drop superseded preloads after a burst of page turns.
    if (waiting.length > 3) waiting.pop().finish();
    pump();
    return promise;
  }

  return { prepare, clear };
}
