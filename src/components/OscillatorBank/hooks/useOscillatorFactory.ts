import { useEffect, useRef, useCallback, useMemo } from "react";
import { useSynthStore } from "@/store/synthStore";
import { calculateGlideTime, calculateVolume, noteToFrequency } from "@/utils";
import { calculateTuningRatio, osc3FixedFrequency, pitchBendCents } from "@/utils/frequencyUtils";
import type { OscillatorCreateConfig, UseOscillatorResult, OscillatorInstance } from "@/types";

export type OscillatorFactoryConfig = {
  oscillatorKey: "oscillator1" | "oscillator2" | "oscillator3";
  createOscillator: (config: OscillatorCreateConfig, mixerNode?: AudioNode) => OscillatorInstance;
  detuneCents: number;
  volumeBoost: number;
  oscillatorModulation?: {
    applyModulation: (node: OscillatorNode, id: string) => () => void;
    cleanupAll: () => void;
    isModulationActive: boolean;
  };
};

export function useOscillatorFactory(
  audioContext: AudioContext | null, mixerNode: AudioNode | null,
  config: OscillatorFactoryConfig
): UseOscillatorResult {
  const { oscillatorKey, detuneCents, volumeBoost, oscillatorModulation } = config;
  const state = useSynthStore((store) => store[oscillatorKey]);
  const { glideOn, glideTime, masterTune, pitchWheel, osc3Control } = useSynthStore();
  const voiceRef = useRef<{ context: AudioContext; mixer: AudioNode; voice: OscillatorInstance; played: boolean; note: string | null } | null>(null);
  // Configuration updates never own graph lifetime (even if callers construct
  // a fresh config/factory function each render).
  const configRef = useRef(config);
  const stateRef = useRef(state);
  useEffect(() => {
    configRef.current = config;
    stateRef.current = state;
  });

  useEffect(() => {
    if (!audioContext || !mixerNode) return;
    const current = stateRef.current;
    const voice = configRef.current.createOscillator({
      audioContext, waveform: current.waveform, frequency: current.frequency,
      range: current.range, gain: 0,
    }, mixerNode);
    try {
      voice.start(440);
    } catch (error) {
      voice.cleanup();
      throw error;
    }
    const owned = { context: audioContext, mixer: mixerNode, voice, played: false, note: null as string | null };
    voiceRef.current = owned;
    return () => {
      voice.cleanup();
      if (voiceRef.current === owned) voiceRef.current = null;
    };
  }, [audioContext, mixerNode]);

  const gain = state.enabled
    ? calculateVolume(state.volume, volumeBoost) : 0;
  useEffect(() => {
    voiceRef.current?.voice.update({ waveform: state.waveform, range: state.range, gain });
  }, [audioContext, mixerNode, state.waveform, state.range, gain]);

  const applyModulation = oscillatorModulation?.applyModulation;
  useEffect(() => {
    const node = voiceRef.current?.voice.getNode();
    if (node && applyModulation) {
      return applyModulation(node, oscillatorKey);
    }
  }, [audioContext, mixerNode, applyModulation, oscillatorKey]);

  useEffect(() => {
    const voice = voiceRef.current?.voice;
    const ratio = calculateTuningRatio(masterTune, state.frequency, detuneCents);
    if (oscillatorKey === "oscillator3") {
      voice?.setPitchControls(ratio, osc3Control ? null : osc3FixedFrequency(masterTune, state.frequency));
    } else {
      voice?.setTuning(ratio);
    }
  }, [audioContext, mixerNode, oscillatorKey, osc3Control, masterTune, state.frequency, detuneCents]);

  useEffect(() => {
    voiceRef.current?.voice.setBend(pitchBendCents(pitchWheel));
  }, [audioContext, mixerNode, pitchWheel]);

  const triggerAttack = useCallback((note: string) => {
    const owned = voiceRef.current;
    if (!owned || owned.context !== audioContext || owned.mixer !== mixerNode) return;
    const frequency = noteToFrequency(note);
    owned.voice.setFrequency(frequency, glideOn && owned.played
      ? calculateGlideTime(glideTime) : owned.played ? 0.003 : 0.005);
    owned.played = true;
    owned.note = note;
  }, [audioContext, mixerNode, glideOn, glideTime]);

  return useMemo(() => ({
    triggerAttack,
    // The VCA owns note-off. Only graph cleanup may stop a source.
    triggerRelease: () => {},
    getNode: () => voiceRef.current?.context === audioContext && voiceRef.current.mixer === mixerNode
      ? voiceRef.current.voice.getNode() : null,
  }), [triggerAttack, audioContext, mixerNode]);
}
