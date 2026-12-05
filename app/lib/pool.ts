/**
 * Runs `task` over `items` with at most `concurrency` tasks in flight.
 * Never rejects: every item ends up in either `succeeded` or `failed`.
 */
export async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  task: (item: T) => Promise<R>,
  onProgress?: (done: number, total: number) => void,
): Promise<{ succeeded: { item: T; result: R }[]; failed: { item: T; error: unknown }[] }> {
  const succeeded: { item: T; result: R }[] = [];
  const failed: { item: T; error: unknown }[] = [];
  let next = 0;
  let done = 0;

  async function worker() {
    while (next < items.length) {
      const item = items[next++];
      try {
        succeeded.push({ item, result: await task(item) });
      } catch (error) {
        failed.push({ item, error });
      }
      done += 1;
      onProgress?.(done, items.length);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
  return { succeeded, failed };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
