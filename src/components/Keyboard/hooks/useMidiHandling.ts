import { useEffect, useLayoutEffect, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import { useMidiDeviceSetup } from "./useMidiDeviceSetup";
import { useMidiInputRelease, useMidiMessageHandler } from "./useMidiMessageHandler";
import { useMidiAnimationFrame } from "./useMidiAnimationFrame";
import type { SimpleSynthObject } from "@/types";

type MIDIValue = number;

export function useMidiHandling(
  synthObj: SimpleSynthObject | null,
  isMobile: boolean
) {
  const { setActiveKeys, setPitchWheel, setModWheel, activeKeys } =
    useSynthStore();

  const pressedKeysRef = useRef(new Map<string, string>());
  const currentPitch = useRef<MIDIValue>(50);
  const currentMod = useRef<MIDIValue>(0);
  const pendingMod = useRef<MIDIValue | null>(null);
  const pendingPitch = useRef<MIDIValue | null>(null);
  const setActiveKeysRef = useRef(setActiveKeys);
  const setPitchWheelRef = useRef(setPitchWheel);
  const setModWheelRef = useRef(setModWheel);
  const synthObjRef = useRef(synthObj);
  const activeKeysRef = useRef(activeKeys);

  // Update refs when store values change
  useLayoutEffect(() => {
    setActiveKeysRef.current = setActiveKeys;
    setPitchWheelRef.current = setPitchWheel;
    setModWheelRef.current = setModWheel;
    synthObjRef.current = synthObj;
    activeKeysRef.current = activeKeys;
  }, [
    setActiveKeys,
    setPitchWheel,
    setModWheel,
    synthObj,
    activeKeys,
  ]);

  useEffect(() => () => {
    pressedKeysRef.current.clear();
    synthObjRef.current = null;
    pendingMod.current = pendingPitch.current = null;
  }, []);

  // Use extracted MIDI message handler
  const handleMidiMessage = useMidiMessageHandler({
    synthObjRef,
    pressedKeysRef,
    setActiveKeysRef,
    activeKeysRef,
    pendingMod,
    pendingPitch,
  });

  const releaseMidiInput = useMidiInputRelease({
    synthObjRef,
    pressedKeysRef,
    setActiveKeysRef,
    activeKeysRef,
  });

  // Use extracted MIDI device setup (skip on mobile)
  const {
    error,
    permissionState,
    isRetrying,
    retryMidiAccess,
    resetMidiState,
    retryCount, connectedInputs,
  } = useMidiDeviceSetup(handleMidiMessage, releaseMidiInput, isMobile);

  // Use extracted animation frame loop
  useMidiAnimationFrame({
    pendingMod,
    pendingPitch,
    setModWheelRef,
    setPitchWheelRef,
    currentMod,
    currentPitch,
  });

  return {
    error,
    permissionState,
    isRetrying,
    retryMidiAccess,
    resetMidiState,
    retryCount, connectedInputs,
  };
}
