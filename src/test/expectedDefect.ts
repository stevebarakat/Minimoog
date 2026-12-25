// Captured before any test installs fake timers, so a stalled body is bounded in real time.
const { setTimeout: startTimer, clearTimeout: stopTimer } = globalThis;

// Only explicitly designated behavioral assertions may satisfy it.fails.
export class ConfirmedDefect extends Error {
  constructor(readonly assertion: Error) { super(assertion.message); this.name = "ConfirmedDefect"; }
}
export function defect(assertion: () => void) {
  try { assertion(); } catch (error) {
    if (error instanceof Error && error.name === "AssertionError") throw new ConfirmedDefect(error);
    throw error;
  }
}
// Vitest counts its own timeout as satisfying it.fails. Stop first, with an
// error that cannot be mistaken for a confirmed defect.
export async function diagnose(body: () => unknown, limitMs = 4000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stalled = new Promise<never>((_, reject) => {
    timer = startTimer(() => reject(new Error(`Diagnostic did not settle within ${limitMs} ms`)), limitMs);
  });
  try { await Promise.race([Promise.resolve().then(body), stalled]); } catch (error) {
    if (error instanceof ConfirmedDefect) return error;
    throw error;
  } finally { stopTimer(timer); }
  return null;
}
