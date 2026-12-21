/**
 * `fn` over `items` with at most `limit` calls in flight; results keep the order of `items`. `fn` returning false (a
 * failed or cancelled call) starts no further call, and the result is false. Calls already in flight finish.
 */
export async function mapBounded<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R | false>,
): Promise<readonly R[] | false> {
  const out: R[] = new Array<R>(items.length);
  let next = 0;
  let stopped = false;
  const worker = async (): Promise<void> => {
    while (!stopped && next < items.length) {
      const i = next++;
      const r = await fn(items[i]);
      if (r === false) {
        stopped = true;
        return;
      }
      out[i] = r;
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return stopped ? false : out;
}
