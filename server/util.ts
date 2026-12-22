/** Input from the network, as one tidy line. */
export const cleanText = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max) : '';

/** Allows `max` calls per `ms`. */
export function limiter(max: number, ms: number): () => boolean {
  let times: number[] = [];
  return () => {
    const now = Date.now();
    times = times.filter((t) => now - t < ms);
    if (times.length >= max) return false;
    times.push(now);
    return true;
  };
}

