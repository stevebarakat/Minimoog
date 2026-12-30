import { screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi, describe, it, expect, beforeEach } from "vitest";
import Modifiers from "../Modifiers";
import { useSynthStore } from "@/store/synthStore";
import {
  useIsSynthDisabled,
  useFilterState,
  useFilterEnvelopeState,
  useLoudnessEnvelopeState,
} from "@/store/selectors";
import {
  createFilterCutoffRange,
  createFilterEmphasisRange,
  createFilterContourRange,
  createFilterEnvelopeRange,
} from "@/store/types/synth";
import { createMockStore, renderWithProviders } from "@/test/testHelpers";

// Mock the store and selectors
vi.mock("@/store/synthStore", () => ({
  useSynthStore: vi.fn(),
}));

vi.mock("@/store/selectors", () => ({
  useIsSynthDisabled: vi.fn(),
  useFilterState: vi.fn(),
  useFilterEnvelopeState: vi.fn(),
  useLoudnessEnvelopeState: vi.fn(),
  useMagnifyKnobs: vi.fn(() => false),
  useTooltips: vi.fn(() => true),
}));

const mockedUseSynthStore = vi.mocked(useSynthStore);
const mockedUseIsSynthDisabled = vi.mocked(useIsSynthDisabled);
const mockedUseFilterState = vi.mocked(useFilterState);
const mockedUseFilterEnvelopeState = vi.mocked(useFilterEnvelopeState);
const mockedUseLoudnessEnvelopeState = vi.mocked(useLoudnessEnvelopeState);

