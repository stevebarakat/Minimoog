import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MidiStatus } from "../components/MidiStatus";
const base={permissionState:"granted" as const,error:null,isRetrying:false,connectedInputs:2,resetMidiState:vi.fn()};
it("reports connected, disconnected and unsupported MIDI without a retry until an error",()=>{
  const h=render(<MidiStatus {...base}/>);expect(screen.getByRole("status")).toHaveTextContent("2 input(s)");
  h.rerender(<MidiStatus {...base} connectedInputs={0}/>);expect(screen.getByRole("status")).toHaveTextContent("0 input(s)");
  h.rerender(<MidiStatus {...base} permissionState="unsupported"/>);expect(screen.getByRole("status")).toHaveTextContent("not supported");expect(screen.queryByRole("button")).toBeNull();
});
it("keeps retry focused through pending, error and success and ignores duplicate pending attempts",()=>{
  const retry=vi.fn(),h=render(<MidiStatus {...base} error="Access denied" resetMidiState={retry}/>);
  const button=screen.getByRole("button",{name:"Retry MIDI access"});button.focus();fireEvent.click(button);expect(retry).toHaveBeenCalledTimes(1);
  h.rerender(<MidiStatus {...base} isRetrying resetMidiState={retry}/>);
  expect(screen.getByRole("status")).toHaveTextContent("Connecting");expect(button).toHaveFocus();expect(button).toHaveAttribute("aria-disabled","true");
  fireEvent.click(button);expect(retry).toHaveBeenCalledTimes(1);
  h.rerender(<MidiStatus {...base} error="Retry failed" resetMidiState={retry}/>);expect(button).toHaveFocus();expect(screen.getByRole("status")).toHaveTextContent("Retry failed");
  h.rerender(<MidiStatus {...base} resetMidiState={retry}/>);expect(button).toHaveFocus();expect(button).toHaveAttribute("aria-disabled","false");
  expect(screen.getByRole("status")).not.toContainElement(button);
});
