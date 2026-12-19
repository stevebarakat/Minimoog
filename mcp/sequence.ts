export type NoteStep = {
  midi: number | null;
  ms: number;
  gapMs?: number;
};

export type SequenceDeps = {
  send: (request: { type: "noteOn" | "noteOff"; midi: number }) => Promise<unknown>;
  sleep: (ms: number) => Promise<void>;
  cancelled: () => boolean;
};

/**
 * Plays note steps with the same timing play_notes has always used: note on,
 * hold, note off, then the gap (20 ms by default). A cancellation is checked
 * before every note and after every hold.
 */
export async function playSequence(
  steps: NoteStep[],
  { send, sleep, cancelled }: SequenceDeps
): Promise<{ played: number; stopped: boolean }> {
  let played = 0;
  let stopped = false;
  for (const step of steps) {
    if (cancelled()) {
      stopped = true;
      break;
    }
    played++;
    if (step.midi !== null) await send({ type: "noteOn", midi: step.midi });
    await sleep(step.ms);
    if (cancelled()) {
      stopped = true;
      break;
    }
    if (step.midi !== null) await send({ type: "noteOff", midi: step.midi });
    await sleep(step.gapMs ?? 20);
  }
  return { played, stopped: stopped || cancelled() };
}