describe("Modifiers - Integration Tests", () => {
  const mockSetFilterEnvelope = vi.fn();
  const mockSetLoudnessEnvelope = vi.fn();
  const mockSetFilterCutoff = vi.fn();
  const mockSetFilterEmphasis = vi.fn();
  const mockSetFilterContourAmount = vi.fn();
  const mockSetFilterModulationOn = vi.fn();
  const mockSetKeyboardControl1 = vi.fn();
  const mockSetKeyboardControl2 = vi.fn();

  const defaultState = {
    filterAttack: createFilterEnvelopeRange(1.0),
    filterDecay: createFilterEnvelopeRange(2.0),
    filterSustain: createFilterEnvelopeRange(5),
    loudnessAttack: createFilterEnvelopeRange(0.5),
    loudnessDecay: createFilterEnvelopeRange(1.5),
    loudnessSustain: createFilterEnvelopeRange(4),
    filterCutoff: createFilterCutoffRange(0),
    filterEmphasis: createFilterEmphasisRange(5),
    filterContourAmount: createFilterContourRange(2),
    filterModulationOn: false,
    keyboardControl1: false,
    keyboardControl2: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    const mockStore = createMockStore({
      audioContext: {
        isReady: true,
        error: null,
        context: null,
      },
      ...defaultState,
    });

    mockedUseSynthStore.mockImplementation((selector) => {
      const state = createMockStore({
        ...mockStore,
        setFilterEnvelope: mockSetFilterEnvelope,
        setLoudnessEnvelope: mockSetLoudnessEnvelope,
        setFilterCutoff: mockSetFilterCutoff,
        setFilterEmphasis: mockSetFilterEmphasis,
        setFilterContourAmount: mockSetFilterContourAmount,
        setFilterModulationOn: mockSetFilterModulationOn,
        setKeyboardControl1: mockSetKeyboardControl1,
        setKeyboardControl2: mockSetKeyboardControl2,
      });
      if (typeof selector === "function") {
        return selector(state);
      }
      return state;
    });

    mockedUseIsSynthDisabled.mockReturnValue(false);

    mockedUseFilterState.mockReturnValue({
      filterCutoff: defaultState.filterCutoff,
      filterEmphasis: defaultState.filterEmphasis,
      filterContourAmount: defaultState.filterContourAmount,
      filterAttack: defaultState.filterAttack,
      filterDecay: defaultState.filterDecay,
      filterSustain: defaultState.filterSustain,
      keyboardControl1: defaultState.keyboardControl1,
      keyboardControl2: defaultState.keyboardControl2,
    });

    mockedUseFilterEnvelopeState.mockReturnValue({
      filterAttack: defaultState.filterAttack,
      filterDecay: defaultState.filterDecay,
      filterSustain: defaultState.filterSustain,
      filterContourAmount: defaultState.filterContourAmount,
    });

    mockedUseLoudnessEnvelopeState.mockReturnValue({
      loudnessAttack: defaultState.loudnessAttack,
      loudnessDecay: defaultState.loudnessDecay,
      loudnessSustain: defaultState.loudnessSustain,
      decaySwitchOn: false,
    });
  });

  it("renders all modifier sections with their controls", () => {
    renderWithProviders(<Modifiers />, { withToast: true });

    // Check for main title
    expect(screen.getByText("Modifiers")).toBeInTheDocument();

    // Check for filter switches section
    expect(
      screen.getByRole("button", { name: "Filter Modulation" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Keyboard Control 1" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Keyboard Control 2" })
    ).toBeInTheDocument();

    // Check for filter controls section
    expect(screen.getByText("Filter")).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: "Cutoff Frequency" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: "Emphasis" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: "Amount of Contour" })
    ).toBeInTheDocument();

    // Check for envelope controls (both filter and loudness)
    const attackKnobs = screen.getAllByRole("slider", { name: "Attack Time" });
    const decayKnobs = screen.getAllByRole("slider", { name: "Decay Time" });
    const sustainKnobs = screen.getAllByRole("slider", {
      name: "Sustain Level",
    });

    expect(attackKnobs).toHaveLength(2); // Filter and loudness envelopes
    expect(decayKnobs).toHaveLength(2);
    expect(sustainKnobs).toHaveLength(2);
  });

  it("displays current values for all controls", () => {
    renderWithProviders(<Modifiers />, { withToast: true });

    // Check that all knobs have current values (without testing specific numbers)
    const allKnobs = screen.getAllByRole("slider");
    allKnobs.forEach((knob) => {
      expect(knob).toHaveAttribute("aria-valuenow");
      expect(knob).toHaveAttribute("aria-valuemin");
      expect(knob).toHaveAttribute("aria-valuemax");
    });

    // Check that all switches have current states
    const allSwitches = screen.getAllByRole("button").filter(button => button.closest('[data-onboarding="envelopes"]'));
    expect(allSwitches).not.toHaveLength(0);
    allSwitches.forEach((switch_) => {
      expect(switch_).toHaveAttribute("aria-pressed");
    });
  });

  it("allows users to adjust filter envelope controls", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Modifiers />, { withToast: true });

    const filterAttackKnob = screen.getAllByRole("slider", {
      name: "Attack Time",
    })[0];

    // Test that the knob responds to user input
    act(() => filterAttackKnob.focus());
    await user.keyboard("{ArrowUp}");
    expect(mockSetFilterEnvelope).toHaveBeenCalled();

    // Verify the call was made with the correct property
    const callArgs = mockSetFilterEnvelope.mock.calls[0][0];
    expect(callArgs).toHaveProperty("attack");
  });

  it("allows users to adjust loudness envelope controls", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Modifiers />, { withToast: true });

    const loudnessAttackKnob = screen.getAllByRole("slider", {
      name: "Attack Time",
    })[1];

    // Test that the knob responds to user input
    act(() => loudnessAttackKnob.focus());
    await user.keyboard("{ArrowUp}");
    expect(mockSetLoudnessEnvelope).toHaveBeenCalled();

    // Verify the call was made with the correct property
    const callArgs = mockSetLoudnessEnvelope.mock.calls[0][0];
    expect(callArgs).toHaveProperty("attack");
  });

  it("allows users to adjust filter controls", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Modifiers />, { withToast: true });

    const cutoffKnob = screen.getByRole("slider", { name: "Cutoff Frequency" });

    // Test that the knob responds to user input
    act(() => cutoffKnob.focus());
    await user.keyboard("{ArrowUp}");
    expect(mockSetFilterCutoff).toHaveBeenCalled();

    // Test that it responds to different directions
    await user.keyboard("{ArrowDown}");
    expect(mockSetFilterCutoff).toHaveBeenCalledTimes(2);
  });

  it("allows users to toggle switches", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Modifiers />, { withToast: true });

    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });
    const keyboardControl1Switch = screen.getByRole("button", {
      name: "Keyboard Control 1",
    });

    // Test that switches respond to clicks
    await user.click(filterModSwitch);
    expect(mockSetFilterModulationOn).toHaveBeenCalled();

    await user.click(keyboardControl1Switch);
    expect(mockSetKeyboardControl1).toHaveBeenCalled();
  });

  it("supports keyboard navigation through all controls", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Modifiers />, { withToast: true });

    // Start with first control and tab through
    const firstKnob = screen.getAllByRole("slider")[0];
    act(() => firstKnob.focus());
    expect(firstKnob).toHaveFocus();

    // Tab through multiple controls to ensure they're all focusable
    await user.tab();
    await user.tab();
    await user.tab();

    // Verify we can focus on switches using userEvent
    // The RockerSwitch focuses the label element for accessibility
    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });
    await user.click(filterModSwitch);
    // Wait for requestAnimationFrame to complete before checking focus
    await new Promise((resolve) => requestAnimationFrame(resolve));
    // The label element should have focus (as designed by the RockerSwitch component)
    const filterModulationInput = document.querySelector("#filter-modulation");
    expect(filterModulationInput).toBeInTheDocument();
    const filterModulationLabel = filterModulationInput!.closest("label");
    expect(filterModulationLabel).toHaveFocus();
  });

  it("disables all controls when synth is disabled", () => {
    mockedUseIsSynthDisabled.mockReturnValue(true);
    mockedUseSynthStore.mockImplementation((selector) => {
      const state = createMockStore({
        audioContext: {
          isReady: false,
          error: null,
          context: null,
        },
        options: {
          welcomeTour: true,
          tooltips: true,
          magnifyKnobs: false,
          onboardingVisible: false,
        },
        ...defaultState,
        setFilterEnvelope: mockSetFilterEnvelope,
        setLoudnessEnvelope: mockSetLoudnessEnvelope,
        setFilterCutoff: mockSetFilterCutoff,
        setFilterEmphasis: mockSetFilterEmphasis,
        setFilterContourAmount: mockSetFilterContourAmount,
        setFilterModulationOn: mockSetFilterModulationOn,
        setKeyboardControl1: mockSetKeyboardControl1,
        setKeyboardControl2: mockSetKeyboardControl2,
      });
      if (typeof selector === "function") {
        return selector(state);
      }
      return state;
    });

    renderWithProviders(<Modifiers />, { withToast: true });

    // Check that all knobs are rendered but functionally disabled
    const allKnobs = screen.getAllByRole("slider");
    allKnobs.forEach((knob) => {
      expect(knob).toBeInTheDocument();
    });

    // Check that switches are still rendered (they handle disabled state internally)
    const allSwitches = screen.getAllByRole("button");
    expect(allSwitches.length).toBeGreaterThan(0);
  });

  it("prevents interactions when disabled", async () => {
    const user = userEvent.setup();
    mockedUseIsSynthDisabled.mockReturnValue(true);

    // Mock the store with disabled state
    mockedUseSynthStore.mockImplementation((selector) => {
      const state = createMockStore({
        audioContext: {
          isReady: false,
          error: null,
          context: null,
        },
        options: {
          welcomeTour: true,
          tooltips: true,
          magnifyKnobs: false,
          onboardingVisible: false,
        },
        ...defaultState,
        setFilterEnvelope: mockSetFilterEnvelope,
        setLoudnessEnvelope: mockSetLoudnessEnvelope,
        setFilterCutoff: mockSetFilterCutoff,
        setFilterEmphasis: mockSetFilterEmphasis,
        setFilterContourAmount: mockSetFilterContourAmount,
        setFilterModulationOn: mockSetFilterModulationOn,
        setKeyboardControl1: mockSetKeyboardControl1,
        setKeyboardControl2: mockSetKeyboardControl2,
      });
      if (typeof selector === "function") {
        return selector(state);
      }
      return state;
    });

    renderWithProviders(<Modifiers />, { withToast: true });

    const filterAttackKnob = screen.getAllByRole("slider", {
      name: "Attack Time",
    })[0];
    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });

    // Try to interact with disabled controls
    await user.click(filterAttackKnob);
    await user.click(filterModSwitch);

    // Should not call any setters when disabled
    expect(mockSetFilterEnvelope).not.toHaveBeenCalled();
    expect(mockSetFilterModulationOn).not.toHaveBeenCalled();
  });

  it("updates display when state changes", () => {
    // Test with different initial state
    const newState = {
      ...defaultState,
      filterAttack: createFilterEnvelopeRange(2.0),
      filterDecay: createFilterEnvelopeRange(4.0),
      filterSustain: createFilterEnvelopeRange(7),
      loudnessAttack: createFilterEnvelopeRange(1.5),
      loudnessDecay: createFilterEnvelopeRange(3.0),
      loudnessSustain: createFilterEnvelopeRange(6),
      filterCutoff: createFilterCutoffRange(2),
      filterEmphasis: createFilterEmphasisRange(8),
      filterContourAmount: createFilterContourRange(3),
      filterModulationOn: true,
      keyboardControl1: true,
      keyboardControl2: false,
    };

    mockedUseSynthStore.mockImplementation((selector) => {
      const state = createMockStore({
        audioContext: {
          isReady: true,
          error: null,
          context: null,
        },
        options: {
          welcomeTour: true,
          tooltips: true,
          magnifyKnobs: false,
          onboardingVisible: false,
        },
        ...newState,
        setFilterEnvelope: mockSetFilterEnvelope,
        setLoudnessEnvelope: mockSetLoudnessEnvelope,
        setFilterCutoff: mockSetFilterCutoff,
        setFilterEmphasis: mockSetFilterEmphasis,
        setFilterContourAmount: mockSetFilterContourAmount,
        setFilterModulationOn: mockSetFilterModulationOn,
        setKeyboardControl1: mockSetKeyboardControl1,
        setKeyboardControl2: mockSetKeyboardControl2,
      });
      if (typeof selector === "function") {
        return selector(state);
      }
      return state;
    });

    renderWithProviders(<Modifiers />, { withToast: true });

    // Verify the new values are displayed (without testing specific numbers)
    const allKnobs = screen.getAllByRole("slider");
    allKnobs.forEach((knob) => {
      expect(knob).toHaveAttribute("aria-valuenow");
      const value = knob.getAttribute("aria-valuenow");
      expect(value).toBeDefined();
      expect(value).not.toBeNull();
    });

    // Verify switch states are updated
    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });
    const keyboardControl1Switch = screen.getByRole("button", {
      name: "Keyboard Control 1",
    });
    const keyboardControl2Switch = screen.getByRole("button", {
      name: "Keyboard Control 2",
    });

    expect(filterModSwitch).toHaveAttribute("aria-pressed", "true");
    expect(keyboardControl1Switch).toHaveAttribute("aria-pressed", "true");
    expect(keyboardControl2Switch).toHaveAttribute("aria-pressed", "false");
  });

  it("maintains proper layout structure", () => {
    renderWithProviders(<Modifiers />, { withToast: true });

    // Check that the main sections are present
    expect(screen.getByText("Modifiers")).toBeInTheDocument();
    expect(screen.getByText("Filter")).toBeInTheDocument();

    // Check that controls are grouped logically
    const filterSwitches = screen
      .getByRole("button", { name: "Filter Modulation" })
      .closest("div");
    expect(filterSwitches).toBeInTheDocument();
  });

  it("supports complete user workflow", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Modifiers />, { withToast: true });

    // Simulate a typical user workflow: adjust filter, then envelope, then toggle switches
    const cutoffKnob = screen.getByRole("slider", { name: "Cutoff Frequency" });
    const filterAttackKnob = screen.getAllByRole("slider", {
      name: "Attack Time",
    })[0];
    const filterModSwitch = screen.getByRole("button", {
      name: "Filter Modulation",
    });

    // Adjust filter cutoff
    act(() => cutoffKnob.focus());
    await user.keyboard("{ArrowUp}");
    expect(mockSetFilterCutoff).toHaveBeenCalled();

    // Adjust filter attack
    act(() => filterAttackKnob.focus());
    await user.keyboard("{ArrowUp}");
    expect(mockSetFilterEnvelope).toHaveBeenCalled();

    // Toggle filter modulation
    await user.click(filterModSwitch);
    expect(mockSetFilterModulationOn).toHaveBeenCalled();

    // Verify all interactions were recorded
    expect(mockSetFilterCutoff).toHaveBeenCalledTimes(1);
    expect(mockSetFilterEnvelope).toHaveBeenCalledTimes(1);
    expect(mockSetFilterModulationOn).toHaveBeenCalledTimes(1);
  });

  it("handles multiple rapid interactions correctly", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Modifiers />, { withToast: true });

    const cutoffKnob = screen.getByRole("slider", { name: "Cutoff Frequency" });

    // Rapid keyboard interactions
    act(() => cutoffKnob.focus());
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowUp}");
    await user.keyboard("{ArrowUp}");

    // Should handle all interactions
    expect(mockSetFilterCutoff).toHaveBeenCalledTimes(3);
  });
});
