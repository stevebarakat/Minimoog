import { useMemo, useState } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Keyboard } from "../Keyboard";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore, customRender } from "@/test/testHelpers";
import { useEnvelopes } from "@/components/Minimoog/hooks/useEnvelopes";

vi.mock("@/store/synthStore", () => ({ useSynthStore: vi.fn() }));

const attack = vi.fn();
const release = vi.fn();
let store: ReturnType<typeof createMockStore>;
let view: ReturnType<typeof customRender>;

function Instrument() {
  const [active, setActive] = useState<string | null>(null);
  const nodes = useMemo(() => {
    const context = new AudioContext();
    const gain = context.createGain();
    gain.gain.value = 0;
    return { context, gain };
  }, []);
  // Exercise the established source-specific gate, not a mock priority queue.
  const synth = useEnvelopes({
    audioContext: nodes.context, loudnessEnvelopeGain: nodes.gain,
    filterNode: null, filterEnvelope: { triggerAttack: vi.fn(), triggerRelease: release },
    osc1: { triggerAttack: attack }, osc2: null, osc3: null,
  });
  return <>
    <input aria-label="Text field" />
    <textarea aria-label="Text area" />
    <div contentEditable aria-label="Editable text" />
    <input type="checkbox" aria-label="Checkbox" />
    <button onClick={() => setActive(synth.noteOn?.("G4", "midi") ?? null)}>MIDI down</button>
    <button onClick={() => setActive(synth.noteOff?.("G4", "midi") ?? null)}>MIDI up</button>
    <output aria-label="Active note">{active ?? "silent"}</output>
    <Keyboard synth={synth} activeKeys={active} onKeyDown={setActive}
      onKeyUp={(note) => setActive((previous) => previous === note ? null : previous)}
      octaveRange={{ min: 3, max: 5 }} />
  </>;
}

const down = (key = "a", code = "KeyA", options: KeyboardEventInit = {}) =>
  fireEvent.keyDown(window, { key, code, ...options });
const up = (key = "a", code = "KeyA", options: KeyboardEventInit = {}) =>
  fireEvent.keyUp(window, { key, code, ...options });
const octave = (key: "x" | "z") => { down(key, key === "x" ? "KeyX" : "KeyZ"); up(key, key === "x" ? "KeyX" : "KeyZ"); };
const pointerDown = () => fireEvent.pointerDown(screen.getByTestId("key-C4"));
const pointerUp = () => fireEvent.pointerUp(screen.getByTestId("key-C4"));
const midiDown = () => fireEvent.click(screen.getByText("MIDI down"));
const midiUp = () => fireEvent.click(screen.getByText("MIDI up"));
const notes = () => attack.mock.calls.map(([note]) => note);
const active = () => screen.getByLabelText("Active note").textContent;
const endQwerty = (method: "blur" | "Escape") => {
  if (method === "blur") fireEvent.blur(window);
  else down("Escape", "Escape");
};

beforeEach(() => {
  vi.clearAllMocks();
  store = createMockStore({ audioContext: { isReady: true, error: null, context: null } });
  vi.mocked(useSynthStore).mockImplementation((selector?: (state: typeof store) => unknown) =>
    selector ? selector(store) : store);
  view = customRender(<Instrument />, { withToast: true });
});
afterEach(cleanup);

