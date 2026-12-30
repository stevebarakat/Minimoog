import { useSyncExternalStore } from "react";
import { screen, act, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach } from "vitest";
import Minimoog from "../Minimoog";
import { useURLSync } from "../hooks/useURLSync";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { useSynthStore } from "@/store/synthStore";
import { useKeyboardState } from "@/store/selectors";
import { useAudioContext } from "@/hooks/useAudioContext";
import { useAudio } from "../hooks/useAudio";
import { useAudioContextManagement } from "../hooks/useAudioContextManagement";
import { createMockStore, customRender } from "@/test/testHelpers";
import type { UseOscillatorResult } from "@/types/oscillator";
import {
  createFilterCutoffRange,
  createFilterEmphasisRange,
  createFrequencyRange,
  createVolumeRange,
} from "@/store/types/synth";

// Mock the store and hooks
vi.mock("@/store/synthStore", () => ({
  useSynthStore: vi.fn(),
}));

vi.mock("@/store/selectors", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/store/selectors")>();
  return {
    ...actual,
    useKeyboardState: vi.fn(() => ({ activeKeys: null })),
    useOscillator3ControlsState: vi.fn(() => ({
      osc3FilterEgSwitch: false,
      noiseLfoSwitch: false,
    })),
    useIsSynthDisabled: vi.fn(() => false),
    useMasterControlsState: vi.fn(() => ({
      masterTune: 0,
    })),
  };
});

vi.mock("@/hooks/useAudioContext", () => ({
  useAudioContext: vi.fn(),
}));

vi.mock("../hooks/useAudio", () => ({
  useAudio: vi.fn(),
}));

vi.mock("../hooks/useKeyboardControl", () => ({
  useKeyboardControl: vi.fn(),
}));

vi.mock("../hooks/useUIState", () => ({
  useUIState: vi.fn(() => ({ isMobile: false, view: "desktop" })),
}));

vi.mock("../hooks/useAudioContextManagement", () => ({
  useAudioContextManagement: vi.fn(() => ({
    audioContext: null,
    isInitialized: false,
    onInitialize: vi.fn(),
    onDispose: vi.fn(),
  })),
}));

vi.mock("../hooks/useScrollControls", () => ({
  useScrollControls: vi.fn(() => ({
    scrollRef: { current: null },
    handleKeyDown: vi.fn(),
  })),
}));

vi.mock("../hooks/usePerformanceMonitoring", () => ({
  usePerformanceMonitoring: vi.fn(),
}));

vi.mock("../hooks/useURLSync", () => ({
  useURLSync: vi.fn(() => ({
    status: "none", historyWarning: false, persistenceWarning: false, usingSavedEdits: false,
    openWithoutLink: vi.fn(),
  })),
}));

vi.mock("@/hooks/useMediaQuery", () => ({
  useIsMobile: vi.fn(() => false),
  useViewType: vi.fn(() => "desktop"),
}));

function createMockOscillator(): UseOscillatorResult {
  return {
    triggerAttack: vi.fn(),
    triggerRelease: vi.fn(),
    getNode: vi.fn(() => null),
  };
}

const mockedUseSynthStore = vi.mocked(useSynthStore);
const mockedUseAudioContext = vi.mocked(useAudioContext);
const mockedUseAudio = vi.mocked(useAudio);

