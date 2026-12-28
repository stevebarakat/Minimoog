import { useCallback } from "react";
import { useAudioContext } from "@/hooks/useAudioContext";
import { useIsAudioRunning } from "@/hooks/useInstrumentPower";

export function useAudioContextManagement() {
  const { audioContext, initialize, dispose, suspend, resume } =
    useAudioContext();
  const isInitialized = useIsAudioRunning(audioContext);

  console.log(
    "useAudioContextManagement - audioContext:",
    audioContext,
    "state:",
    audioContext?.state,
    "isInitialized:",
    isInitialized
  );

  // Power button should suspend/resume, not dispose/initialize
  const handlePowerOn = useCallback(async () => {
    console.log(
      "handlePowerOn called, audioContext:",
      audioContext,
      "state:",
      audioContext?.state
    );

    if (window.matchMedia("(max-width: 760px)").matches) return;
    if (audioContext) await resume();
    else await initialize();
  }, [audioContext, resume, initialize]);

  return {
    audioContext,
    isInitialized,
    initialize,
    dispose,
    onInitialize: handlePowerOn,
    onDispose: suspend,
  };
}
