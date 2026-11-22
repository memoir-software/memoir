/** Client availability bounds, not publication locks or proof of cancellation. */
export const clientTimeouts = Object.freeze({
  ordinaryMs: 5_000,
  startupMs: 10_000,
  startupConnectionMs: 2_000,
  waitMs: 70_000,
});

export function deadlineAfter(ms: number): number {
  return performance.now() + ms;
}
/** A trusted local deadline, not arbitrary remote error text. */
export class ConnectionTimeout extends Error {
  constructor(){super('connection_timeout');this.name='ConnectionTimeout';}
}

/** Bound the transport promise before any caller can admit its result. Even a
 * backend ignoring abort cannot mutate client state through a late resolution.
 * A timed-out POST may still complete on the server and needs exact recovery. */
export async function beforeDeadline<T>(deadline: number, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const remaining = deadline - performance.now();
  if (remaining <= 0) throw new ConnectionTimeout();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ConnectionTimeout());
      controller.abort();
    }, remaining);
  });
  try {
    const result = await Promise.race([operation(controller.signal), timeout]);
    // The event loop can be delayed past the deadline before the timer runs.
    if (performance.now() >= deadline) throw new ConnectionTimeout();
    return result;
  } finally {
    clearTimeout(timer!);
  }
}
