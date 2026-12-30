import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { dispatchPointer as contact } from "@/test/pointerEvents";
import Keyboard from "../Keyboard";
import { useIsSynthDisabled } from "@/store/selectors";
vi.mock("@/store/selectors",()=>({useIsSynthDisabled:vi.fn(()=>false)}));
const synth={triggerAttack:vi.fn(),triggerRelease:vi.fn(),noteOn:vi.fn<(note: string, source: string) => null>(()=>null),noteOff:vi.fn<(note: string, source: string) => null>(()=>null)};
beforeEach(()=>{vi.clearAllMocks();vi.mocked(useIsSynthDisabled).mockReturnValue(false);});
function setup(){return render(<Keyboard synth={synth} octaveRange={{min:3,max:5}} extraKeys={0}/>);}
it.each(["mouse", "touch"])("leaves %s key focus to the browser without suppressing its default", pointerType => {
  setup();
  for (const name of ["Piano key C4", "Piano key C sharp 4"]) {
    const button = screen.getByRole("button", { name });
    const focus = vi.spyOn(button, "focus");
    const event = new Event("pointerdown", { bubbles: true, cancelable: true });
    Object.assign(event, { pointerId: 41, button: 0, pointerType });
    // JSDOM has no native pointer-focus default. Real modality/outline behavior
    // is verified in Chromium; here reject both causes of forced focus-visible.
    expect(fireEvent(button, event)).toBe(true);
    expect(focus).not.toHaveBeenCalled();
    contact("pointerup", button, 41);
    focus.mockRestore();
  }
  expect(synth.noteOn.mock.calls).toEqual([["C4", "pointer"], ["C#4", "pointer"]]);
  expect(synth.noteOff.mock.calls).toEqual([["C4", "pointer"], ["C#4", "pointer"]]);
});

it("keeps the selected musical note independent of keyboard focus", () => {
  const h = setup();
  const focused = screen.getByRole("button", { name: "Piano key C sharp 4" });
  const sounding = screen.getByRole("button", { name: "Piano key D4" });
  focused.focus();
  fireEvent.keyDown(window, { key: "a", code: "KeyA" });
  expect(synth.noteOn).toHaveBeenCalledExactlyOnceWith("C4", "keyboard");
  expect(focused).toHaveFocus();
  fireEvent.keyUp(window, { key: "a", code: "KeyA" });
  h.rerender(<Keyboard synth={synth} activeKeys="D4" octaveRange={{min:3,max:5}} extraKeys={0}/>);
  expect(focused).toHaveFocus();
  expect(focused).toHaveAttribute("aria-pressed", "false");
  expect(sounding).toHaveAttribute("aria-pressed", "true");
});

it.each(["Enter"," "])("names white/sharp keys and holds %s until keyup, ignoring repeats",key=>{
  setup();const button=screen.getByTestId("key-C4");expect(button).toHaveAccessibleName("Piano key C4");expect(screen.getByRole("button",{name:"Piano key C sharp 4"})).toBeInTheDocument();
  button.focus();fireEvent.keyDown(button,{key,code:key==="Enter"?"Enter":"Space"});fireEvent.keyDown(button,{key,code:key==="Enter"?"Enter":"Space",repeat:true});
  expect(synth.noteOn).toHaveBeenCalledExactlyOnceWith("C4","keyboard");fireEvent.keyUp(button,{key,code:key==="Enter"?"Enter":"Space"});expect(synth.noteOff).toHaveBeenCalledExactlyOnceWith("C4","keyboard");
});
it("does not release a same-note QWERTY owner when focused activation ends",()=>{
 setup();const button=screen.getByRole("button",{name:"Piano key C4"});button.focus();
 fireEvent.keyDown(window,{key:"a",code:"KeyA"});fireEvent.keyDown(button,{key:"Enter",code:"Enter"});fireEvent.keyUp(button,{key:"Enter",code:"Enter"});
 expect(synth.noteOff).not.toHaveBeenCalled();fireEvent.keyUp(window,{key:"a",code:"KeyA"});expect(synth.noteOff).toHaveBeenCalledExactlyOnceWith("C4","keyboard");
});
it("honors disabled keys while still ending an already captured pointer",()=>{
 const h=setup(),button=screen.getByRole("button",{name:"Piano key C4"}),capture=vi.fn();Object.assign(button,{setPointerCapture:capture});
 fireEvent.pointerDown(button);expect(capture).toHaveBeenCalledTimes(1);expect(synth.noteOn).toHaveBeenCalledExactlyOnceWith("C4","pointer");
 vi.mocked(useIsSynthDisabled).mockReturnValue(true);h.rerender(<Keyboard synth={synth} octaveRange={{min:3,max:5}} extraKeys={0}/>);
 expect(button).toBeDisabled();fireEvent.pointerCancel(button);expect(synth.noteOff).toHaveBeenCalledExactlyOnceWith("C4","pointer");
 synth.noteOn.mockClear();fireEvent.pointerDown(button);fireEvent.keyDown(button,{key:"Enter",code:"Enter"});expect(synth.noteOn).not.toHaveBeenCalled();
});
it("cancel and capture loss release a captured slide, including outside the keyboard",()=>{
 setup();const c=screen.getByRole("button",{name:"Piano key C4"}),d=screen.getByRole("button",{name:"Piano key D4"});
 Object.defineProperty(document,"elementFromPoint",{configurable:true,value:()=>d});fireEvent.pointerDown(c);fireEvent.pointerMove(c);
 expect(synth.noteOff).toHaveBeenCalledWith("C4","pointer");expect(synth.noteOn).toHaveBeenLastCalledWith("D4","pointer");
 fireEvent.pointerCancel(c);expect(synth.noteOff).toHaveBeenLastCalledWith("D4","pointer");fireEvent.lostPointerCapture(c);expect(synth.noteOff.mock.calls.filter(c=>c[0]==="D4")).toHaveLength(1);
});

