import { screen, fireEvent, act, cleanup } from "@testing-library/react";
import { vi, describe, it, beforeEach, afterEach, expect } from "vitest";
import EffectsOut from "../EffectsOut";
import { useSynthStore } from "@/store/synthStore";
import { useIsSynthDisabled } from "@/store/selectors";
import { saveSynthSettings } from "@/utils/data";
import { createMockSynthState, renderWithProviders } from "@/test/testHelpers";

vi.unmock("@/store/synthStore");
vi.mock("@/store/selectors", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/store/selectors")>(),
  useIsSynthDisabled: vi.fn(() => false),
}));

beforeEach(() => {
  vi.clearAllMocks();
  useSynthStore.setState(createMockSynthState());
  vi.mocked(useIsSynthDisabled).mockReturnValue(false);
});
afterEach(cleanup);

describe("EffectsOut", () => {
  it("renders the volume and independent master effects switch", () => {
    renderWithProviders(<EffectsOut />, { withToast: true });
    expect(screen.getByRole("slider", { name: "Volume" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aux Output" })).toHaveAttribute("aria-pressed", "true");
  });

  it.each([[true, false], [false, true], [true, true], [false, false]])(
    "preserves delay=%s and reverb=%s across master off/on cycles",
    (delayEnabled, reverbEnabled) => {
      const state = useSynthStore.getState();
      useSynthStore.setState({ delay: { ...state.delay, enabled: delayEnabled }, reverb: { ...state.reverb, enabled: reverbEnabled } });
      const { delay, reverb, effectsVolume } = useSynthStore.getState();
      renderWithProviders(<EffectsOut />, { withToast: true });
      const toggle = screen.getByRole("button", { name: "Aux Output" });
      for (let cycle = 0; cycle < 2; cycle++) {
        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute("aria-pressed", "false");
        expect(useSynthStore.getState().effectsEnabled).toBe(false);
        expect(useSynthStore.getState().delay).toEqual(delay);
        expect(useSynthStore.getState().reverb).toEqual(reverb);
        fireEvent.click(toggle);
        expect(toggle).toHaveAttribute("aria-pressed", "true");
        expect(useSynthStore.getState().delay).toEqual(delay);
        expect(useSynthStore.getState().reverb).toEqual(reverb);
        expect(useSynthStore.getState().effectsVolume).toBe(effectsVolume);
      }
    }
  );

  it("keeps edits made to an individual effect while the master is off", () => {
    renderWithProviders(<EffectsOut />, { withToast: true });
    const toggle = screen.getByRole("button", { name: "Aux Output" });
    fireEvent.click(toggle);
    act(() => useSynthStore.getState().setReverb({ enabled: true }));
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(useSynthStore.getState().delay.enabled).toBe(false);
    expect(useSynthStore.getState().reverb.enabled).toBe(true);
  });

  it("persists the master switch without replacing the individual settings", () => {
    renderWithProviders(<EffectsOut />, { withToast: true });
    fireEvent.click(screen.getByRole("button", { name: "Aux Output" }));
    expect(saveSynthSettings).toHaveBeenLastCalledWith(expect.objectContaining({
      effectsEnabled: false,
      delay: expect.objectContaining({ enabled: false }),
      reverb: expect.objectContaining({ enabled: false }),
    }));
  });

  it("changes the volume independently", () => {
    renderWithProviders(<EffectsOut />, { withToast: true });
    const knob = screen.getByRole("slider");
    const previous = useSynthStore.getState().effectsVolume;
    act(() => knob.focus());
    fireEvent.keyDown(knob, { key: "ArrowUp" });
    expect(useSynthStore.getState().effectsVolume).toBeGreaterThan(previous);
    expect(useSynthStore.getState().effectsEnabled).toBe(true);
  });

  it("does not toggle the master when the synth controls are disabled", () => {
    vi.mocked(useIsSynthDisabled).mockReturnValue(true);
    renderWithProviders(<EffectsOut />, { withToast: true });
    fireEvent.click(screen.getByRole("button", { name: "Aux Output" }));
    expect(useSynthStore.getState().effectsEnabled).toBe(true);
    expect(screen.getByRole("slider").className).toContain("disabled");
  });
});
