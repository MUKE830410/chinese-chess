/**
 * 上报队列的 IndexedDB 存储。
 *
 * 数据库名：xiangqi-reports
 * 对象仓库：pending，主键 gameId。
 */
const DB_NAME = 'xiangqi-reports';
const STORE_NAME = 'pending';

export function createIndexedDbReportStore() {
  let dbPromise = null;

  function openDatabase() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'gameId' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return dbPromise;
  }

  async function write(operation) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      try {
        operation(store);
      } catch (error) {
        reject(error);
        return;
      }
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  return {
    async list() {
      const db = await openDatabase();
      const items = await new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readonly');
        const request = transaction.objectStore(STORE_NAME).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return items.sort((a, b) => (a.queuedAt ?? 0) - (b.queuedAt ?? 0));
    },

    async put(report) {
      await write((store) =>
        store.put({ ...report, queuedAt: report.queuedAt ?? Date.now() }),
      );
    },

    async remove(gameId) {
      await write((store) => store.delete(gameId));
    },
  };
}

/**
 * IndexedDB 不可用时的内存兜底存储，仅在当前页面生命周期内有效。
 */
export function createMemoryReportStore() {
  const items = new Map();
  return {
    async list() {
      return [...items.values()].sort(
        (a, b) => (a.queuedAt ?? 0) - (b.queuedAt ?? 0),
      );
    },
    async put(report) {
      items.set(report.gameId, {
        ...report,
        queuedAt: report.queuedAt ?? Date.now(),
      });
    },
    async remove(gameId) {
      items.delete(gameId);
    },
  };
}
