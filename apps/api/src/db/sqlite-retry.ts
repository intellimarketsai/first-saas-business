export async function withSqliteWriteRetry<T>(operation: () => Promise<T>, maxAttempts = 12): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const candidate = error as { code?: string; message?: string; cause?: { code?: string } };
      const code = candidate.code ?? candidate.cause?.code ?? "";
      const message = candidate.message ?? "";
      const isBusy = ["SQLITE_BUSY", "SQLITE_LOCKED", "BUSY", "LOCKED"].includes(code) || /SQLITE_BUSY|SQLITE_LOCKED|database is locked/i.test(message);
      if (!isBusy || attempt >= maxAttempts - 1) throw error;
      const exponentialDelay = Math.min(25 * (2 ** attempt), 750);
      const jitter = Math.floor(Math.random() * 40);
      await new Promise((resolve) => setTimeout(resolve, exponentialDelay + jitter));
    }
  }
}

const storeWriteQueues = new Map<string, Promise<void>>();

export async function withStoreWriteLock<T>(storeId: string, operation: () => Promise<T>): Promise<T> {
  const previous = storeWriteQueues.get(storeId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => { release = resolve; });
  const queued = previous.then(() => current);
  storeWriteQueues.set(storeId, queued);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (storeWriteQueues.get(storeId) === queued) storeWriteQueues.delete(storeId);
  }
}
