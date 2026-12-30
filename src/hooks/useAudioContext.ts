import { useRef, useState, useEffect, useCallback } from "react";
import { useSynthStore } from "@/store/synthStore";
import { AUDIO_ASSET_PATHS, audioAssetUrl } from "@/utils/audioAssets";
import {
  logger,
  initializeNodePool,
  prewarmPool,
  prewarmWorkletProcessors,
  disposeNodePool,
} from "@/utils";
import {
  initializeAudioParamOptimizer,
  shouldUseNodeSwapping,
  disposeAudioParamOptimizer,
} from "@/utils/audioParamOptimization";
import {
  initializeAudioBufferOptimizer,
  disposeAudioBufferOptimizer,
} from "@/utils/audioBufferOptimization";
import {
  initializeAudioWorkletOptimizer,
  disposeAudioWorkletOptimizer,
} from "@/utils/audioWorkletOptimization";
import { initializeAudioWorkletPerformanceHandler } from "@/utils/audioWorkletPerformance";
import { filterSingleton } from "@/utils/filterSingleton";
import { useToast } from "@/components/Toast/hooks/useToast";
import { notifyInstrumentPowerOff } from "@/utils/audioPowerLifecycle";
import { useInstrumentPower } from "./useInstrumentPower";

export function useAudioContext() {
  const audioContextRef = useRef<AudioContext | null>(null);
  const [audioContext, setAudioContextState] = useState<AudioContext | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const setAudioContext = useSynthStore((state) => state.setAudioContext);
  const { showToast, removeToast } = useToast();

  const initialize = async () => {
    if (window.matchMedia("(max-width: 760px)").matches) return;
    try {
      // Only create if we don't have a context or it's closed
      if (
        !audioContextRef.current ||
        audioContextRef.current.state === "closed"
      ) {
        audioContextRef.current = new AudioContext();

        // Initialize the node pool for performance optimization
        initializeNodePool({
          maxPoolSize: 32, // Reduced from 64 to prevent memory bloat
          enablePooling: true,
          cleanupInterval: 15000, // More frequent cleanup
        });

        // Initialize AudioParam optimization for better performance
        const shouldOptimize = shouldUseNodeSwapping();
        initializeAudioParamOptimizer({
          enableNodeSwapping: shouldOptimize,
          maxEventsPerNode: shouldOptimize ? 50 : 100, // Less aggressive for Gecko browsers
          logLevel: shouldOptimize ? "warn" : "none",
        });

        // Initialize AudioBuffer optimization for better performance
        initializeAudioBufferOptimizer({
          enablePreResampling: true,
          enableBufferCaching: true,
          maxCacheSize: 25, // Reduced from 100MB to 25MB to prevent memory bloat
          resamplingQuality: "balanced",
          logLevel: "info",
        });

        // Initialize AudioWorklet optimization for better performance
        initializeAudioWorkletOptimizer({
          enableParameterBatching: true,
          enableMemoryPooling: true,
          enablePerformanceMonitoring: true,
          maxBatchSize: 32, // Reduced from 64
          memoryPoolSize: 10, // Reduced from 50MB to 10MB
          monitoringInterval: 2000, // Reduced frequency from 1 second
          logLevel: "info",
        });

        // Initialize AudioWorklet performance handler
        initializeAudioWorkletPerformanceHandler();

        // Prewarm the pool with commonly used nodes
        prewarmPool(audioContextRef.current);

        // Prewarm worklet processors asynchronously (don't block initialization)
        prewarmWorkletProcessors(audioContextRef.current).catch(() => {
          // Worklet prewarming is optional, ignore errors
        });
      }

      if (audioContextRef.current.state === "suspended") {
        await audioContextRef.current.resume();
      }

      // Only add worklet module if AudioWorklet is supported
      if (audioContextRef.current.audioWorklet) {
        await audioContextRef.current.audioWorklet.addModule(
          audioAssetUrl(AUDIO_ASSET_PATHS.modulationMonitor)
        );
      }

      if (window.matchMedia("(max-width: 760px)").matches) {
        notifyInstrumentPowerOff(audioContextRef.current);
        await audioContextRef.current.suspend();
      }
      setAudioContextState(audioContextRef.current);
      setAudioContext({
        isReady: audioContextRef.current.state === "running",
        error: null,
        context: audioContextRef.current,
      });
      setError(null);
      removeToast("audio-context");
    } catch (error) {
      logger.error("Error initializing AudioContext:", error);
      const msg =
        "Failed to initialize audio engine. Please check your browser settings and try again.";
      setError(msg);
      // A fresh explicit initialization attempt may fail with the same message.
      removeToast("audio-context");
      showToast({ id: "audio-context", title: "Audio Error", description: msg, variant: "error" });
      setAudioContext({
        isReady: false,
        error: msg,
        context: null,
      });
    }
  };

  const dispose = useCallback(async () => {
    if (audioContextRef.current) {
      filterSingleton.dispose(audioContextRef.current);
      try {
        if (audioContextRef.current.state === "running") {
          await audioContextRef.current.suspend();
        }
        // Close the audio context to free all resources
        await audioContextRef.current.close();
        logger.info("Audio context closed successfully");
      } catch (error) {
        logger.warn("Error closing audio context:", error);
      }

      // Dispose all optimizers to prevent memory leaks
      try {
        logger.info("Disposing all audio optimizers...");
        disposeNodePool();
        disposeAudioParamOptimizer();
        disposeAudioBufferOptimizer();
        disposeAudioWorkletOptimizer();
        logger.info("All audio optimizers disposed successfully");
      } catch (error) {
        logger.warn("Error disposing optimizers:", error);
      }

      // Clear the reference and state
      audioContextRef.current = null;
      setAudioContextState(null);

      setAudioContext({
        isReady: false,
        error: null,
        context: null,
      });
    }
  }, [setAudioContext]);

  const { suspend, resume } = useInstrumentPower(audioContext);

  // Cleanup on component unmount
  useEffect(() => {
    return () => {
      // Dispose audio context and all optimizers when component unmounts
      if (audioContextRef.current) {
        logger.warn("Cleaning up audio context on unmount...");
        dispose();
      }
    };
  }, [dispose]);

  return {
    audioContext,
    error,
    initialize,
    dispose,
    resume,
    suspend,
  };
}
