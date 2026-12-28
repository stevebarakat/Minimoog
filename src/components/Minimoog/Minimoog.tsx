import { memo, useEffect, useLayoutEffect } from "react";
import { useKeyboardState } from "@/store/selectors";
import Container from "../Container";
import Side from "../Side";
import { BackPanel, MidPanel, FrontPanel } from "../Panels";
import SidePanel from "../SidePanel";
import Keyboard from "@/components/Keyboard";
import { useAudio, useKeyboardControl } from "./hooks";
import { useUIState } from "./hooks/useUIState";
import { useAudioContextManagement } from "./hooks/useAudioContextManagement";
import { useScrollControls } from "./hooks/useScrollControls";
import { usePerformanceMonitoring } from "./hooks/usePerformanceMonitoring";
import { useURLSync } from "./hooks/useURLSync";
import { ControlsContainer } from "./components";
import styles from "./Minimoog.module.css";
import { useIsMobile } from "@/hooks/useMediaQuery";
import { useFirstClickDetection } from "@/hooks/useFirstClickDetection";

const Minimoog = memo(function Minimoog() {
  const isMobile = useIsMobile();
  const { activeKeys } = useKeyboardState();

  // UI state management
  const { view } = useUIState();

  // Audio context management
  const { audioContext, isInitialized, onInitialize, onDispose } =
    useAudioContextManagement();

  // First click detection for auto power activation
  useFirstClickDetection({
    onFirstClick: () => {
      console.log("First click detected, isInitialized:", isInitialized);
      if (!isInitialized && !window.matchMedia("(max-width: 760px)").matches) {
        console.log("Calling onInitialize()");
        onInitialize();
      }
    },
    enabled: !isInitialized && !isMobile,
  });

  // Activate power when onboarding is closed
  useEffect(() => {
    const handleOnboardingCompleted = () => {
      console.log("Onboarding completed, isInitialized:", isInitialized);
      if (!isInitialized && !window.matchMedia("(max-width: 760px)").matches) {
        console.log("Calling onInitialize() from onboarding completion");
        onInitialize();
      }
    };

    window.addEventListener("onboarding-completed", handleOnboardingCompleted);

    return () => {
      window.removeEventListener(
        "onboarding-completed",
        handleOnboardingCompleted
      );
    };
  }, [isInitialized, onInitialize]);

  // URL synchronization
  const sharedLink = useURLSync();

  // Audio processing
  const { mixerNode, synthObj, engineError, midi } = useAudio(audioContext);
  useLayoutEffect(() => {
    if (!isMobile) return;
    synthObj?.releaseAllNotes?.();
    if (audioContext) void onDispose();
  }, [isMobile, synthObj, audioContext, onDispose]);

  // Keyboard control for filter tracking
  useKeyboardControl(activeKeys);

  // Performance monitoring
  usePerformanceMonitoring(audioContext);

  // Scroll controls
  const { scrollRef, handleKeyDown } = useScrollControls();

  const safeActiveKeys =
    typeof activeKeys === "string" ? activeKeys : activeKeys?.note || null;

  const sharedLinkNotice = (
    sharedLink.status !== "none" && (
      <aside aria-label="Shared settings link" className={styles.sharedLink}>
        <div role="status" aria-live="polite" aria-atomic="true" className={styles.sharedLinkMessage}>
          <p>
            {sharedLink.status === "unsupported"
              ? "This link version is not supported. No settings from this link were applied."
              : sharedLink.usingSavedEdits
                ? "Loaded saved settings that differ from the original patch in this link. Later edits are saved when browser storage is available; Save Settings shares the current patch."
                : "This link represents the original patch. Later edits are saved separately in this browser when storage is available."}
          </p>
          {sharedLink.historyWarning && <p>Reload protection is unavailable. Reloading may restore the original patch. Copy your edits with Save Settings before leaving.</p>}
          {sharedLink.persistenceWarning && <p>Your current patch could not be verified in browser storage. Edits may be lost after leaving. Copy your edits with Save Settings.</p>}
        </div>
        <button type="button" onClick={event => {
          event.stopPropagation();
          sharedLink.openWithoutLink();
        }}>
          Open without this link
        </button>
      </aside>
    )
  );

  // Keep link recovery available even where the instrument is hidden (width <= 760px)
  // Tablets (761px-979px) and desktop (980px+) are supported
  if (isMobile) return sharedLinkNotice;

  return (
    <>
      {engineError && <p role="alert" className={styles.engineError}>{engineError}</p>}
      {sharedLinkNotice}
      {midi && <aside aria-label="MIDI status" className={styles.midiStatus}>
        <span role="status">{midi.error ?? (midi.isRetrying ? "Connecting to MIDI…" : midi.permissionState === "unsupported" ? "MIDI is not supported in this browser." : midi.permissionState === "granted" ? `MIDI: ${midi.connectedInputs} input(s) connected` : "Requesting MIDI access…")}</span>
        {midi.error && <button type="button" disabled={midi.isRetrying} onClick={midi.resetMidiState}>Retry MIDI access</button>}
      </aside>}
      <Container className={styles.container}>
        <Side />
        <div className={styles.synth}>
          <BackPanel />
          <ControlsContainer
            audioContext={audioContext}
            mixerNode={mixerNode}
            isInitialized={isInitialized}
            onInitialize={onInitialize}
            onDispose={onDispose}
            scrollRef={scrollRef}
            onKeyDown={handleKeyDown}
          />
          <MidPanel />
          <div className={styles.keyboardPanel}>
            <SidePanel />
            <Keyboard
              activeKeys={safeActiveKeys}
              octaveRange={{ min: 3, max: 5 }}
              extraKeys={8}
              synth={synthObj}
              view={view}
            />
          </div>
          <FrontPanel />
        </div>
        <Side position="right" />
      </Container>
    </>
  );
});

export default Minimoog;
