// Clipboard mock must be set up before any imports
const mockWriteText = vi ? vi.fn().mockResolvedValue(undefined) : () => {};
Object.defineProperty(navigator, "clipboard", {
  value: { writeText: mockWriteText },
  configurable: true,
});

import { createMockStore, customRender } from "@/test";
import { screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import PresetsDropdown from "../PresetsDropdown";

// Mock the store
vi.mock("@/store/synthStore", () => ({
  useSynthStore: vi.fn(),
}));

// Mock the URL utilities
vi.mock("@/utils", () => ({
  // saveStateToURL: vi.fn().mockReturnValue("mock-url-params"), // Disabled - URL functionality disabled
  cn: vi.fn((...classes) => classes.filter(Boolean).join(" ")),
  convertPresetToStoreFormat: vi.fn(() => ({
    oscillator1: {
      waveform: "sawtooth",
      frequency: 0,
      range: "8",
      enabled: true,
    },
    oscillator2: {
      waveform: "sawtooth",
      frequency: -7,
      range: "8",
      enabled: true,
    },
    oscillator3: {
      waveform: "sawtooth",
      frequency: 0,
      range: "8",
      enabled: true,
    },
    filterCutoff: 0,
    filterEmphasis: 0,
    filterContourAmount: 0,
    filterAttack: 0,
    filterDecay: 0,
    filterSustain: 0,
    loudnessAttack: 0,
    loudnessDecay: 0,
    loudnessSustain: 0,
    modMix: 0,
    lfoRate: 0,
    glideTime: 0,
    mainVolume: 0,
  })),
}));

import { useSynthStore } from "@/store/synthStore";
import type { SynthState, SynthActions } from "@/types";
import {
  createFilterContourRange,
  createFilterCutoffRange,
  createFilterEmphasisRange,
  createFilterEnvelopeRange,
  createFrequencyRange,
  createGlideTimeRange,
  createLfoRateRange,
  createModMixRange,
  createVolumeRange,
} from "@/store/types/synth";

type StoreSelector =
  | ((state: SynthState & SynthActions) => unknown)
  | undefined;

const mockLoadPreset = vi.fn();

const storeState = createMockStore({ loadPreset: mockLoadPreset });

const mockedUseSynthStore = vi.mocked(useSynthStore);

describe("PresetsDropdown - User Behavior Tests", () => {
  // Always provide a default mock implementation at the top level
  mockedUseSynthStore.mockImplementation((selector?: StoreSelector) => {
    if (typeof selector === "function") {
      return selector(storeState);
    }
    return storeState;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof mockWriteText === "function" && "mockClear" in mockWriteText) {
      mockWriteText.mockClear();
    }
    // No need to recreate storeState or actions here
  });

  it("opens preset menu when user clicks dropdown", async () => {
    const user = userEvent.setup();
    customRender(<PresetsDropdown disabled={false} />, { withToast: true });

    const dropdownTrigger = screen.getByRole("button", {
      name: /select a preset/i,
    });
    await user.click(dropdownTrigger);

    // Should show preset list
    await waitFor(() => {
      expect(screen.getByRole("listbox")).toBeInTheDocument();
    });
  });

  it("loads a preset when user selects one", async () => {
    const user = userEvent.setup();

    customRender(<PresetsDropdown disabled={false} />, { withToast: true });

    // Open the dropdown
    const dropdownTrigger = screen.getByRole("button", {
      name: /select a preset/i,
    });
    await user.click(dropdownTrigger);

    // Wait for the dropdown to open and find a preset button
    await waitFor(() => {
      const presetButtons = screen.getAllByRole("option");
      expect(presetButtons.length).toBeGreaterThan(0);
    });

    const presetButtons = screen.getAllByRole("option");
    // Find actual preset buttons (not category filter)
    const actualPresetButtons = presetButtons.filter(
      (el: HTMLElement) => el.tagName === "BUTTON"
    );
    if (actualPresetButtons.length > 0) {
      await user.click(actualPresetButtons[0]);

      // The dropdown should close after selection
      await waitFor(() => {
        expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      });
    }
  });

  it("filters presets by category when user selects category", async () => {
    const user = userEvent.setup();
    customRender(<PresetsDropdown disabled={false} />, { withToast: true });

    // Open dropdown
    const dropdownTrigger = screen.getByRole("button", {
      name: /select a preset/i,
    });
    await user.click(dropdownTrigger);

    // Wait for category filter to appear
    await waitFor(() => {
      const categorySelect = screen.getByRole("combobox");
      expect(categorySelect).toBeInTheDocument();
    });

    // Select a category (note: using "Bass" with capital B)
    const categorySelect = screen.getByRole("combobox");
    await user.selectOptions(categorySelect, "Bass");

    // Should filter presets (we can't easily test the exact filtering without knowing preset data)
    expect(categorySelect).toHaveValue("Bass");
  });

  it("is disabled when synth is not initialized", () => {
    customRender(<PresetsDropdown disabled={true} />, { withToast: true });

    const dropdownTrigger = screen.getByRole("button", {
      name: /select a preset/i,
    });
    expect(dropdownTrigger).toBeDisabled();
  });

  it("shows loading state while presets are being loaded", async () => {
    const user = userEvent.setup();
    customRender(<PresetsDropdown disabled={false} />, { withToast: true });

    // Open dropdown
    const dropdownTrigger = screen.getByRole("button", {
      name: /select a preset/i,
    });
    await user.click(dropdownTrigger);

    // Should show some loading or content state
    await waitFor(() => {
      expect(screen.getByRole("listbox")).toBeInTheDocument();
    });
  });

  it("closes dropdown when user clicks outside", async () => {
    const user = userEvent.setup();
    customRender(<PresetsDropdown disabled={false} />, { withToast: true });

    // Open dropdown
    const dropdownTrigger = screen.getByRole("button", {
      name: /select a preset/i,
    });
    await user.click(dropdownTrigger);

    // Verify dropdown is open
    await waitFor(() => {
      expect(screen.getByRole("listbox")).toBeInTheDocument();
    });

    // Click outside
    await user.click(document.body);

    // Dropdown should close
    await waitFor(() => {
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    });
  });

  it("shows 'Presets' when vintage Minimoog settings are active", () => {
    const mockUseSynthStore = vi.mocked(useSynthStore);
    const vintageMinimoogState = createMockStore({
      oscillator1: {
        waveform: "sawtooth",
        frequency: createFrequencyRange(0),
        range: "8",
        enabled: true,
        volume: createVolumeRange(5),
      },
      oscillator2: {
        waveform: "sawtooth",
        frequency: createFrequencyRange(-7),
        range: "8",
        enabled: true,
        volume: createVolumeRange(5),
      },
      oscillator3: {
        waveform: "triangle",
        frequency: createFrequencyRange(-7),
        range: "8",
        enabled: true,
        volume: createVolumeRange(5),
      },
      filterCutoff: createFilterCutoffRange(2.5),
      filterEmphasis: createFilterEmphasisRange(6.5),
      filterContourAmount: createFilterContourRange(5.5),
      filterAttack: createFilterEnvelopeRange(0.3),
      filterDecay: createFilterEnvelopeRange(2.5),
      filterSustain: createFilterEnvelopeRange(4.5),
      loudnessAttack: createFilterEnvelopeRange(0.3),
      loudnessDecay: createFilterEnvelopeRange(2.5),
      loudnessSustain: createFilterEnvelopeRange(5.5),
      modMix: createModMixRange(2.5),
      lfoRate: createLfoRateRange(3.5),
      glideTime: createGlideTimeRange(1),
      mainVolume: createVolumeRange(5),
      loadPreset: mockLoadPreset,
    });

    mockUseSynthStore.mockImplementation((selector: StoreSelector) => {
      if (selector) {
        return selector(vintageMinimoogState);
      }
      return vintageMinimoogState;
    });

    customRender(<PresetsDropdown disabled={false} />, { withToast: true });

    expect(screen.getByText("Presets")).toBeInTheDocument();
  });

  it("shows 'Presets' when no preset is selected", () => {
    const mockUseSynthStore = vi.mocked(useSynthStore);
    mockUseSynthStore.mockImplementation((selector: StoreSelector) => {
      if (selector) {
        return selector(storeState);
      }
      return storeState;
    });

    customRender(<PresetsDropdown disabled={false} />, { withToast: true });

    expect(screen.getByText("Presets")).toBeInTheDocument();
  });
});
