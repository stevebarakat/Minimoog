import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import Keyboard from "../Keyboard";
import { useIsSynthDisabled } from "@/store/selectors";
vi.mock("@/store/selectors",()=>({useIsSynthDisabled:vi.fn(()=>false)}));
const synth={triggerAttack:vi.fn(),triggerRelease:vi.fn(),noteOn:vi.fn<(note: string, source: string) => null>(()=>null),noteOff:vi.fn<(note: string, source: string) => null>(()=>null)};
beforeEach(()=>{vi.clearAllMocks();vi.mocked(useIsSynthDisabled).mockReturnValue(false);});
function setup(){return render(<Keyboard synth={synth} octaveRange={{min:3,max:5}} extraKeys={0}/>);}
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