it("leaves modified Enter/Space shortcuts to the browser",()=>{
 setup();const button=screen.getByRole("button",{name:"Piano key C4"});button.focus();
 for(const modifier of ["ctrlKey","metaKey","altKey"]) expect(fireEvent.keyDown(button,{key:" ",code:"Space",[modifier]:true})).toBe(true);
 expect(synth.noteOn).not.toHaveBeenCalled();
});

it("keeps contact identity through power-off and only admits new contacts when enabled",()=>{
 const h=setup(),c=screen.getByTestId("key-C4"),d=screen.getByTestId("key-D4");
 contact("pointerdown",c,11);contact("pointerdown",d,22);
 vi.mocked(useIsSynthDisabled).mockReturnValue(true);h.rerender(<Keyboard synth={synth} octaveRange={{min:3,max:5}} extraKeys={0}/>);
 contact("pointerdown",c,33);expect(synth.noteOn).toHaveBeenCalledTimes(2);
 contact("pointerup",c,11);expect(synth.noteOff).toHaveBeenCalledExactlyOnceWith("C4","pointer");
 vi.mocked(useIsSynthDisabled).mockReturnValue(false);h.rerender(<Keyboard synth={synth} octaveRange={{min:3,max:5}} extraKeys={0}/>);
 contact("pointerup",d,22);expect(synth.noteOff).toHaveBeenLastCalledWith("D4","pointer");
 contact("pointerup",c,33);expect(synth.noteOff).toHaveBeenCalledTimes(2);
});
it("unmount retires shared pointer ownership once and ignores retained endings",()=>{
 const h=setup(),c=screen.getByTestId("key-C4");contact("pointerdown",c,11);contact("pointerdown",c,22);
 expect(synth.noteOn).toHaveBeenCalledExactlyOnceWith("C4","pointer");h.unmount();
 expect(synth.noteOff).toHaveBeenCalledExactlyOnceWith("C4","pointer");
 contact("pointerup",c,11);contact("pointercancel",c,22);expect(synth.noteOff).toHaveBeenCalledTimes(1);
});

it("retires only the contact captured on a key removed by a supported layout change",()=>{
 const h=setup(),c=screen.getByTestId("key-C4"),high=screen.getAllByTestId(/^key-/).slice(-1)[0];
 const highNote=high.getAttribute("data-note")!;contact("pointerdown",c,11);contact("pointerdown",high,22);
 h.rerender(<Keyboard synth={synth} octaveRange={{min:3,max:5}} extraKeys={0} view="tablet"/>);
 expect(high).not.toBeInTheDocument();expect(synth.noteOff).toHaveBeenCalledExactlyOnceWith(highNote,"pointer");
 contact("pointerup",c,11);expect(synth.noteOff).toHaveBeenLastCalledWith("C4","pointer");
});
