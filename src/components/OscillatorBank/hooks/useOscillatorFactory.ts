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
  const voiceRef = useRef<{ context: AudioContext; mixer: AudioNode; voice: OscillatorInstance; played: boolean; note: string | null } | null>(null);
  // Configuration updates never own graph lifetime (even if callers construct
  // a fresh config/factory function each render).
  const configRef = useRef(config);
  const stateRef = useRef(state);
  const tuningRef = useRef({ masterTune });
  useEffect(() => {
    configRef.current = config;
    stateRef.current = state;
    tuningRef.current = { masterTune };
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
    if (!owned?.note || !audioContext) return;
    // calculateFrequency already includes bend. Retune that same parameter on
    // wheel movement instead of applying bend a second time through detune.
    // Detune remains owned by the existing modulation manager.
    owned.voice.setFrequency(calculateFrequency(
      owned.note, tuningRef.current.masterTune, stateRef.current.frequency || 0,
      pitchWheel, configRef.current.detuneCents
    ), 0.003);
  }, [audioContext, mixerNode, pitchWheel]);

  const triggerAttack = useCallback((note: string) => {
    const owned = voiceRef.current;
    if (!owned || owned.context !== audioContext || owned.mixer !== mixerNode) return;
    const frequency = calculateFrequency(note, masterTune, state.frequency || 0, pitchWheel, detuneCents);
    owned.voice.setFrequency(frequency, glideOn && owned.played
      ? calculateGlideTime(glideTime) : owned.played ? 0.003 : 0.005);
    owned.played = true;
    owned.note = note;
  }, [audioContext, mixerNode, masterTune, state.frequency, pitchWheel, detuneCents, glideOn, glideTime]);

  return useMemo(() => ({
    triggerAttack,
    // The VCA owns note-off. Only graph cleanup may stop a source.
    triggerRelease: () => {},
    getNode: () => voiceRef.current?.context === audioContext && voiceRef.current.mixer === mixerNode
      ? voiceRef.current.voice.getNode() : null,
  }), [triggerAttack, audioContext, mixerNode]);
}
