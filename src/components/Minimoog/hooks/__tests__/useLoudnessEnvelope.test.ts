import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { useLoudnessEnvelope } from "../useLoudnessEnvelope";

vi.mock("@/store/synthStore", () => ({ useSynthStore: vi.fn() }));

function setup(state: AudioContextState, decaySwitchOn = false) {
  vi.mocked(useSynthStore).mockReturnValue(
    createMockStore({ glideOn: false, decaySwitchOn })
  );
  const gain = {
    value: 1,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  };
  const osc = { triggerAttack: vi.fn(), triggerRelease: vi.fn() };
  const { result } = renderHook(() =>
    useLoudnessEnvelope({
      audioContext: { state, currentTime: 2 } as unknown as AudioContext,
      loudnessEnvelopeGain: { gain } as unknown as GainNode,
      osc1: osc as never,
      osc2: null,
      osc3: null,
    })
  );
  return { gain, osc, release: () => result.current.triggerRelease() };
}

describe("useLoudnessEnvelope release", () => {
  it.each([false, true])(
    "silences the note at once while suspended (decay switch %s)",
    (decaySwitchOn) => {
      const { gain, osc, release } = setup("suspended", decaySwitchOn);
      release();

      expect(gain.cancelScheduledValues).toHaveBeenCalledWith(2);
      expect(gain.setValueAtTime.mock.calls).toEqual([[0, 2]]);
      expect(gain.linearRampToValueAtTime).not.toHaveBeenCalled();
      expect(osc.triggerRelease).toHaveBeenCalledOnce();
    }
  );

  it("fades from the current level while running", () => {
    const { gain, release } = setup("running");
    release();

    expect(gain.setValueAtTime.mock.calls).toEqual([[1, 2]]);
    expect(gain.linearRampToValueAtTime).toHaveBeenCalledWith(
      0,
      expect.any(Number)
    );
  });
});