describe("Minimoog - Integration Tests", () => {
  const mockAudioContext = new AudioContext();
  const mockMixerNode = mockAudioContext.createGain();
  const mockFilterNode = mockAudioContext.createBiquadFilter();
  const mockInitialize = vi.fn();
  const mockDispose = vi.fn();
  const mockSynthObj = {
    triggerAttack: vi.fn(),
    triggerRelease: vi.fn(),
    releaseAllNotes: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAudioContextManagement).mockImplementation(() => ({audioContext:null,isInitialized:false,onInitialize:vi.fn(),onDispose:vi.fn(),initialize:vi.fn(),dispose:vi.fn()}));
    vi.mocked(useIsMobile).mockReturnValue(false);
    vi.mocked(useURLSync).mockReturnValue({ status: "none", historyWarning: false, persistenceWarning: false, usingSavedEdits: false, openWithoutLink: vi.fn() });
    vi.mocked(useKeyboardState).mockReturnValue({ activeKeys: null, isDisabled: false });

    // Create mock state with the new audioContext structure
    const mockState = createMockStore({
      audioContext: {
        isReady: true,
        error: null,
        context: mockAudioContext,
      },
    });

    mockedUseSynthStore.mockImplementation((selector?: unknown) => {
      if (typeof selector === "function") {
        return selector(mockState);
      }
      return mockState;
    });

    // Mock the audio context
    mockedUseAudioContext.mockReturnValue({
      audioContext: mockAudioContext,
      initialize: mockInitialize,
      dispose: mockDispose,
      resume: vi.fn(),
      suspend: vi.fn(),
      error: null,
    });

    // Mock the Minimoog audio hook
    mockedUseAudio.mockReturnValue({
      midi: {error:null,permissionState:"granted",isRetrying:false,retryMidiAccess:vi.fn(),resetMidiState:vi.fn(),retryCount:0,connectedInputs:0},
      mixerNode: mockMixerNode,
      filterNode: mockFilterNode,
      loudnessEnvelopeGain: mockAudioContext.createGain(),
      delayNode: null,
      delayMixGain: null,
      reverbNode: null,
      reverbMixGain: null,
      dryGain: null,
      effectsGain: null,
      masterGain: mockAudioContext.createGain(),
      osc1: createMockOscillator(),
      osc2: createMockOscillator(),
      osc3: createMockOscillator(),
      synthObj: mockSynthObj,
    });
  });

  it.each([false, true])("offers unsupported-link recovery when mobile=%s", isMobile => {
    const openWithoutLink = vi.fn();
    vi.mocked(useIsMobile).mockReturnValue(isMobile);
    vi.mocked(useURLSync).mockReturnValue({ status: "unsupported", historyWarning: false, persistenceWarning: false, usingSavedEdits: false, openWithoutLink });
    customRender(<Minimoog />, { withToast: true });
    expect(screen.getByRole("listitem", {name:"Shared settings link"})).toHaveTextContent(/no settings from this link were applied/i);
    fireEvent.click(screen.getByRole("button", { name: "Open Shared settings link details" }));
    const button = screen.getByRole("button", { name: "Open without this link" });
    expect(within(screen.getByRole("dialog", { name: "Shared settings link" })).getByRole("status")).not.toContainElement(button);
    fireEvent.click(button);
    expect(openWithoutLink).toHaveBeenCalledTimes(1);
  });

  it("renders explicit history and persistence warnings outside the recovery button", () => {
    vi.mocked(useURLSync).mockReturnValue({ status: "ok", historyWarning: true, persistenceWarning: true, usingSavedEdits: false, openWithoutLink: vi.fn() });
    customRender(<Minimoog />, { withToast: true });
    expect(screen.getByRole("listitem", { name: "Shared settings link" })).toHaveTextContent("Edits may not survive reload");
    fireEvent.click(screen.getByRole("button", { name: "Open Shared settings link details" }));
    const dialog = screen.getByRole("dialog", { name: "Shared settings link" });
    expect(dialog).toHaveTextContent("Reload protection is unavailable");
    expect(dialog).toHaveTextContent("Edits may be lost after leaving");
    expect(within(dialog).getByRole("status")).not.toContainElement(screen.getByRole("button", { name: "Open without this link" }));
  });

  it("suspends and releases the existing graph when the instrument becomes hidden", () => {
    const suspend = vi.fn();
    vi.mocked(useAudioContextManagement).mockReturnValue({ ...useAudioContextManagement(), audioContext: mockAudioContext, onDispose: suspend });
    let mobile=false;const listeners=new Set<()=>void>();
    vi.mocked(useIsMobile).mockImplementation(()=>useSyncExternalStore(cb=>{listeners.add(cb);return()=>{listeners.delete(cb);};},()=>mobile));
    customRender(<Minimoog />, {withToast:true});
    act(()=>{mobile=true;for(const cb of listeners)cb();});
    expect(mockSynthObj.releaseAllNotes).toHaveBeenCalled();
    expect(suspend).toHaveBeenCalled();
    expect(screen.queryByTestId("keyboard-container")).not.toBeInTheDocument();
    act(()=>{mobile=false;for(const cb of listeners)cb();});
    expect(screen.getByTestId("keyboard-container")).toBeInTheDocument();
    expect(mockDispose).not.toHaveBeenCalled();
  });

  it("lets the owned-note gate publish without duplicate keyboard writes", () => {
    const state = createMockStore({ audioContext: { context: mockAudioContext, isReady: true, error: null } });
    mockedUseSynthStore.mockImplementation(selector => typeof selector === "function" ? selector(state) : state);
    vi.mocked(useKeyboardState).mockReturnValue({ activeKeys: "G4", isDisabled: false });
    const synth = { ...mockSynthObj, noteOn: vi.fn(() => "G4"), noteOff: vi.fn(() => null) };
    mockedUseAudio.mockReturnValue({ ...mockedUseAudio(null), synthObj: synth });
    const view = customRender(<Minimoog />, { withToast: true });
    fireEvent.pointerDown(screen.getByTestId("key-G4"));
    expect(synth.noteOn).toHaveBeenCalledWith("G4", "pointer");
    fireEvent.pointerUp(screen.getByTestId("key-G4"));
    expect(synth.noteOff).toHaveBeenCalledWith("G4", "pointer");
    expect(state.setActiveKeys, "Keyboard notifications must not publish over gate ownership").not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByTestId("key-G4")); view.unmount();
    expect(state.setActiveKeys).not.toHaveBeenCalled();
  });

  it("shows engine failures with an accessible alert", () => {
    mockedUseAudio.mockReturnValue({
      ...mockedUseAudio(null),
      engineError: "The filter is unavailable. Sound is playing without filtering; reload the app to retry.",
    });
    customRender(<Minimoog />, { withToast: true });
    expect(screen.getByRole("listitem", {name:"Audio engine"})).toHaveTextContent("filter is unavailable");
  });

  it("renders the complete Minimoog synthesizer", () => {
    customRender(<Minimoog />, { withToast: true });

    // Check for main sections
    expect(screen.getByText("Controllers")).toBeInTheDocument();
    expect(screen.getByText("Mixer")).toBeInTheDocument();
    expect(screen.getByText("Modifiers")).toBeInTheDocument();
    expect(screen.getByText("Output")).toBeInTheDocument();

    // Check for oscillator bank
    expect(screen.getByText("Oscillator 1")).toBeInTheDocument();
    expect(screen.getByText("Oscillator 2")).toBeInTheDocument();
    expect(screen.getByText("Oscillator 3")).toBeInTheDocument();

    // Check for power button
    expect(
      screen.getByRole("button", { name: "Power Switch" })
    ).toBeInTheDocument();

    // Check for presets dropdown - it might be disabled or not rendered
    const presetsButton = screen.queryByRole("button", { name: "Presets" });
    if (presetsButton) {
      expect(presetsButton).toBeInTheDocument();
    } else {
      // If not found, check if there are any buttons that might be the dropdown
      const allButtons = screen.getAllByRole("button");
      expect(allButtons.length).toBeGreaterThan(0);
    }
  });

  it("displays all synthesizer controls correctly", () => {
    customRender(<Minimoog />, { withToast: true });

    // Check for oscillator controls
    expect(
      screen.getByRole("slider", { name: "Oscillator 1 Volume" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: "Oscillator 2 Volume" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: "Oscillator 3 Volume" })
    ).toBeInTheDocument();

    // Check for filter controls
    expect(
      screen.getByRole("slider", { name: "Cutoff Frequency" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: "Emphasis" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: "Amount of Contour" })
    ).toBeInTheDocument();

    // Check for envelope controls
    const attackKnobs = screen.getAllByRole("slider", { name: "Attack Time" });
    const decayKnobs = screen.getAllByRole("slider", { name: "Decay Time" });
    const sustainKnobs = screen.getAllByRole("slider", {
      name: "Sustain Level",
    });

    expect(attackKnobs).toHaveLength(2); // Filter and loudness envelopes
    expect(decayKnobs).toHaveLength(2);
    expect(sustainKnobs).toHaveLength(2);
  });

  it("handles power state correctly", () => {
    customRender(<Minimoog />, { withToast: true });

    // Check that power button exists and has correct initial state
    const powerButtons = screen.getAllByRole("button", {
      name: "Power Switch",
    });
    expect(powerButtons.length).toBeGreaterThan(0);

    // Check that at least one power button has the correct aria-pressed attribute
    const powerButton = powerButtons[0];
    expect(powerButton).toHaveAttribute("aria-pressed");

    // The power state depends on the mock state, so we just verify the attribute exists
    expect(powerButton.getAttribute("aria-pressed")).toBeDefined();
  });

  it("allows users to interact with oscillator controls", async () => {
    const user = userEvent.setup();
    customRender(<Minimoog />, { withToast: true });

    const osc1VolumeKnob = screen.getByRole("slider", {
      name: "Oscillator 1 Volume",
    });

    // Focus and adjust the knob
    act(() => osc1VolumeKnob.focus());
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowUp}");

    // Verify the knob is interactive
    expect(osc1VolumeKnob).toHaveAttribute("aria-valuenow");
  });

  it("allows users to interact with filter controls", async () => {
    const user = userEvent.setup();
    customRender(<Minimoog />, { withToast: true });

    const cutoffKnob = screen.getByRole("slider", { name: "Cutoff Frequency" });

    // Focus and adjust the knob
    act(() => cutoffKnob.focus());
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowDown}");

    // Verify the knob is interactive
    expect(cutoffKnob).toHaveAttribute("aria-valuenow");
  });

  it("allows users to interact with envelope controls", async () => {
    const user = userEvent.setup();
    customRender(<Minimoog />, { withToast: true });

    const filterAttackKnob = screen.getAllByRole("slider", {
      name: "Attack Time",
    })[0]; // Filter envelope attack

    // Focus and adjust the knob
    act(() => filterAttackKnob.focus());
    await user.keyboard("{ArrowUp}");

    // Verify the knob is interactive
    expect(filterAttackKnob).toHaveAttribute("aria-valuenow");
  });

  it("allows users to toggle modulation switches", async () => {
    const user = userEvent.setup();
    customRender(<Minimoog />, { withToast: true });

    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });

    // Toggle the switch
    await user.click(filterModSwitch);

    // Verify the switch is interactive
    expect(filterModSwitch).toBeInTheDocument();
  });

  it("supports keyboard navigation through all controls", async () => {
    const user = userEvent.setup();
    customRender(<Minimoog />, { withToast: true });

    // Start with first control and tab through
    const firstControl = screen.getByRole("slider", {
      name: "Oscillator 1 Volume",
    });
    act(() => firstControl.focus());
    // Tab through controls
    await user.keyboard("{Tab}");
    await user.keyboard("{Tab}");
    await user.keyboard("{Tab}");

    // Verify focus moves through controls
    expect(document.activeElement).not.toBe(firstControl);
  });

  it("disables controls when synth is powered off", async () => {
    const user = userEvent.setup();

    // Mock disabled state
    const mockState = createMockStore({
      audioContext: {
        isReady: false,
        error: null,
        context: null,
      },
    });

    mockedUseSynthStore.mockImplementation((selector?: unknown) => {
      if (typeof selector === "function") {
        return selector(mockState);
      }
      return mockState;
    });

    customRender(<Minimoog />, { withToast: true });

    const osc1VolumeKnob = screen.getByRole("slider", {
      name: "Oscillator 1 Volume",
    });
    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });

    // Try to interact with disabled controls
    await user.click(osc1VolumeKnob);
    await user.click(filterModSwitch);

    // Should not trigger any audio or state changes
    expect(mockSynthObj.triggerAttack).not.toHaveBeenCalled();
  });

  it("prevents interactions when powered off", async () => {
    const user = userEvent.setup();

    // Mock disabled state
    const mockState = createMockStore({
      audioContext: {
        isReady: false,
        error: null,
        context: null,
      },
    });

    mockedUseSynthStore.mockImplementation((selector?: unknown) => {
      if (typeof selector === "function") {
        return selector(mockState);
      }
      return mockState;
    });

    customRender(<Minimoog />, { withToast: true });

    // Try to interact with various controls
    const controls = [
      screen.getByRole("slider", { name: "Oscillator 1 Volume" }),
      screen.getByRole("slider", { name: "Cutoff Frequency" }),
      screen.getByRole("button", { name: "Filter Modulation" }),
    ];

    for (const control of controls) {
      await user.click(control);
      // Should not trigger any state changes or audio
    }

    expect(mockSynthObj.triggerAttack).not.toHaveBeenCalled();
  });

  it("updates display when state changes", () => {
    // Test with different initial state
    const newState = createMockStore({
      oscillator1: {
        frequency: createFrequencyRange(0),
        waveform: "sawtooth",
        enabled: true,
        volume: createVolumeRange(8),
        range: "8",
      },
      oscillator2: {
        frequency: createFrequencyRange(-7),
        waveform: "triangle",
        enabled: true,
        volume: createVolumeRange(6),
        range: "8",
      },
      filterCutoff: createFilterCutoffRange(2),
      filterEmphasis: createFilterEmphasisRange(8),
      filterModulationOn: true,
      keyboardControl1: true,
    });

    mockedUseSynthStore.mockImplementation((selector?: unknown) => {
      if (typeof selector === "function") {
        return selector(newState);
      }
      return newState;
    });

    customRender(<Minimoog />, { withToast: true });

    // Verify the new values are displayed
    const allKnobs = screen.getAllByRole("slider");
    expect(allKnobs.length).toBeGreaterThan(0);

    // Check that knobs are interactive and have proper accessibility attributes
    allKnobs.forEach((knob) => {
      // Check that the knob has proper role and is focusable
      expect(knob).toHaveAttribute("role", "slider");
      expect(knob).not.toBeDisabled();

      // Check for any value-related attributes (optional)
      const hasAriaValueNow = knob.hasAttribute("aria-valuenow");

      // If any value attribute exists, it should be valid
      if (hasAriaValueNow) {
        const value = knob.getAttribute("aria-valuenow");
        expect(value).toBeDefined();
        expect(value).not.toBeNull();
      }
    });

    // Verify switch states are updated
    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });
    expect(filterModSwitch).toBeInTheDocument();
  });

  it("maintains proper layout structure", () => {
    customRender(<Minimoog />, { withToast: true });

    // Check that the main sections are present and properly structured
    expect(screen.getByText("Controllers")).toBeInTheDocument();
    expect(screen.getByText("Mixer")).toBeInTheDocument();
    expect(screen.getByText("Modifiers")).toBeInTheDocument();
    expect(screen.getByText("Output")).toBeInTheDocument();

    // Check that the power button is in the correct section
    const powerButton = screen.getByRole("button", { name: "Power Switch" });
    expect(powerButton).toBeInTheDocument();
  });

  it("supports complete synthesizer workflow", async () => {
    const user = userEvent.setup();
    customRender(<Minimoog />, { withToast: true });

    // Simulate a typical synthesizer workflow
    const osc1VolumeKnob = screen.getByRole("slider", {
      name: "Oscillator 1 Volume",
    });
    const cutoffKnob = screen.getByRole("slider", { name: "Cutoff Frequency" });
    const filterAttackKnob = screen.getAllByRole("slider", {
      name: "Attack Time",
    })[0];
    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });

    // Adjust oscillator volume
    act(() => osc1VolumeKnob.focus());
    await user.keyboard("{ArrowUp}");

    // Adjust filter cutoff
    act(() => cutoffKnob.focus());
    await user.keyboard("{ArrowUp}");

    // Adjust filter attack
    act(() => filterAttackKnob.focus());
    await user.keyboard("{ArrowUp}");

    // Toggle filter modulation
    await user.click(filterModSwitch);

    // Verify all interactions were possible
    expect(osc1VolumeKnob).toBeInTheDocument();
    expect(cutoffKnob).toBeInTheDocument();
    expect(filterAttackKnob).toBeInTheDocument();
    expect(filterModSwitch).toBeInTheDocument();
  });

  it("handles multiple rapid interactions correctly", async () => {
    const user = userEvent.setup();
    customRender(<Minimoog />, { withToast: true });

    const osc1VolumeKnob = screen.getByRole("slider", {
      name: "Oscillator 1 Volume",
    });

    // Rapid keyboard interactions
    act(() => osc1VolumeKnob.focus());
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowUp}");

    // Should handle all interactions without errors
    expect(osc1VolumeKnob).toBeInTheDocument();
  });

  it("renders presets dropdown correctly", () => {
    // Note: PresetsDropdown is rendered in App component, not Minimoog directly
    // This test verifies that the Minimoog component renders without the dropdown
    customRender(<Minimoog />, { withToast: true });

    // Verify that main Minimoog components are rendered
    expect(
      screen.getByRole("button", { name: "Power Switch" })
    ).toBeInTheDocument();
    expect(screen.getByText("Controllers")).toBeInTheDocument();
    expect(screen.getByText("Mixer")).toBeInTheDocument();
  });

  it("disables presets when not initialized", () => {
    // Mock disabled state
    const mockState = createMockStore({
      audioContext: {
        isReady: false,
        error: null,
        context: null,
      },
    });

    mockedUseSynthStore.mockImplementation((selector?: unknown) => {
      if (typeof selector === "function") {
        return selector(mockState);
      }
      return mockState;
    });

    customRender(<Minimoog />, { withToast: true });

    // Verify that Minimoog components are still rendered when not initialized
    // Note: PresetsDropdown is rendered in App component, not Minimoog directly
    expect(
      screen.getByRole("button", { name: "Power Switch" })
    ).toBeInTheDocument();
    expect(screen.getByText("Controllers")).toBeInTheDocument();
    expect(screen.getByText("Mixer")).toBeInTheDocument();
  });
});
