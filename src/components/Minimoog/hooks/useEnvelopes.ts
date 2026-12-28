import { useEffect, useMemo, useRef } from "react";
import { useSynthStore } from "@/store/synthStore";
import { useLoudnessEnvelope } from "./useLoudnessEnvelope";
import type { EnvelopeProps } from "@/types";
import type { NoteSource, SimpleSynthObject } from "@/types/audio";

type OwnershipGeneration = { context: AudioContext | null; previous: OwnershipGeneration | null; retired: boolean; voiceSource: NoteSource | null };
type HeldNote = { source: NoteSource; note: string; generation: OwnershipGeneration };

// Publication ownership is metadata for this store, not another note ledger.
// In particular, note-value comparison cannot protect a same-pitch successor.
const publishedOwner = new WeakMap<object, OwnershipGeneration>();
function clearPublication(generation: OwnershipGeneration, publish: (note: string | null) => void) {
  if (publishedOwner.get(useSynthStore) !== generation) return;
  publishedOwner.delete(useSynthStore);
  publish(null);
}

export function useEnvelopes({ audioContext, loudnessEnvelopeGain, osc1, osc2, osc3, filterEnvelope }: EnvelopeProps): SimpleSynthObject {
  const setActiveKeys = useSynthStore((state) => state.setActiveKeys);
  const held = useRef(new Map<string, HeldNote>());
  const owner = useRef<OwnershipGeneration | null>(null);
  const generation = useMemo<OwnershipGeneration>(() => ({ context: audioContext, previous: owner.current, retired: false, voiceSource: null }), [audioContext]);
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
    const note = [...held.current.values()].slice(-1)[0]?.note;
    if (note !== undefined && (!publishedOwner.has(useSynthStore) || publishedOwner.get(useSynthStore) === previous)) {
      publishedOwner.set(useSynthStore, generation);
      setActiveKeys(note);
    } else if (previous) clearPublication(previous, setActiveKeys);
    return true;
  }, [generation, setActiveKeys]);
  const ownedNotes = useMemo(() => () => [...held.current.values()].filter(entry => entry.generation === generation).map(entry => entry.note), [generation]);
  const publishOwnedNote = useMemo(() => (note: string | null) => {
    if (note === null) clearPublication(generation, setActiveKeys);
    else {
      publishedOwner.set(useSynthStore, generation);
      setActiveKeys(note);
    }
  }, [generation, setActiveKeys]);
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
    // StrictMode may reconnect the same generation after retiring it. Restore
    // its derived publication only if a successor has not already published.
    if (owner.current === generation || owner.current === generation.previous) {
      generation.retired = false;
      if (enterGeneration() && (!publishedOwner.has(useSynthStore) || publishedOwner.get(useSynthStore) === generation)) {
        const note = ownedNotes().slice(-1)[0];
        if (note !== undefined) publishOwnedNote(note);
      }
    }
    const closed = () => {
      if (audioContext?.state !== "closed") return;
      generation.retired = true;
      for (const [key, entry] of held.current) if (entry.generation === generation) held.current.delete(key);
      clearPublication(generation, setActiveKeys);
    };
    audioContext?.addEventListener("statechange", closed);
    closed();
    return () => {
      audioContext?.removeEventListener("statechange", closed);
      generation.retired = true;
      clearPublication(generation, setActiveKeys);
    };
  }, [audioContext, generation, enterGeneration, ownedNotes, publishOwnedNote, setActiveKeys]);

  const synth = useMemo(() => {
    const triggerAttack = (note: string) => {
      if (!enterGeneration() || !graph.active || !loudnessEnvelopeGain) return;
      // Provenance of the shared sounding voice survives removal of its last
      // held owner, so a later CC120 can target only that release tail.
      const active = [...held.current.values()].slice(-1)[0];
      generation.voiceSource = active?.note === note ? active.source : null;
      osc1?.triggerAttack?.(note);
      osc2?.triggerAttack?.(note);
      // Keep OSC3's logical note/glide current in either pitch mode. Its
      // frequency owner handles rejoin; mixer gain is independent of keyboard control.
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
      releaseAllNotes: () => {
        if (graph.retired || !enterGeneration()) return;
        for (const [key, entry] of held.current) if (entry.generation === generation) held.current.delete(key);
        triggerRelease(); loudness.silence(); generation.voiceSource = null;
        publishOwnedNote(null);
      },
      releaseSources: (sources: readonly NoteSource[], immediate = false) => {
        if (graph.retired || !enterGeneration()) return null;
        const active = [...held.current.values()].slice(-1)[0];
        const affected = (source: NoteSource) => sources.includes(source);
        for (const [key, entry] of held.current) {
          if (entry.generation === generation && affected(entry.source)) held.current.delete(key);
        }
        const next = ownedNotes().slice(-1)[0] ?? null;
        if (active && affected(active.source)) {
          if (next !== null) triggerAttack(next);
          else {
            triggerRelease(active.note);
            if (immediate) { loudness.silence(); generation.voiceSource = null; }
          }
          publishOwnedNote(next);
        } else if (!active && immediate && generation.voiceSource && affected(generation.voiceSource)) {
          // No held owner remains: cut only the affected release tail. Effects
          // buffers are shared and intentionally retain their existing tails.
          loudness.silence();
          generation.voiceSource = null;
        }
        return next;
      },
      // One ordered gate across input sources. Releasing a source cannot end
      // another source's note, including when they hold the very same pitch.
      noteOn: (note: string, source: NoteSource) => {
        if (graph.retired || !enterGeneration()) return null;
        const key = `${source}:${note}`;
        if (!held.current.has(key)) {
          held.current.set(key, { note, source, generation });
          triggerAttack(note);
          publishOwnedNote(note);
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
          publishOwnedNote(next ?? null);
        }
        return ownedNotes().slice(-1)[0] ?? null;
      },
    };
  }, [osc1, osc2, osc3, loudness, filterEnvelope, graph, loudnessEnvelopeGain, generation, enterGeneration, ownedNotes, publishOwnedNote]);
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
