import { MidiStatus } from "@/components/Toolbar/components/MidiStatus";
import { StatusNotifications } from "./components/StatusNotifications";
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

  const notifications = <StatusNotifications link={sharedLink} engineError={engineError}/>;

  // Keep link recovery available even where the instrument is hidden (width <= 760px)
  // Tablets (761px-979px) and desktop (980px+) are supported
  if (isMobile) return notifications;

  return (
    <>
      {notifications}
      {midi && <MidiStatus {...midi}/>}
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
