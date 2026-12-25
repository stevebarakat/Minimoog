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
export async function diagnose(body: () => unknown) {
  try { await body(); } catch (error) {
    if (error instanceof ConfirmedDefect) return error;
    throw error;
  }
  return null;
}
