import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/testHelpers";
import {
  resetRecordingStore,
  useRecordingStore,
} from "@/recorder/recordingStore";
import RecorderButton from "../RecorderButton";
import styles from "../RecorderButton.module.css";

const { mockRecorder } = vi.hoisted(() => ({
  mockRecorder: {
    start: vi.fn(),
    stop: vi.fn(),
    getElapsedMs: vi.fn(() => 0),
  },
}));

vi.mock("@/recorder/recorder", () => ({ getRecorder: () => mockRecorder }));

function renderButton(disabled = false) {
  return renderWithProviders(<RecorderButton disabled={disabled} />, {
    withToast: true,
  });
}

describe("RecorderButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRecordingStore();
    useRecordingStore.setState({ attached: true });
    mockRecorder.getElapsedMs.mockReturnValue(0);
    mockRecorder.start.mockResolvedValue(undefined);
    mockRecorder.stop.mockResolvedValue(null);
  });

  it("starts a 48 kHz 24-bit button take", async () => {
    const user = userEvent.setup();
    renderButton();
    await user.click(screen.getByRole("button", { name: "Record" }));

    expect(mockRecorder.start).toHaveBeenCalledWith({
      channels: 2,
      bitDepth: 24,
      source: "button",
    });
    await waitFor(() =>
      expect(screen.getByText("Recording started")).toBeInTheDocument()
    );
  });

  it("shows a red light, Stop and the elapsed time while recording", async () => {
    useRecordingStore.setState({
      status: "recording",
      source: "button",
      startedAt: Date.now() - 65_000,
    });
    mockRecorder.getElapsedMs.mockReturnValue(65_000);
    renderButton();

    const button = await screen.findByRole("button", { name: "Stop" });
    expect(button).toHaveAttribute("aria-pressed", "true");
    const light = button.querySelector('[aria-hidden="true"]');
    expect(light).not.toBeNull();
    expect(light).toHaveClass(styles.lightOn);
    await waitFor(() => expect(screen.getByText("01:05")).toBeInTheDocument());
  });

  it("stops with one download and reports the saved name", async () => {
    useRecordingStore.setState({ status: "recording", source: "button" });
    mockRecorder.stop.mockResolvedValue({
      fileName: "minimoog_2026-01-02_03-04-05.wav",
    });
    const user = userEvent.setup();
    renderButton();

    await user.click(screen.getByRole("button", { name: "Stop" }));
    expect(mockRecorder.stop).toHaveBeenCalledWith({ download: true });
    await waitFor(() =>
      expect(screen.getByText("Recording saved")).toBeInTheDocument()
    );
    expect(
      screen.getByText("minimoog_2026-01-02_03-04-05.wav")
    ).toBeInTheDocument();
  });

  it("announces the error instead of saved when a stop fails", async () => {
    useRecordingStore.setState({ status: "saving", source: "button" });
    renderButton();
    act(() => {
      useRecordingStore.setState({
        status: "idle",
        error: "The recording was silent, so there is nothing to save.",
      });
    });

    await waitFor(() =>
      expect(
        screen.getAllByText(
          "The recording was silent, so there is nothing to save."
        ).length
      ).toBeGreaterThan(0)
    );
    expect(screen.queryByText("Recording saved")).not.toBeInTheDocument();
  });

  it("announces a cap download as saved without a click", async () => {
    useRecordingStore.setState({ status: "saving", source: "button" });
    renderButton();
    act(() => {
      useRecordingStore.setState({ status: "idle" });
    });
    await waitFor(() =>
      expect(screen.getByText("Recording saved")).toBeInTheDocument()
    );
  });

  it("does not treat a second stop during saving as an error", async () => {
    useRecordingStore.setState({ status: "recording", source: "button" });
    mockRecorder.stop.mockRejectedValueOnce(
      new Error("The recording is already being saved.")
    );
    const user = userEvent.setup();
    renderButton();
    await user.click(screen.getByRole("button", { name: "Stop" }));

    await waitFor(() =>
      expect(screen.getByText("Saving the recording")).toBeInTheDocument()
    );
    expect(screen.queryByText("Recording failed")).not.toBeInTheDocument();
  });

  it("starts with the keyboard", async () => {
    const user = userEvent.setup();
    renderButton();
    screen.getByRole("button", { name: "Record" }).focus();
    await user.keyboard("{Enter}");
    expect(mockRecorder.start).toHaveBeenCalledWith({
      channels: 2,
      bitDepth: 24,
      source: "button",
    });
  });

  it("is disabled before the synth is ready and while the recorder is detached", () => {
    renderButton(true);
    expect(screen.getByRole("button", { name: "Record" })).toBeDisabled();

    act(() => {
      resetRecordingStore();
      useRecordingStore.setState({ attached: false });
    });
    renderButton(false);
    expect(screen.getAllByRole("button", { name: "Record" })[1]).toBeDisabled();
  });

  it("shows an AI-owned take but refuses the button", async () => {
    useRecordingStore.setState({
      status: "recording",
      source: "ai",
      startedAt: Date.now(),
    });
    renderButton();
    const button = await screen.findByRole("button", { name: "Stop" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", "Recording started by the AI");
  });

  it("waits for the AI when the take is held", () => {
    useRecordingStore.setState({ status: "finished", source: "ai" });
    renderButton();
    expect(
      screen.getByRole("button", { name: "Waiting for AI" })
    ).toBeDisabled();
  });

  it("announces a recorder error with a toast", async () => {
    useRecordingStore.setState({
      status: "error",
      error: "The recording was silent, so there is nothing to save.",
    });
    renderButton();

    await waitFor(() =>
      expect(screen.getByText("Recording failed")).toBeInTheDocument()
    );
    expect(
      screen.getAllByText(
        "The recording was silent, so there is nothing to save."
      ).length
    ).toBeGreaterThan(0);
  });

  it("shows a clear error and stays on Record when start fails", async () => {
    mockRecorder.start.mockRejectedValue(
      new Error("Synth is off. Click the page once to start audio.")
    );
    const user = userEvent.setup();
    renderButton();
    await user.click(screen.getByRole("button", { name: "Record" }));

    await waitFor(() =>
      expect(screen.getByText("Recording failed")).toBeInTheDocument()
    );
    expect(
      screen.getAllByText("Synth is off. Click the page once to start audio.")
        .length
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Record" })).toBeInTheDocument();
  });
});
