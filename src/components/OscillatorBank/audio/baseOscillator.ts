import { LinearAutomation } from "@/utils/linearAutomation";
import { VoiceFrequency } from "./voiceFrequency";
import { MAX_BEND_CENTS, PITCH_TRANSITION } from "@/utils/frequencyUtils";

export type BaseOscillatorParams = {
  audioContext: AudioContext;
  waveform: string;
  range: "32" | "16" | "8" | "4" | "2" | "lo";
  gain?: number;
};

export type BaseOscillatorInstance = {
  start: (frequency: number) => void;
  stop: () => void;
  update: (
    params: Partial<Pick<BaseOscillatorParams, "waveform" | "range" | "gain">>
  ) => void;
  getNode: () => OscillatorNode | null;
  getGainNode: () => GainNode;
  setFrequency: (frequency: number, transitionTime?: number) => void;
  setTuning: (ratio: number) => void;
  setPitchControls: (ratio: number, fixedHz: number | null) => void;
  setBend: (cents: number) => void;
  getRangeMultiplier: () => number;
  cleanup: () => void;
};

export const rangeToMultiplier: Record<BaseOscillatorParams["range"], number> =
  {
    "32": 0.25,
    "16": 0.5,
    "8": 1,
    "4": 2,
    "2": 4,
    lo: 1 / 128, // Application approximation, not verified hardware calibration.
  };

/**
 * Creates a pulse wave with specified duty cycle for custom oscillator waveforms
 * Enhanced with Minimoog-style warmth and analog characteristics
 * @param {AudioContext} audioContext - The Web Audio API context
 * @param {number} dutyCycle - Duty cycle of the pulse wave (0-1)
 * @returns {PeriodicWave} The generated pulse wave
 */
export function createPulseWave(
  audioContext: AudioContext,
  dutyCycle: number
): PeriodicWave {
  const real = new Float32Array(4096);
  const imag = new Float32Array(4096);

  for (let i = 1; i < 4096; i++) {
    const theta = Math.PI * i * dutyCycle;
    let harmonic = (2 / (i * Math.PI)) * Math.sin(theta);

    // Add more aggressive saturation to higher harmonics for buzz
    if (i > 8) {
      const saturationAmount = Math.min(0.2, 1 / (i * 0.05));
      harmonic *= 1 + saturationAmount * Math.tanh(harmonic * 4);
    }

    // Enhance specific harmonics that contribute to Minimoog buzz character
    if (i === 2) harmonic *= 1.35; // Strong 2nd harmonic for warmth
    if (i === 3) harmonic *= 1.45; // Strong 3rd harmonic for buzz
    if (i === 5) harmonic *= 1.3; // 5th harmonic
    if (i === 7) harmonic *= 1.25; // 7th harmonic
    if (i === 9) harmonic *= 1.15; // 9th harmonic

    // Add more aggressive even harmonic content for warmth
    if (i % 2 === 0 && i <= 25) {
      const evenBoost = 0.12 / Math.sqrt(i);
      harmonic += evenBoost * Math.sin(theta * 0.5);
    }

    // Add subtle intermodulation for analog character
    if (i > 3 && i <= 15) {
      harmonic += (0.03 * Math.sin(theta * 1.5)) / i;
    }

    real[i] = harmonic;
    imag[i] = 0;
  }

  return audioContext.createPeriodicWave(real, imag);
}

/**
 * Creates a base oscillator instance with full lifecycle management
 * Handles oscillator creation, parameter updates, frequency changes, and cleanup
 *
 * @param {BaseOscillatorParams} params - Initial oscillator parameters
 * @param {Function} getCustomWave - Function to generate custom waveforms
 * @param {AudioNode} [mixerNode] - Optional mixer node to connect to (defaults to destination)
 * @returns {BaseOscillatorInstance} Oscillator instance with start/stop/update methods
 */
