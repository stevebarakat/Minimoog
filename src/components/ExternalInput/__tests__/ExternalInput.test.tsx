import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExternalInput from "../ExternalInput";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore, renderWithProviders } from "@/test/testHelpers";
import { createExternalInputVolumeRange } from "@/store/types/synth";
import { FakeMediaStream } from "@/test/fakeMediaStream";

vi.mock("@/store/synthStore", () => ({
  useSynthStore: vi.fn(),
}));

const meterPort = vi.hoisted(() => ({
  onmessage: null as ((event: { data: unknown }) => void) | null,
}));

vi.mock("@/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils")>()),
  getPooledWorkletNode: vi.fn(() => ({
    port: meterPort,
    connect: vi.fn(),
    disconnect: vi.fn(),
  })),
}));

const setMixerExternal = vi.fn();

function mockStore() {
  const { mixer } = createMockStore();
  const state = createMockStore({
    audioContext: { isReady: true, error: null, context: null },
    mixer: {
      ...mixer,
      external: { enabled: true, volume: createExternalInputVolumeRange(5) },
    },
    setMixerExternal,
  });
  vi.mocked(useSynthStore).mockImplementation((selector?: unknown) =>
    typeof selector === "function" ? selector(state) : state
  );
}

function grantMicrophone() {
  Object.defineProperty(navigator, "mediaDevices", {
    value: {
      getUserMedia: vi.fn().mockResolvedValue(new FakeMediaStream()),
    },
    configurable: true,
  });
}

function sendMeterLevel(level: number) {
  act(() => meterPort.onmessage?.({ data: { level } }));
}

describe("ExternalInput microphone errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mockStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, "mediaDevices");
  });

  it("switches External Input off and explains a denied permission", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi
          .fn()
          .mockRejectedValue(new DOMException("Denied", "NotAllowedError")),
      },
      configurable: true,
    });
    const audioContext = new AudioContext();

    renderWithProviders(
      <ExternalInput
        audioContext={audioContext}
        mixerNode={audioContext.createGain()}
      />,
      { withToast: true }
    );
    await act(async () => {});
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(setMixerExternal).toHaveBeenCalledWith({ enabled: false });
    expect(screen.getByText("Microphone access denied")).toBeInTheDocument();
  });
  it("switches off at a non-zero volume while the meter is reporting levels", async () => {
    grantMicrophone();
    const user = userEvent.setup();
    const audioContext = new AudioContext();
    renderWithProviders(
      <ExternalInput
        audioContext={audioContext}
        mixerNode={audioContext.createGain()}
      />,
      { withToast: true }
    );
    await act(async () => {});
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    const rocker = screen.getByRole("button", { name: "External Input" });
    await user.pointer({ keys: "[MouseLeft>]", target: rocker });
    sendMeterLevel(0.42);
    await user.pointer({
      keys: "[/MouseLeft]",
      target: screen.getByRole("button", { name: "External Input" }),
    });

    expect(setMixerExternal).toHaveBeenCalledWith({ enabled: false });
  });
});
