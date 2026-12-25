import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import { useLoudnessEnvelope } from "./useLoudnessEnvelope";
import type { EnvelopeProps } from "@/types";
import type { NoteSource, SimpleSynthObject } from "@/types/audio";

export function useEnvelopes({ audioContext, loudnessEnvelopeGain, osc1, osc2, osc3, filterEnvelope }: EnvelopeProps): SimpleSynthObject {
  const setActiveKeys = useSynthStore((state) => state.setActiveKeys);
  const held = useRef(new Map<string, string>());
  const loudness = useLoudnessEnvelope({ audioContext, loudnessEnvelopeGain });
  // Ownership is recorded for any graph that is not retired; only an active
  // graph sounds. A graph is committed slightly before it becomes active.
  const graph = useMemo(() => ({ active: false, retired: false, context: audioContext, gain: loudnessEnvelopeGain }), [audioContext, loudnessEnvelopeGain]);
  useEffect(() => {
    graph.active = true;
    graph.retired = false;
    return () => { graph.active = false; graph.retired = true; };
  }, [graph]);
  // Replacing or closing a real context ends its notes. Waiting for the first
  // context is initialization, so notes held through it keep their owners.
  // Layout cleanup runs inside the commit that retires the context, before any
  // further input, so it can never erase a note accepted for its replacement.
  useLayoutEffect(() => {
    const notes = held.current;
    if (audioContext) return () => { notes.clear(); };
  }, [audioContext]);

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
        if (graph.retired) return null;
        const key = `${source}:${note}`;
        if (!held.current.has(key)) {
          held.current.set(key, note);
          triggerAttack(note);
          setActiveKeys?.(note);
        }
        return [...held.current.values()].slice(-1)[0] ?? null;
      },
      noteOff: (note: string, source: NoteSource) => {
        if (graph.retired) return null;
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
  // A note held while the graph initializes is replayed once for this graph;
  // a note already released is never revived by readiness.
  useEffect(() => {
    const note = [...held.current.values()].slice(-1)[0];
    if (loudnessEnvelopeGain && note !== undefined) latestSynth.current.triggerAttack(note);
  }, [graph, loudnessEnvelopeGain]);
  return synth;
}
