import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/Toast/ToastProvider";
import { MidiStatus } from "../components/MidiStatus";
const base={permissionState:"granted" as const,error:null,isRetrying:false,connectedInputs:2,resetMidiState:vi.fn()};
const view=(props: React.ComponentProps<typeof MidiStatus>)=><ToastProvider><MidiStatus {...props}/></ToastProvider>;
it("keeps initial connected and zero-device status quiet and preserves connectivity changes",()=>{
 const h=render(view(base));expect(screen.queryByRole("listitem")).toBeNull();
 h.rerender(view({...base,connectedInputs:0}));
 expect(screen.getByRole("listitem",{name:"MIDI"})).toHaveTextContent("disconnected");
 h.unmount();
 const fresh=render(view({...base,connectedInputs:0}));
 expect(screen.queryByRole("listitem")).toBeNull();
 fresh.rerender(view({...base,connectedInputs:1}));
 expect(screen.getByRole("listitem",{name:"MIDI"})).toHaveTextContent("1 input(s) connected");
});
it("keeps retry focused through pending, error and success and ignores duplicate pending attempts",()=>{
 const retry=vi.fn(),h=render(view({...base,error:"Access denied",resetMidiState:retry}));
 fireEvent.click(screen.getByRole("button",{name:"Open MIDI access details"}));
 const dialog=screen.getByRole("dialog",{name:"MIDI access"});
 const button=screen.getByRole("button",{name:"Retry MIDI access"});button.focus();fireEvent.click(button);expect(retry).toHaveBeenCalledTimes(1);
 h.rerender(view({...base,permissionState:"unknown",resetMidiState:retry}));
 expect(button).toHaveAttribute("aria-disabled","true");fireEvent.click(button);expect(retry).toHaveBeenCalledTimes(1);
 h.rerender(view({...base,isRetrying:true,resetMidiState:retry}));
 expect(dialog).toHaveTextContent("Connecting");expect(button).toHaveFocus();expect(button).toHaveAttribute("aria-disabled","true");
 fireEvent.click(button);expect(retry).toHaveBeenCalledTimes(1);
 h.rerender(view({...base,error:"Retry failed",resetMidiState:retry}));
 expect(dialog).toHaveTextContent("Retry failed");expect(button).toHaveFocus();
 h.rerender(view({...base,resetMidiState:retry}));
 expect(button).toHaveFocus();expect(button).toHaveAttribute("aria-disabled","false");
 expect(within(dialog).getByRole("status")).not.toContainElement(button);
});


afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
it.each([false,true])("unsupported Web MIDI stays silent before and after presentation deferral (paused %s)",paused=>{
 vi.useFakeTimers();vi.spyOn(document,"hasFocus").mockReturnValue(true);
 const props={...base,permissionState:"unsupported" as const,connectedInputs:0};
 const h=render(<ToastProvider presentationPaused={paused}><MidiStatus {...props}/></ToastProvider>);
 act(()=>{vi.advanceTimersByTime(1000);});
 expect(screen.queryByRole("listitem")).toBeNull();
 expect(screen.queryByText(/MIDI is not supported/i)).toBeNull();
 expect(document.querySelector('[data-radix-toast-announce]')).toBeNull();
 h.rerender(<ToastProvider><MidiStatus {...props}/></ToastProvider>);
 expect(screen.queryByRole("button",{name:/Notifications/})).toBeNull();
 expect(screen.queryByRole("listitem")).toBeNull();
 expect(screen.queryByRole("button",{name:"Open MIDI details"})).toBeNull();
 act(()=>{vi.advanceTimersByTime(10000);});
 expect(screen.queryByRole("button",{name:/Notifications/})).toBeNull();
 expect(document.body).not.toHaveTextContent(/not supported|Connecting to MIDI|MIDI access needs attention/);
});
it("unsupported capability clears stale access feedback rather than offering an unusable retry",()=>{
 const h=render(view({...base,permissionState:"prompt",error:"Failed to connect to MIDI devices"}));
 expect(screen.getByRole("listitem",{name:"MIDI access"})).toBeInTheDocument();
 h.rerender(view({...base,permissionState:"unsupported",error:null,isRetrying:true}));
 expect(screen.queryByRole("listitem")).toBeNull();
 expect(screen.queryByRole("button",{name:/Notifications/})).toBeNull();
});
it.each([
 {permissionState:"denied" as const,error:"MIDI access was denied"},
 {permissionState:"prompt" as const,error:"Failed to connect to MIDI devices"},
])("keeps actionable $permissionState errors visible with Retry",props=>{
 const retry=vi.fn();render(view({...base,...props,resetMidiState:retry}));
 expect(screen.getByRole("listitem",{name:"MIDI access"})).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Notifications (1)"})).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Open MIDI access details"}));
 expect(screen.getByRole("dialog",{name:"MIDI access"})).toHaveTextContent(props.error);
 fireEvent.click(screen.getByRole("button",{name:"Retry MIDI access"}));expect(retry).toHaveBeenCalledTimes(1);
});
