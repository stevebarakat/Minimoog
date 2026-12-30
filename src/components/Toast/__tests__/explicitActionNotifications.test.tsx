import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "../ToastProvider";
import { useToast, type ToastContextValue } from "../hooks/useToast";
import { useCopyUrl } from "@/components/CopyUrl/hooks/useCopyUrl";
import { usePresetsDropdown } from "@/components/PresetsDropdown/hooks/usePresetsDropdown";
import SavePreset from "@/components/SavePreset/SavePreset";
import ExternalInput from "@/components/ExternalInput/ExternalInput";
import { useSynthStore } from "@/store/synthStore";
import { presets } from "@/data/presets";
import { createMockStore } from "@/test/testHelpers";
import type { MicrophoneErrorFeedback } from "@/components/ExternalInput/hooks/microphone";

const microphone = vi.hoisted(() => ({ report: undefined as ((feedback: MicrophoneErrorFeedback) => void) | undefined }));
vi.mock("@/components/ExternalInput/hooks", () => ({
  useExternalInput: (_context: AudioContext, _mixer: GainNode, report: typeof microphone.report) => {
    microphone.report = report;
    return { audioLevel: 0, isOverloaded: false };
  },
}));
let api: ToastContextValue;
let failLoad = true;
const writeText = vi.fn();
const originalClipboard = navigator.clipboard;
const feedback = { title: "Microphone access denied", description: "Allow microphone access, then enable External Input again." };
function Actions() {
  api = useToast();
  const copy = useCopyUrl(), preset = usePresetsDropdown();
  return <><button onClick={copy.handleCopyURL}>Copy link</button>
    <button onClick={() => preset.handlePresetSelect(presets[0])}>Load preset</button>
    <SavePreset />
    <ExternalInput audioContext={{} as AudioContext} mixerNode={{} as GainNode}/></>;
}
const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const card = (title: string) => screen.queryByRole("listitem", { name: title });
async function click(name: string) { await act(async () => { fireEvent.click(screen.getByRole("button", { name })); }); }
const scenarios = [
  { action: "Copy link", title: "Preset Error" },
  { action: "Load preset", title: "Preset Error" },
  { action: "Save current state as preset", title: "Error" },
  { action: "External Input", title: "Microphone access denied" },
];
async function fail(action: string) {
  await click(action);
  if (action === "External Input") act(() => microphone.report?.(feedback));
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
  failLoad = true; microphone.report = undefined;
  writeText.mockReset().mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  const state = createMockStore({ audioContext: { isReady: true, context: null, error: null } });
  state.loadPreset = vi.fn(() => { if (failLoad) throw Error("Preset load failed"); });
  vi.mocked(useSynthStore).mockImplementation(selector => selector ? selector(state) : state);
  Object.assign(useSynthStore, { getState: () => state });
});
afterEach(() => {
  vi.useRealTimers(); vi.restoreAllMocks();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: originalClipboard });
});
it.each(scenarios)("$action reannounces expired failures, renews visible failures and clears only its own error on success", async ({ action, title }) => {
  render(<ToastProvider><Actions/></ToastProvider>);
  act(() => api.showToast({ id: "unrelated", title: "Unrelated recovery", variant: "error" }));
  await fail(action);
  expect(card(title)).toBeVisible();
  expect(screen.getByRole("button", { name: `Open ${title} details` })).toHaveAccessibleName(`Open ${title} details`);
  tick(5000); expect(card(title)).toBeNull();
  expect(screen.getByRole("button", { name: "Notifications (2)" })).toBeInTheDocument();
  await fail(action); expect(card(title)).toBeVisible();
  tick(4000);
  await fail(action); expect(card(title)).toBeVisible();
  tick(4999); expect(card(title)).toBeVisible();
  tick(1); expect(card(title)).toBeNull();
  await fail(action); expect(card(title)).toBeVisible();
  writeText.mockResolvedValue(undefined); failLoad = false;
  await click(action);
  expect(card(title)).toBeNull();
  tick(5000); // SavePreset's ordinary success expires rather than being retained.
  expect(screen.getByRole("button", { name: "Notifications (1)" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Notifications (1)" }));
  expect(card("Unrelated recovery")).toBeVisible(); expect(card(title)).toBeNull();
});
it("copy and preset-load errors have separate ownership despite sharing a title", async () => {
  render(<ToastProvider><Actions/></ToastProvider>);
  await fail("Copy link"); await fail("Load preset");
  expect(screen.getAllByRole("listitem", { name: "Preset Error" })).toHaveLength(2);
  writeText.mockResolvedValue(undefined); await click("Copy link");
  expect(screen.getAllByRole("listitem", { name: "Preset Error" })).toHaveLength(1);
  expect(screen.getByRole("listitem", { name: "Preset Error" })).toHaveTextContent("Failed to load preset");
});
