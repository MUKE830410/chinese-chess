/**
 * 本地持久上报队列（纯逻辑，不直接依赖浏览器）。
 *
 * store 需要提供：
 *   list(): Promise<Array<report>>
 *   put(report): Promise<void>
 *   remove(gameId): Promise<void>
 *
 * send(report) 需要返回：
 *   { ok: true } 或 { ok: false, retryable: true|false, error }
 * 网络异常和 5xx 视为可重试；422 等 4xx 视为不可重试。
 */
export function createReportQueue({
  store,
  send,
  retryDelayMs = 5000,
  onChange = () => {},
  setTimeoutImpl = (fn, ms) => setTimeout(fn, ms),
  clearTimeoutImpl = (id) => clearTimeout(id),
}) {
  let retryTimer = null;
  let running = null;
  let stopped = false;

  async function pendingCount() {
    const items = await store.list();
    return items.length;
  }

  function scheduleRetry() {
    if (stopped || retryTimer !== null) return;
    retryTimer = setTimeoutImpl(() => {
      retryTimer = null;
      flush();
    }, retryDelayMs);
  }

  async function flush() {
    if (stopped) return { sent: 0, pending: await pendingCount() };
    if (running) return running;

    running = (async () => {
      const items = await store.list();
      let sent = 0;
      let retryLater = false;

      for (const report of items) {
        let result;
        try {
          result = await send(report);
        } catch (error) {
          result = { ok: false, retryable: true, error: error.message };
        }

        if (result?.ok) {
          await store.remove(report.gameId);
          sent += 1;
          continue;
        }

        if (result?.retryable === false) {
          // 平台明确拒绝（例如 422），重试也不会成功，移出队列。
          await store.remove(report.gameId);
          continue;
        }

        retryLater = true;
        break;
      }

      const pending = await pendingCount();
      onChange({ pending, sent });
      if (pending > 0 && retryLater) scheduleRetry();
      return { sent, pending };
    })();

    try {
      return await running;
    } finally {
      running = null;
    }
  }

  async function enqueue(report) {
    await store.put(report);
    onChange({ pending: await pendingCount(), sent: 0 });
    // 如果此刻正在补传，等这一轮结束后再处理刚加入的记录。
    if (running) {
      try {
        await running;
      } catch {
        // 忽略上一轮的错误，下面会重新尝试。
      }
    }
    return flush();
  }

  function start() {
    stopped = false;
    return flush();
  }

  function stop() {
    stopped = true;
    if (retryTimer !== null) {
      clearTimeoutImpl(retryTimer);
      retryTimer = null;
    }
  }

  return { enqueue, flush, start, stop };
}
