import test from 'node:test';
import assert from 'node:assert/strict';
import { createReportQueue } from '../shared/report-queue.js';

function createMemoryStore() {
  const items = new Map();
  return {
    async list() {
      return [...items.values()];
    },
    async put(report) {
      items.set(report.gameId, { ...report, queuedAt: Date.now() });
    },
    async remove(gameId) {
      items.delete(gameId);
    },
  };
}

function waitFor(check, timeoutMs = 1000) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const tick = async () => {
      if (await check()) {
        resolve();
      } else if (Date.now() - startedAt > timeoutMs) {
        reject(new Error('等待重试超时'));
      } else {
        setTimeout(tick, 10);
      }
    };
    tick();
  });
}

test('上报失败会留在队列，并在下一轮自动重试成功后删除', async () => {
  const store = createMemoryStore();
  let attempts = 0;
  const sent = [];
  const statuses = [];
  const queue = createReportQueue({
    store,
    retryDelayMs: 20,
    send: async (report) => {
      attempts += 1;
      if (attempts < 3) {
        return { ok: false, retryable: true, error: 'OFFLINE' };
      }
      sent.push(report.gameId);
      return { ok: true };
    },
    onChange: ({ pending }) => statuses.push(pending),
  });

  const report = { gameId: 'queue-game-0001', mode: 'ai' };
  await queue.enqueue(report);

  assert.equal((await store.list()).length, 1);
  await waitFor(async () => (await store.list()).length === 0);
  assert.deepEqual(sent, ['queue-game-0001']);
  assert.ok(attempts >= 3);
  assert.ok(statuses.includes(1));
  queue.stop();
});

test('平台明确拒绝（422）的上报不会无限重试', async () => {
  const store = createMemoryStore();
  let attempts = 0;
  const queue = createReportQueue({
    store,
    retryDelayMs: 20,
    send: async () => {
      attempts += 1;
      return { ok: false, retryable: false, error: 'INVALID_MOVE_SEQUENCE' };
    },
  });

  await queue.enqueue({ gameId: 'queue-game-0002', mode: 'ai' });
  const result = await queue.flush();
  assert.equal((await store.list()).length, 0);
  assert.equal(result.sent, 0);
  assert.equal(attempts, 1);
  queue.stop();
});

test('页面重启后，队列里的记录仍然存在并可补传', async () => {
  const store = createMemoryStore();
  await store.put({ gameId: 'queue-game-0003', mode: 'ai' });

  const sent = [];
  const queue = createReportQueue({
    store,
    send: async (report) => {
      sent.push(report.gameId);
      return { ok: true };
    },
  });

  const result = await queue.start();
  assert.equal(result.sent, 1);
  assert.deepEqual(sent, ['queue-game-0003']);
  assert.equal((await store.list()).length, 0);
  queue.stop();
});