export function createBaseOscillator(
  params: BaseOscillatorParams,
  getCustomWave: (audioContext: AudioContext, waveform: string) => PeriodicWave,
  mixerNode?: AudioNode
): BaseOscillatorInstance {
  let osc: OscillatorNode | null = null;
  let currentParams = { ...params };
  let disposed = false;
  let started = false;
  let pitch: VoiceFrequency | null = null;
  let bend: LinearAutomation | null = null;
  const multiplier = () => rangeToMultiplier[currentParams.range] ?? rangeToMultiplier["8"];
  let baseFrequency: number | null = null; // Store the base frequency (without range multiplier)

  // Graph-owned, never pooled across AudioContexts.
  const gainNode = params.audioContext.createGain();
  gainNode.gain.setValueAtTime(
    params.gain ?? 1,
    params.audioContext.currentTime
  );
  if (mixerNode) {
    // Connect to specific mixer input channel based on oscillator type
    // This will be set by the calling code when creating the oscillator
    gainNode.connect(mixerNode);
  } else {
    gainNode.connect(params.audioContext.destination);
  }

  /**
   * Starts the oscillator with the specified frequency
   * Creates the oscillator node if it doesn't exist and sets up the waveform
   * @param {number} frequency - The frequency in Hz to start the oscillator at
   */
  function start(frequency: number): void {
    if (disposed) throw new DOMException("Voice has been disposed", "InvalidStateError");
    if (!osc) {
      // Create oscillator directly - they're single-use and can't be pooled
      osc = params.audioContext.createOscillator();
      let oscType: OscillatorType = "triangle";
      if (currentParams.waveform === "triangle") {
        oscType = "triangle";
      } else if (currentParams.waveform === "sawtooth") {
        oscType = "sawtooth";
      } else if (currentParams.waveform === "pulse1") {
        oscType = "square";
      } else {
        oscType = "custom";
      }
      if (oscType === "custom") {
        osc.setPeriodicWave(
          getCustomWave(params.audioContext, currentParams.waveform)
        );
      } else {
        osc.type = oscType;
      }
      osc.connect(gainNode);
      pitch = new VoiceFrequency(osc.frequency, params.audioContext, multiplier);
      osc.detune.value = 0;
      bend = new LinearAutomation(osc.detune, params.audioContext.currentTime, 0);
      osc.start();
      started = true;

      // Drift disabled for now to prevent noise issues
      // startDrift();
    }
    setFrequency(frequency);
  }

  /**
   * Sets the oscillator frequency, applying the current range multiplier
   * @param {number} frequency - The base frequency in Hz
   */
  function setFrequency(frequency: number, transitionTime = 0.005): void {
    if (!osc || !pitch || disposed) return;
    baseFrequency = frequency;
    pitch.setNote(frequency, transitionTime);
  }

  /**
   * Stops and disconnects the graph-owned oscillator and its gain
   */
  // Terminal disposal; stopped native sources are never reused.
  function stop(): void {
    if (disposed) return;
    disposed = true;
    try {
      if (osc && started) osc.stop();
    } finally {
      osc?.disconnect();
      osc = null;
      pitch = null;
      bend = null;
      gainNode.disconnect();
    }
  }

  /**
   * Updates oscillator parameters (waveform, range, gain) in real-time
   * @param {Object} newParams - Partial parameters to update
   * @param {string} [newParams.waveform] - New waveform type
   * @param {"32"|"16"|"8"|"4"|"2"|"lo"} [newParams.range] - New frequency range
   * @param {number} [newParams.gain] - New gain value
   */
  function update(
    newParams: Partial<
      Pick<BaseOscillatorParams, "waveform" | "range" | "gain">
    >
  ): void {
    const oldRange = currentParams.range;
    currentParams = { ...currentParams, ...newParams };

    if (osc) {
      let oscType: OscillatorType = "triangle";
      if (currentParams.waveform === "triangle") {
        oscType = "triangle";
      } else if (currentParams.waveform === "sawtooth") {
        oscType = "sawtooth";
      } else if (currentParams.waveform === "pulse1") {
        oscType = "square";
      } else {
        oscType = "custom";
      }
      if (oscType === "custom") {
        osc.setPeriodicWave(
          getCustomWave(params.audioContext, currentParams.waveform)
        );
      } else {
        osc.type = oscType;
      }

      // If range changed, reapply current frequency with new range multiplier
      if (newParams.range && newParams.range !== oldRange && baseFrequency) {
        setFrequency(baseFrequency); // Use stored base frequency
      }
    }

    if (typeof newParams.gain === "number") {
      gainNode.gain.setValueAtTime(
        newParams.gain,
        params.audioContext.currentTime
      );
    }
  }

  /**
   * Gets the current oscillator node (may be null if not started)
   * @returns {OscillatorNode | null} The oscillator node or null if not created
   */
  function getNode(): OscillatorNode | null {
    return osc;
  }

  /**
   * Gets the gain node associated with this oscillator
   * @returns {GainNode} The gain node for volume control
   */
  function getGainNode(): GainNode {
    return gainNode;
  }

  /**
   * Gets the current range multiplier
   * @returns {number} The current range multiplier
   */
  function getRangeMultiplier(): number {
    return multiplier();
  }

  /**
   * Idempotent cleanup of this graph-owned voice
   */
  function cleanup(): void {
    stop();
  }

  return {
    start,
    stop,
    update,
    getNode,
    getGainNode,
    setFrequency,
    getRangeMultiplier,
    setTuning: (ratio: number) => { if (!disposed) pitch?.setTuning(ratio); },
    setPitchControls: (ratio, fixedHz) => { if (!disposed) pitch?.setControls(ratio, fixedHz); },
    setBend: (cents: number) => {
      if (!bend || disposed) return;
      const now = params.audioContext.currentTime;
      bend.hold(now);
      bend.ramp(Math.max(-MAX_BEND_CENTS, Math.min(MAX_BEND_CENTS, Number.isFinite(cents) ? cents : 0)), now + PITCH_TRANSITION);
    },
    cleanup,
  };
}
