import { describe, expect, it, vi } from "vitest";
import { playSequence } from "../sequence";
import type { NoteStep } from "../sequence";

function deps(overrides: Partial<Parameters<typeof playSequence>[1]> = {}) {
  const events: string[] = [];
  return {
    events,
    deps: {
      send: vi.fn(async (request: { type: string; midi: number }) => {
        events.push(`${request.type}:${request.midi}`);
      }),
      sleep: vi.fn(async (ms: number) => {
        events.push(`sleep:${ms}`);
      }),
      cancelled: vi.fn(() => false),
      ...overrides,
    },
  };
}

describe("playSequence", () => {
  it("plays notes in order with their hold and gap", async () => {
    const steps: NoteStep[] = [
      { midi: 60, ms: 100, gapMs: 10 },
      { midi: null, ms: 50 },
    ];
    const { deps: d, events } = deps();
    const result = await playSequence(steps, d);

    expect(result).toEqual({ played: 2, stopped: false });
    expect(events).toEqual([
      "noteOn:60",
      "sleep:100",
      "noteOff:60",
      "sleep:10",
      "sleep:50",
      "sleep:20",
    ]);
  });

  it("uses 20 ms between notes when no gap is given", async () => {
    const { deps: d } = deps();
    await playSequence([{ midi: 64, ms: 30 }], d);
    expect(d.sleep).toHaveBeenNthCalledWith(2, 20);
  });

  it("stops before a note when cancelled", async () => {
    const { deps: d } = deps();
    d.cancelled.mockReturnValueOnce(false).mockReturnValueOnce(true);
    const result = await playSequence(
      [
        { midi: 60, ms: 100 },
        { midi: 62, ms: 100 },
      ],
      d
    );
    expect(result.played).toBe(1);
    expect(result.stopped).toBe(true);
    expect(d.send).toHaveBeenCalledTimes(1);
  });

  it("stops after a sleep without sending the note off", async () => {
    let cancelled = false;
    const sent: string[] = [];
    const result = await playSequence([{ midi: 60, ms: 100 }], {
      send: async (request) => {
        sent.push(request.type);
      },
      sleep: async () => {
        cancelled = true;
      },
      cancelled: () => cancelled,
    });
    expect(result.played).toBe(1);
    expect(result.stopped).toBe(true);
    expect(sent).toEqual(["noteOn"]);
  });

  it("counts the steps that were started", async () => {
    const { deps: d } = deps();
    const result = await playSequence(
      [
        { midi: 60, ms: 10 },
        { midi: 62, ms: 10 },
        { midi: 64, ms: 10 },
      ],
      d
    );
    expect(result.played).toBe(3);
    expect(result.stopped).toBe(false);
  });
});
