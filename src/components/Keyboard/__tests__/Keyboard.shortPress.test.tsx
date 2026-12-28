import { useState } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { dispatchPointer } from "@/test/pointerEvents";
import { Keyboard } from "../Keyboard";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore, customRender } from "@/test/testHelpers";

vi.mock("@/store/synthStore", () => ({ useSynthStore: vi.fn() }));

const events: string[] = [];
const power = { on: true };
const synth = {
  triggerAttack: (note: string) => void events.push(`attack ${note}`),
  triggerRelease: () => void events.push("release"),
};

function StatefulKeyboard() {
  const [active, setActive] = useState<string | null>(null);
  const [, render] = useState(0);
  return (
    <>
      <button
        onClick={() => {
          power.on = !power.on;
          render((count) => count + 1);
        }}
      >
        Toggle power
      </button>
      <input type="checkbox" aria-label="Power lamp" />
      <Keyboard
        activeKeys={active}
        onKeyDown={setActive}
        onKeyUp={(note) => setActive((current) => (current === note ? null : current))}
        synth={synth}
        octaveRange={{ min: 3, max: 5 }}
      />
    </>
  );
}

const key = (note: string) => screen.getByTestId(`key-${note}`);
const pointerIds = new Map<string, number>();
const pointerId = (note: string) => { if (!pointerIds.has(note)) pointerIds.set(note, pointerIds.size + 1); return pointerIds.get(note)!; };
const press = (note: string) => dispatchPointer("pointerdown", key(note), pointerId(note));
const release = (note: string) => dispatchPointer("pointerup", key(note), pointerId(note));
const togglePower = () => fireEvent.click(screen.getByText("Toggle power"));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("Keyboard note endings", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    events.length = 0;
    power.on = true;
    vi.mocked(useSynthStore).mockImplementation(
      (selector?: (state: ReturnType<typeof createMockStore>) => unknown) => {
        const state = createMockStore({
          audioContext: { isReady: power.on, error: null, context: null },
          glideOn: false,
        });
        return typeof selector === "function" ? selector(state) : state;
      }
    );
    customRender(<StatefulKeyboard />, { withToast: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([0, 2, 4])("sounds and then ends a note released after %i ms", (ms) => {
    press("C4");
    expect(events).toEqual(["attack C4"]);
    wait(ms);
    release("C4");
    expect(events).toEqual(["attack C4", "release"]);
    wait(100);

    expect(events).toEqual(["attack C4", "release"]);
    expect(key("C4")).toHaveAttribute("aria-pressed", "false");
  });

  it("releases a normal press immediately", () => {
    press("C4");
    wait(50);
    release("C4");

    expect(events).toEqual(["attack C4", "release"]);
    expect(key("C4")).toHaveAttribute("aria-pressed", "false");
  });

  it("does not let a short press cut off the next note", () => {
    press("C4");
    release("C4");
    wait(8);
    press("E4");
    wait(100);

    expect(events).toEqual(["attack C4", "release", "attack E4"]);
    expect(key("E4")).toHaveAttribute("aria-pressed", "true");
  });

  it.each([
    ["held", () => {}],
    ["released", () => release("C4")],
  ])("sounds both notes when the first is %s and the next follows at once", (state, change) => {
    press("C4");
    wait(1);
    change();
    wait(1);
    press("E4");
    wait(100);

    expect(events).toEqual(state === "held"
      ? ["attack C4", "attack E4"]
      : ["attack C4", "release", "attack E4"]);
    expect(key("E4")).toHaveAttribute("aria-pressed", "true");

    release("C4");
    release("E4");
    wait(100);
    expect(events[events.length - 1]).toBe("release");
    expect(screen.queryByRole("button", { pressed: true })).toBeNull();
  });

  it("sounds the next key of a slide even when React has not rendered yet", () => {
    press("C4");
    wait(50);
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => key("D4") });
    act(() => {
      dispatchPointer("pointermove", key("C4"), pointerId("C4"), { clientX: 20, clientY: 20 });
      vi.advanceTimersByTime(20);
    });

    expect(events).toEqual(["attack C4", "release", "attack D4"]);
    expect(key("D4")).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps a pointer slide owned through QWERTY focus cleanup until pointer-up", () => {
    press("C4");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => key("D4") });
    act(() => {
      dispatchPointer("pointermove", key("C4"), pointerId("C4"), { clientX: 20, clientY: 20 });
      fireEvent.blur(window);
      vi.advanceTimersByTime(20);
    });
    expect(events).toEqual(["attack C4", "release", "attack D4"]);
    expect(key("D4")).toHaveAttribute("aria-pressed", "true");
    release("C4"); // Capture delivers the ending to the original key.
    expect(events).toEqual(["attack C4", "release", "attack D4", "release"]);
    expect(key("D4")).toHaveAttribute("aria-pressed", "false");
  });

  it("hands back immediately through the keys still held", () => {
    ["C4", "E4", "G4"].forEach((note) => {
      press(note);
      wait(50);
    });
    release("G4");
    wait(3);
    release("E4");
    wait(100);

    expect(events.slice(3)).toEqual(["attack E4", "attack C4"]);
    expect(key("C4")).toHaveAttribute("aria-pressed", "true");
  });

  it("ends the note when both held keys are released in quick succession", () => {
    press("C4");
    wait(50);
    press("E4");
    wait(50);
    release("E4");
    wait(3);
    release("C4");
    wait(100);

    expect(events).toEqual(["attack C4", "attack E4", "attack C4", "release"]);
    expect(screen.queryByRole("button", { pressed: true })).toBeNull();
  });

  it("returns to the key still held after a short press on another", () => {
    press("C4");
    wait(50);
    press("E4");
    release("E4");
    wait(100);

    expect(events[events.length - 1]).toBe("attack C4");
    expect(key("C4")).toHaveAttribute("aria-pressed", "true");
  });

  it("ends the immediate QWERTY attack without a later attack after focus loss", () => {
    fireEvent.keyDown(window, { key: "a", code: "KeyA" });
    fireEvent.blur(window);
    wait(100);

    expect(events).toEqual(["attack C4", "release"]);
  });

  it.each([
    ["pointer", () => press("C4"), () => release("C4")],
    [
      "computer keyboard",
      () => fireEvent.keyDown(window, { key: "a" }),
      () => fireEvent.keyUp(window, { key: "a" }),
    ],
  ])("ends a note let go by %s while the power is off", (_, down, up) => {
    down();
    wait(50);
    togglePower();
    up();
    togglePower();
    wait(100);

    expect(events).toHaveLength(2);
    expect(events[1]).toBe("release");
    expect(screen.queryByRole("button", { pressed: true })).toBeNull();
  });

  it.each([
    [
      "the power lamp takes focus",
      () => screen.getByLabelText("Power lamp").focus(),
      {},
    ],
    [
      "the octave changes",
      () => {
        fireEvent.keyDown(window, { key: "x", code: "KeyX" });
        fireEvent.keyUp(window, { key: "x", code: "KeyX" });
      },
      {},
    ],
    ["a modifier key goes down", () => {}, { metaKey: true }],
  ])("ends a computer-key note let go after %s", (_, change, modifiers) => {
    fireEvent.keyDown(window, { key: "a", code: "KeyA" });
    wait(50);
    change();
    fireEvent.keyUp(window, { key: "a", code: "KeyA", ...modifiers });
    wait(100);

    expect(events).toHaveLength(2);
    expect(events[1]).toBe("release");
    expect(screen.queryByRole("button", { pressed: true })).toBeNull();
  });

  it("plays computer keys while the power lamp has focus", () => {
    screen.getByLabelText("Power lamp").focus();
    fireEvent.keyDown(window, { key: "a", code: "KeyA" });
    wait(50);

    expect(events).toHaveLength(1);
  });

  it("ignores computer keys while typing in a text field", () => {
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    fireEvent.keyDown(window, { key: "a", code: "KeyA" });
    wait(50);
    input.remove();

    expect(events).toEqual([]);
  });

  it("keeps a note whose key is still held when the power returns", () => {
    press("C4");
    wait(50);
    togglePower();
    togglePower();
    wait(100);
    expect(events).toEqual(["attack C4"]);

    release("C4");
    expect(events).toEqual(["attack C4", "release"]);
  });

  it("does not start notes while the power is off", () => {
    togglePower();
    press("C4");
    release("C4");
    fireEvent.keyDown(window, { key: "a" });
    fireEvent.keyUp(window, { key: "a" });
    wait(100);

    expect(events).toEqual([]);
  });
});
