import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Wheel from "../Wheel";

beforeEach(() => vi.stubGlobal("PointerEvent", class extends MouseEvent {
  pointerId: number;
  constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; }
}));
afterEach(() => vi.unstubAllGlobals());

function setup(disabled = false) {
  const change = vi.fn(), release = vi.fn();
  const props = {value:50,min:0,max:100,onChange:change,onMouseUp:release,isDisabled:disabled,label:"Pitch"};
  const view = render(<Wheel {...props} />), wheel = screen.getByRole("slider");
  const capture = vi.fn(), relinquish = vi.fn();
  Object.assign(wheel, {setPointerCapture:capture,hasPointerCapture:()=>true,releasePointerCapture:relinquish});
  vi.spyOn(wheel,"getBoundingClientRect").mockReturnValue({top:0,height:100} as DOMRect);
  return {...view,wheel,change,release,capture,relinquish,props};
}
describe("wheel interaction",()=>{
  it.each(["pointerUp","pointerCancel","lostPointerCapture"] as const)("captures and ends exactly once on %s",ending=>{
    const h=setup();fireEvent.pointerDown(h.wheel,{clientY:25});
    expect(h.capture).toHaveBeenCalledTimes(1);expect(h.change).toHaveBeenLastCalledWith(75);
    fireEvent.pointerMove(h.wheel,{clientY:-40});expect(h.change).toHaveBeenLastCalledWith(100);
    fireEvent[ending](h.wheel);expect(h.release).toHaveBeenCalledTimes(1);fireEvent.lostPointerCapture(h.wheel);
    expect(h.release).toHaveBeenCalledTimes(1);
    h.change.mockClear();fireEvent.pointerMove(h.wheel,{clientY:90});expect(h.change).not.toHaveBeenCalled();
  });
  it("ignores pointer and keyboard input when disabled",()=>{
    const h=setup(true);fireEvent.pointerDown(h.wheel,{clientY:10});fireEvent.keyDown(h.wheel,{key:"ArrowUp"});
    expect(h.change).not.toHaveBeenCalled();expect(h.capture).not.toHaveBeenCalled();expect(h.wheel).toHaveAttribute("tabindex","-1");
  });
  it("ends a gesture on disable or unmount without duplicate centering",()=>{
    const h=setup();fireEvent.pointerDown(h.wheel,{clientY:10});h.rerender(<Wheel {...h.props} isDisabled />);
    expect(h.release).toHaveBeenCalledTimes(1);h.unmount();expect(h.release).toHaveBeenCalledTimes(1);
  });
  it("prevents arrow scrolling, honors steps and ends keyboard bends",()=>{
    const h=setup();expect(fireEvent.keyDown(h.wheel,{key:"ArrowUp",shiftKey:true})).toBe(false);
    expect(h.change).toHaveBeenLastCalledWith(60);fireEvent.keyUp(h.wheel,{key:"ArrowUp"});expect(h.release).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(h.wheel,{key:"Home"});expect(h.change).toHaveBeenLastCalledWith(0);
    fireEvent.blur(h.wheel);expect(h.release).toHaveBeenCalledTimes(2);
  });
});
