import { useEffect, useMemo, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import { useLoudnessEnvelope } from "./useLoudnessEnvelope";
import type { EnvelopeProps } from "@/types";
import type { NoteSource, SimpleSynthObject } from "@/types/audio";

type OwnershipGeneration = { context: AudioContext | null; previous: OwnershipGeneration | null; retired: boolean };
type HeldNote = { note: string; generation: OwnershipGeneration };

export function useEnvelopes({ audioContext, loudnessEnvelopeGain, osc1, osc2, osc3, filterEnvelope }: EnvelopeProps): SimpleSynthObject {
  const setActiveKeys = useSynthStore((state) => state.setActiveKeys);
  const held = useRef(new Map<string, HeldNote>());
  const owner = useRef<OwnershipGeneration | null>(null);
  const generation = useMemo<OwnershipGeneration>(() => ({ context: audioContext, previous: owner.current, retired: false }), [audioContext]);
  const enterGeneration = useMemo(() => () => {
    if (generation.retired || generation.context?.state === "closed") return false;
    if (owner.current === generation) return true;
    // Only a successor can take ownership. A retained callback can never
    // switch the ledger back to its old generation.
    if (owner.current !== generation.previous) return false;
    const previous = owner.current;
    for (const [key, entry] of held.current) {
      if (previous?.context === null && entry.generation === previous) entry.generation = generation;
      else held.current.delete(key);
    }
    if (previous) previous.retired = true;
    owner.current = generation;
    generation.previous = null; // Do not retain a chain of retired contexts.
    return true;
  }, [generation]);
  const ownedNotes = useMemo(() => () => [...held.current.values()].filter(entry => entry.generation === generation).map(entry => entry.note), [generation]);
  const loudness = useLoudnessEnvelope({ audioContext, loudnessEnvelopeGain });
  // Ownership is recorded for any graph that is not retired; only an active
  // graph sounds. A graph is committed slightly before it becomes active.
  const graph = useMemo(() => ({ active: false, retired: false, context: audioContext, gain: loudnessEnvelopeGain }), [audioContext, loudnessEnvelopeGain]);
  useEffect(() => {
    graph.active = true;
    graph.retired = false;
    return () => { graph.active = false; graph.retired = true; };
  }, [graph]);
  useEffect(() => {
    // StrictMode may reconnect this same generation. A real successor has
    // already changed owner, so it cannot be displaced by an old setup.
    if (owner.current === generation || owner.current === generation.previous) {
      generation.retired = false;
      enterGeneration();
    }
    return () => { generation.retired = true; };
  }, [generation, enterGeneration]);

  const synth = useMemo(() => {
    const triggerAttack = (note: string) => {
      if (!enterGeneration() || !graph.active || !loudnessEnvelopeGain) return;
      osc1?.triggerAttack?.(note);
      osc2?.triggerAttack?.(note);
      // Track the same note/glide while muted. Keyboard control owns mixer
      // gain only, so enabling OSC3 exposes its current pitch without an attack.
      osc3?.triggerAttack?.(note);
      filterEnvelope?.triggerAttack?.(note);
      loudness.triggerAttack();
    };
    const triggerRelease = (note?: string) => {
      if (!enterGeneration() || !graph.active) return;
      filterEnvelope?.triggerRelease?.(note);
      loudness.triggerRelease();
    };
    return {
      triggerAttack, triggerRelease,
      // One ordered gate across input sources. Releasing a source cannot end
      // another source's note, including when they hold the very same pitch.
      noteOn: (note: string, source: NoteSource) => {
        if (graph.retired || !enterGeneration()) return null;
        const key = `${source}:${note}`;
        if (!held.current.has(key)) {
          held.current.set(key, { note, generation });
          triggerAttack(note);
          setActiveKeys?.(note);
        }
        return ownedNotes().slice(-1)[0] ?? null;
      },
      noteOff: (note: string, source: NoteSource) => {
        if (graph.retired || !enterGeneration()) return null;
        const key = `${source}:${note}`;
        const active = [...held.current.keys()].slice(-1)[0];
        if (held.current.delete(key) && key === active) {
          const next = ownedNotes().slice(-1)[0];
          if (next !== undefined) triggerAttack(next);
          else triggerRelease(note);
          setActiveKeys?.(next ?? null);
        }
        return ownedNotes().slice(-1)[0] ?? null;
      },
    };
  }, [osc1, osc2, osc3, loudness, filterEnvelope, graph, loudnessEnvelopeGain, setActiveKeys, generation, enterGeneration, ownedNotes]);
  const latestSynth = useRef(synth);
  useEffect(() => { latestSynth.current = synth; });
  // A note held while the graph initializes is replayed once for this graph;
  // a note already released is never revived by readiness.
  useEffect(() => {
    const note = ownedNotes().slice(-1)[0];
    if (loudnessEnvelopeGain && note !== undefined) latestSynth.current.triggerAttack(note);
  }, [graph, loudnessEnvelopeGain, generation, ownedNotes]);
  return synth;
}
