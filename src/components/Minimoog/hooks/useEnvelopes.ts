import { useEffect, useMemo, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import { useLoudnessEnvelope } from "./useLoudnessEnvelope";
import type { EnvelopeProps } from "@/types";
import type { NoteSource, SimpleSynthObject } from "@/types/audio";

export function useEnvelopes({ audioContext, loudnessEnvelopeGain, osc1, osc2, osc3, filterEnvelope }: EnvelopeProps): SimpleSynthObject {
  const setActiveKeys = useSynthStore((state) => state.setActiveKeys);
  const held = useRef(new Map<string, string>());
  const loudness = useLoudnessEnvelope({ audioContext, loudnessEnvelopeGain });
  const graph = useMemo(() => ({ active: false, context: audioContext, gain: loudnessEnvelopeGain }), [audioContext, loudnessEnvelopeGain]);
  useEffect(() => {
    graph.active = true;
    return () => { graph.active = false; };
  }, [graph]);
  useEffect(() => () => { held.current.clear(); }, [audioContext]);

  const synth = useMemo(() => {
    const triggerAttack = (note: string) => {
      if (!graph.active || !loudnessEnvelopeGain) return;
      osc1?.triggerAttack?.(note);
      osc2?.triggerAttack?.(note);
      // Track the same note/glide while muted. Keyboard control owns mixer
      // gain only, so enabling OSC3 exposes its current pitch without an attack.
      osc3?.triggerAttack?.(note);
      filterEnvelope?.triggerAttack?.(note);
      loudness.triggerAttack();
    };
    const triggerRelease = (note?: string) => {
      if (!graph.active) return;
      filterEnvelope?.triggerRelease?.(note);
      loudness.triggerRelease();
    };
    return {
      triggerAttack, triggerRelease,
      // One ordered gate across input sources. Releasing a source cannot end
      // another source's note, including when they hold the very same pitch.
      noteOn: (note: string, source: NoteSource) => {
        if (!graph.active) return null;
        const key = `${source}:${note}`;
        if (!held.current.has(key)) {
          held.current.set(key, note);
          triggerAttack(note);
          setActiveKeys?.(note);
        }
        return [...held.current.values()].slice(-1)[0] ?? null;
      },
      noteOff: (note: string, source: NoteSource) => {
        if (!graph.active) return null;
        const key = `${source}:${note}`;
        const active = [...held.current.keys()].slice(-1)[0];
        if (held.current.delete(key) && key === active) {
          const next = [...held.current.values()].slice(-1)[0];
          if (next !== undefined) triggerAttack(next);
          else triggerRelease(note);
          setActiveKeys?.(next ?? null);
        }
        return [...held.current.values()].slice(-1)[0] ?? null;
      },
    };
  }, [osc1, osc2, osc3, loudness, filterEnvelope, graph, loudnessEnvelopeGain, setActiveKeys]);
  const latestSynth = useRef(synth);
  useEffect(() => { latestSynth.current = synth; });
  // A note held while core nodes initialize is replayed once for this graph;
  // a note already released is never revived by readiness.
  useEffect(() => {
    const note = [...held.current.values()].slice(-1)[0];
    if (loudnessEnvelopeGain && note !== undefined) latestSynth.current.triggerAttack(note);
  }, [graph, loudnessEnvelopeGain]);
  return synth;
}
