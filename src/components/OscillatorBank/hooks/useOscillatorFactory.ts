import { useEffect, useRef, useCallback, useMemo } from "react";
import { useSynthStore } from "@/store/synthStore";
import { calculateGlideTime, calculateVolume, calculateFrequency } from "@/utils";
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
  const voiceRef = useRef<{ context: AudioContext; mixer: AudioNode; voice: OscillatorInstance; played: boolean } | null>(null);
  // Configuration updates never own graph lifetime (even if callers construct
  // a fresh config/factory function each render).
  const configRef = useRef(config);
  const stateRef = useRef(state);
  useEffect(() => { configRef.current = config; stateRef.current = state; });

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
    const owned = { context: audioContext, mixer: mixerNode, voice, played: false };
    voiceRef.current = owned;
    return () => {
      voice.cleanup();
      if (voiceRef.current === owned) voiceRef.current = null;
    };
  }, [audioContext, mixerNode]);

  const gain = state.enabled && (oscillatorKey !== "oscillator3" || osc3Control)
    ? calculateVolume(state.volume, volumeBoost) : 0;
  useEffect(() => {
    voiceRef.current?.voice.update({ waveform: state.waveform, range: state.range, gain });
  }, [audioContext, mixerNode, state.waveform, state.range, gain]);

  const applyModulation = oscillatorModulation?.applyModulation;
  const modulationActive = oscillatorModulation?.isModulationActive;
  useEffect(() => {
    const node = voiceRef.current?.voice.getNode();
    if (node && modulationActive && applyModulation) {
      return applyModulation(node, oscillatorKey);
    }
  }, [audioContext, mixerNode, applyModulation, modulationActive, oscillatorKey]);

  useEffect(() => {
    const owned = voiceRef.current;
    // Preserve the existing bend writer; composition with base frequency and
    // modulation is a separate Phase 5 change.
    const node = owned?.played ? owned.voice.getNode() : null;
    if (node) node.detune.setValueAtTime(((pitchWheel - 50) / 50) * 200, audioContext!.currentTime);
  }, [audioContext, mixerNode, pitchWheel]);

  const triggerAttack = useCallback((note: string) => {
    const owned = voiceRef.current;
    if (!owned || owned.context !== audioContext || owned.mixer !== mixerNode) return;
    const frequency = calculateFrequency(note, masterTune, state.frequency || 0, pitchWheel, detuneCents);
    owned.voice.setFrequency(frequency, glideOn && owned.played
      ? calculateGlideTime(glideTime) : owned.played ? 0.003 : 0.005);
    owned.played = true;
  }, [audioContext, mixerNode, masterTune, state.frequency, pitchWheel, detuneCents, glideOn, glideTime]);

  return useMemo(() => ({
    triggerAttack,
    // The VCA owns note-off. Only graph cleanup may stop a source.
    triggerRelease: () => {},
    getNode: () => voiceRef.current?.context === audioContext && voiceRef.current.mixer === mixerNode
      ? voiceRef.current.voice.getNode() : null,
  }), [triggerAttack, audioContext, mixerNode]);
}
