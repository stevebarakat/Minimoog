import { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { getRecorder } from "@/recorder/recorder";
import { useRecordingStore } from "@/recorder/recordingStore";
import { useToast } from "@/components/Toast/hooks/useToast";
import styles from "./RecorderButton.module.css";

type RecorderButtonProps = {
  disabled?: boolean;
};

function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function RecorderButton({ disabled = false }: RecorderButtonProps) {
  const status = useRecordingStore((state) => state.status);
  const source = useRecordingStore((state) => state.source);
  const attached = useRecordingStore((state) => state.attached);
  const error = useRecordingStore((state) => state.error);
  const { showToast } = useToast();

  const [elapsed, setElapsed] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const previousStatus = useRef(status);
  const recorder = getRecorder();

  useEffect(() => {
    if (status !== "recording") {
      setElapsed(recorder.getElapsedMs());
      return;
    }
    setElapsed(recorder.getElapsedMs());
    const timer = setInterval(
      () => setElapsed(recorder.getElapsedMs()),
      1000
    );
    return () => clearInterval(timer);
  }, [status, recorder]);

  useEffect(() => {
    const previous = previousStatus.current;
    previousStatus.current = status;
    if (previous === "saving" && status === "idle") {
      // A five-minute cap stops and downloads without a click. A failed stop
      // also ends in idle, so report its error instead of a false save.
      setAnnouncement(error ?? "Recording saved");
      return;
    }
    if (status === "recording") setAnnouncement("Recording started");
    else if (status === "saving") setAnnouncement("Saving the recording");
    else if (status === "finished")
      setAnnouncement("Waiting for the AI to save the recording");
    else if (status === "error" && error) {
      setAnnouncement(error);
      showToast({
        title: "Recording failed",
        description: error,
        variant: "error",
      });
    }
  }, [status, error, showToast]);

  const aiOwned =
    source === "ai" && (status === "starting" || status === "recording");
  const isBusy = status === "starting" || status === "saving";
  const isHeld = status === "finished";
  const isRecording = status === "recording";
  const isDisabled = disabled || !attached || isBusy || isHeld || aiOwned;

  const label =
    status === "starting"
      ? "Starting..."
      : status === "saving"
        ? "Saving..."
        : isHeld
          ? "Waiting for AI"
          : isRecording
            ? "Stop"
            : "Record";

  const title = aiOwned
    ? "Recording started by the AI"
    : isHeld
      ? "Waiting for the AI to save the recording"
      : "Record the synth's output as a WAV file";

  const announceError = useCallback(
    (message: string) => {
      setAnnouncement(message);
      showToast({
        title: "Recording failed",
        description: message,
        variant: "error",
      });
    },
    [showToast]
  );

  const handleClick = useCallback(async () => {
    if (isRecording) {
      try {
        const result = await recorder.stop({ download: true });
        if (result) {
          setAnnouncement(`Saved ${result.fileName}`);
          showToast({
            title: "Recording saved",
            description: result.fileName,
            variant: "success",
          });
        }
      } catch (stopError) {
        const message =
          stopError instanceof Error ? stopError.message : String(stopError);
        if (message.includes("already being saved")) {
          setAnnouncement("Saving the recording");
          return;
        }
        announceError(message);
      }
      return;
    }

    try {
      await recorder.start({ channels: 2, bitDepth: 24, source: "button" });
      setAnnouncement("Recording started");
    } catch (startError) {
      announceError(
        startError instanceof Error ? startError.message : String(startError)
      );
    }
  }, [announceError, isRecording, recorder, showToast]);

  return (
    <>
      <button
        type="button"
        className={styles.recordButton}
        onClick={handleClick}
        disabled={isDisabled}
        aria-label={label}
        aria-pressed={isRecording}
        title={title}
      >
        <span
          className={clsx(styles.light, isRecording && styles.lightOn)}
          aria-hidden="true"
        />
        <span className={styles.label}>{label}</span>
        {isRecording && (
          <span className={styles.elapsed}>{formatElapsed(elapsed)}</span>
        )}
      </button>
      <span className={styles.srOnly} role="status" aria-live="polite">
        {announcement}
      </span>
    </>
  );
}

export default RecorderButton;