describe("QWERTY physical-key ownership", () => {
  it.each(["x", "z"] as const)("releases the recorded note after octave change %s", (change) => {
    down(); octave(change); up();
    expect(notes()).toEqual(["C4"]);
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
    down();
    expect(notes()).toEqual(["C4", change === "x" ? "C5" : "C3"]);
    up();
    expect(release).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a", "A", "KeyA", "C4"],
    ["A", "a", "KeyA", "C4"],
    [";", ":", "Semicolon", "E5"],
  ])("matches physical code across Shift changes (%s → %s)", (initial, final, code, note) => {
    down(initial, code, { shiftKey: initial === "A" });
    up(final, code, { shiftKey: final !== "a" });
    expect(notes()).toEqual([note]);
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
  });

  it("uses code identity without changing the layout-dependent note mapping", () => {
    down("a", "KeyQ");
    up("q", "KeyQ");
    expect(notes()).toEqual(["C4"]);
    expect(release).toHaveBeenCalledOnce();
  });

  it.each(["Text field", "Text area", "Editable text", "Checkbox"])("releases after focus moves to %s", (label) => {
    down();
    act(() => screen.getByLabelText(label).focus());
    up("A", "KeyA", { shiftKey: true, metaKey: true });
    expect(notes()).toEqual(["C4"]);
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
  });

  it("does not start a note while typing in a text field", () => {
    screen.getByLabelText("Text field").focus();
    down(); up();
    expect(notes()).toEqual([]);
    expect(release).not.toHaveBeenCalled();
  });

  it("ignores flagged and unflagged duplicate keydowns without overwriting the original note", () => {
    down(); down("a", "KeyA", { repeat: true });
    octave("x");
    down("A", "KeyA", { repeat: true, shiftKey: true });
    down("a", "KeyA");
    expect(notes()).toEqual(["C4"]);
    up("A", "KeyA", { shiftKey: true });
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
    down();
    expect(notes()).toEqual(["C4", "C5"]);
  });

  it("keeps a shared QWERTY pitch until the last physical key owning it is released", () => {
    down(); octave("z"); down("k", "KeyK"); // Both physical keys own C4.
    expect(notes()).toEqual(["C4"]);
    up();
    expect(release).not.toHaveBeenCalled();
    expect(active()).toBe("C4");
    up("k", "KeyK");
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
  });

  it("preserves last-held-note priority when an inactive key is released", () => {
    down(); down("s", "KeyS"); down("d", "KeyD");
    up("s", "KeyS");
    expect(notes()).toEqual(["C4", "D4", "E4"]);
    expect(active()).toBe("E4");
    up("d", "KeyD");
    expect(notes()).toEqual(["C4", "D4", "E4", "C4"]);
    expect(release).not.toHaveBeenCalled();
    up();
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
  });

  it.each(["blur", "Escape"] as const)("clears physical ownership on %s and ignores a stale keyup", (method) => {
    down(); endQwerty(method);
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
    octave("z"); down("k", "KeyK");
    up(); // Old KeyA must not release the new KeyK ownership of C4.
    expect(notes()).toEqual(["C4", "C4"]);
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("C4");
    up("k", "KeyK");
    expect(release).toHaveBeenCalledTimes(2);
    expect(active()).toBe("silent");
  });

  it.each(["blur", "Escape"] as const)("allows a fresh press of the same code after %s", (method) => {
    down(); endQwerty(method); octave("x"); down();
    expect(notes()).toEqual(["C4", "C5"]);
    up();
    expect(release).toHaveBeenCalledTimes(2);
  });

  it("Escape releases every QWERTY note even when a text field has focus", () => {
    down(); down("s", "KeyS");
    screen.getByLabelText("Text field").focus();
    endQwerty("Escape");
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
    up(); up("s", "KeyS");
    expect(release).toHaveBeenCalledOnce();
  });

  it.each(["blur", "Escape"] as const)("does not let %s release same-pitch pointer ownership", (method) => {
    pointerDown(); down();
    endQwerty(method);
    expect(notes()).toEqual(["C4", "C4", "C4"]);
    up();
    expect(release).not.toHaveBeenCalled();
    expect(active()).toBe("C4");
    pointerUp();
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
  });

  it.each(["blur", "Escape"] as const)("does not let %s release a newer pointer note", (method) => {
    down(); pointerDown();
    endQwerty(method);
    expect(notes()).toEqual(["C4", "C4"]);
    expect(release).not.toHaveBeenCalled();
    pointerUp();
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
    up();
    expect(release).toHaveBeenCalledOnce();
  });

  it.each(["blur", "Escape"] as const)("hands back to MIDI on %s without releasing its note", (method) => {
    midiDown(); down();
    endQwerty(method);
    expect(notes()).toEqual(["G4", "C4", "G4"]);
    expect(release).not.toHaveBeenCalled();
    expect(active()).toBe("G4");
    up(); midiUp();
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
  });

  it.each(["blur", "Escape"] as const)("retains a newer MIDI note on %s", (method) => {
    down(); midiDown();
    endQwerty(method);
    expect(notes()).toEqual(["C4", "G4"]);
    expect(release).not.toHaveBeenCalled();
    midiUp();
    expect(release).toHaveBeenCalledOnce();
    expect(active()).toBe("silent");
    up();
    expect(release).toHaveBeenCalledOnce();
  });
});


it("releases QWERTY on Escape without preventing its default browser action", () => {
  down();
  expect(down("Escape", "Escape")).toBe(true);
  expect(release).toHaveBeenCalledOnce();
  expect(active()).toBe("silent");
});

it("allows Escape cleanup after the synth becomes disabled", () => {
  down();
  store.audioContext = { ...store.audioContext, isReady: false };
  view.rerender(<Instrument />);
  endQwerty("Escape");
  expect(release).toHaveBeenCalledOnce();
  expect(active()).toBe("silent");
});

it.each(["blur", "Escape"] as const)("keeps pointer and MIDI priority when QWERTY ends via %s", (method) => {
  pointerDown(); midiDown(); down("s", "KeyS");
  endQwerty(method);
  expect(notes()).toEqual(["C4", "G4", "D4", "G4"]);
  expect(release).not.toHaveBeenCalled();
  expect(active()).toBe("G4");
  pointerUp();
  expect(release).not.toHaveBeenCalled();
  expect(active()).toBe("G4");
  midiUp();
  expect(release).toHaveBeenCalledOnce();
  expect(active()).toBe("silent");
  up("s", "KeyS");
  expect(release).toHaveBeenCalledOnce();
});

it("releases a recorded key before a focused control consumes its keyup", () => {
  down();
  const input = screen.getByLabelText("Text field");
  input.addEventListener("keyup", (event) => event.stopPropagation());
  input.focus();
  fireEvent.keyUp(input, { key: "A", code: "KeyA", shiftKey: true });
  expect(release).toHaveBeenCalledOnce();
  expect(active()).toBe("silent");
});

it("handles Escape before a focused control consumes it, without cancelling its default", () => {
  down();
  const input = screen.getByLabelText("Text field");
  input.addEventListener("keydown", (event) => event.stopPropagation());
  input.focus();
  expect(fireEvent.keyDown(input, { key: "Escape", code: "Escape" })).toBe(true);
  expect(release).toHaveBeenCalledOnce();
  expect(active()).toBe("silent");
});
