import type { ReactNode } from "react";
import { render, renderHook, act, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ToastContext } from "@/components/Toast/hooks/useToast";
import { useCopyUrl } from "@/components/CopyUrl/hooks/useCopyUrl";
import { usePresetsDropdown } from "@/components/PresetsDropdown/hooks/usePresetsDropdown";
import { CategoryFilter } from "@/components/PresetsDropdown/components/CategoryFilter";
import SavePreset from "@/components/SavePreset/SavePreset";
import { useSynthStore } from "@/store/synthStore";
import { presets } from "@/data/presets";
import { createMockSynthState } from "@/test/testHelpers";

const showToast = vi.fn();
const closeToast = vi.fn();

function ToastSpy({ children }: { children: ReactNode }) {
  return (
    <ToastContext.Provider value={{ showToast, closeToast, removeToast: vi.fn(), setPresentationPaused: vi.fn() }}>
      {children}
    </ToastContext.Provider>
  );
}

function rejectClipboard() {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
  });
}

const errorToast = expect.objectContaining({ variant: "error" });

function mockStore(loadPreset: () => void = () => {}) {
  const state = { ...createMockSynthState(), loadPreset };
  const store = vi.mocked(useSynthStore);
  store.mockImplementation(((selector?: (s: typeof state) => unknown) =>
    selector ? selector(state) : state) as typeof useSynthStore);
  Object.assign(store, { getState: () => state });
}

describe("error paths report through showToast", () => {
  const originalClipboard = navigator.clipboard;

  beforeEach(() => {
    showToast.mockClear();
    mockStore();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
    vi.mocked(console.error).mockRestore();
  });

  it("useCopyUrl shows an error toast when the clipboard is denied", async () => {
    rejectClipboard();
    const { result } = renderHook(() => useCopyUrl(), { wrapper: ToastSpy });

    await act(() => result.current.handleCopyURL());

    expect(showToast).toHaveBeenCalledWith(errorToast);
    expect(result.current.showCopiedMessage).toBe(false);
  });

  it("useCopyUrl validates damaged nested state before reconstructing a link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    Object.assign(useSynthStore, { getState: () => ({ oscillator1: null, delay: null, mainVolume: NaN }) });
    const { result } = renderHook(() => useCopyUrl(), { wrapper: ToastSpy });
    await act(() => result.current.handleCopyURL());
    expect(writeText).toHaveBeenCalledTimes(1);
    const query = new URL(writeText.mock.calls[0][0]).searchParams;
    expect(query.get("v")).toBe("1");
    expect(query.get("delay_time")).toBe("2.5");
    expect(query.get("main_volume")).toBe("5");
    expect(showToast).not.toHaveBeenCalled();
  });

  it("SavePreset repairs damaged settings before formatting clipboard text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    Object.assign(useSynthStore, { getState: () => ({ oscillator1: null, delay: null, mixer: null, reverb: { mix: NaN }, mainVolume: 0, effectsEnabled: false }) });
    render(<SavePreset />, { wrapper: ToastSpy });
    fireEvent.click(screen.getByRole("button", { name: /save current state/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0];
    expect(text).toContain("mainVolume: 0");
    expect(text).not.toMatch(/\b(NaN|Infinity|undefined|null)\b/);
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Preset Saved", variant: "success" }));
  });

  it("usePresetsDropdown shows an error toast when a preset fails to load", () => {
    mockStore(() => {
      throw new Error("boom");
    });
    const { result } = renderHook(() => usePresetsDropdown(), {
      wrapper: ToastSpy,
    });

    act(() => result.current.handlePresetSelect(presets[0]));

    expect(showToast).toHaveBeenCalledWith(errorToast);
    expect(result.current.error).not.toBeNull();
  });

  it("CategoryFilter shows an error toast when no categories exist", () => {
    render(
      <CategoryFilter selectedCategory="All" categories={[]} onChange={() => {}} />,
      { wrapper: ToastSpy }
    );

    expect(showToast).toHaveBeenCalledWith(errorToast);
  });

  it("SavePreset shows an error toast when the clipboard is denied", async () => {
    rejectClipboard();
    render(<SavePreset />, { wrapper: ToastSpy });

    fireEvent.click(screen.getByRole("button", { name: /save current state/i }));

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(errorToast));
  });
});
