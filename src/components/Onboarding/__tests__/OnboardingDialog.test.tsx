import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { OnboardingTooltip } from "../components/OnboardingTooltip";
import Onboarding from "../Onboarding";
import { useOnboarding } from "../hooks/useOnboarding";
import { useIsMobile } from "@/hooks/useMediaQuery";
vi.mock("../hooks/useOnboarding");
vi.mock("@/hooks/useMediaQuery",()=>({useIsMobile:vi.fn(()=>false)}));
function DialogFixture({closed=vi.fn(),last=false,step=0,first=true,position={top:"0px",left:"0px",width:"1px",height:"1px"}}) {
 const [open,setOpen]=useState(true);
 const close=()=>{closed();setOpen(false);};
 return open?<OnboardingTooltip step={{id:"test",title:step?"Next step":"Welcome",description:"Tour description",position:last?"top":"bottom"}} tooltipPosition={position} currentStep={step} totalSteps={2} isFirstStep={first} isLastStep={last} isOnboardingEnabled onSkip={close} onComplete={close} onNext={vi.fn()} onPrevious={vi.fn()} onGoToStep={vi.fn()} onToggleOnboarding={vi.fn()}/>:null;
}
afterEach(()=>{vi.mocked(useIsMobile).mockReturnValue(false);});
it("has dialog name/description, focuses its heading, traps Tab and restores the opener on Escape",async()=>{
 const opener=document.createElement("button");opener.textContent="Open tour";document.body.append(opener);opener.focus();
 const closed=vi.fn();render(<DialogFixture closed={closed}/>);
 const dialog=await screen.findByRole("dialog",{name:"Welcome"});expect(dialog).toHaveAccessibleDescription("Tour description");
 await waitFor(()=>expect(screen.getByRole("heading",{name:"Welcome"})).toHaveFocus());
 const user=userEvent.setup();for(let i=0;i<8;i++){await user.tab();expect(dialog).toContainElement(document.activeElement as HTMLElement);}
 await user.keyboard("{Escape}");expect(closed).toHaveBeenCalledTimes(1);await waitFor(()=>expect(opener).toHaveFocus());opener.remove();
});
it.each([false,true])("completes synchronously from the gesture (last step %s), without a timer",async last=>{
 const closed=vi.fn();render(<DialogFixture closed={closed} last={last}/>);
 fireEvent.click(screen.getByRole("button",{name:last?"Get Started":"Skip onboarding"}));expect(closed).toHaveBeenCalledTimes(1);
});
it("does not mount a dialog or complete onboarding on unsupported widths",()=>{
 vi.mocked(useIsMobile).mockReturnValue(true);const close=vi.fn();
 vi.mocked(useOnboarding).mockReturnValue({isVisible:true,currentStep:0,isOnboardingEnabled:true,toggleOnboarding:vi.fn(),nextStep:vi.fn(),previousStep:vi.fn(),closeOnboarding:close,goToStep:vi.fn(),resetOnboarding:vi.fn(),hasCompletedOnboarding:false});
 act(()=>{render(<Onboarding/>);});expect(screen.queryByRole("dialog")).toBeNull();expect(close).not.toHaveBeenCalled();
});

it("restores the focusable power label when startup had no explicit opener",async()=>{
 const label=document.createElement("label"),input=document.createElement("input");label.tabIndex=0;input.dataset.testid="power-button";label.append(input);document.body.append(label);
 if (document.activeElement instanceof HTMLElement) document.activeElement.blur();render(<DialogFixture/>);
 fireEvent.click(screen.getByRole("button",{name:"Skip onboarding"}));await waitFor(()=>expect(label).toHaveFocus());label.remove();
});

it("focuses the new step heading after navigation without moving focus on ordinary rerenders",async()=>{
 const h=render(<DialogFixture/>);const next=screen.getByRole("button",{name:"Next"});next.focus();
 h.rerender(<DialogFixture step={1}/>);expect(screen.getByRole("heading",{name:"Next step"})).toHaveFocus();
 next.focus();h.rerender(<DialogFixture step={1}/>);expect(next).toHaveFocus();
});

it("uses viewport-relative percentage coordinates for the final unanchored step",async()=>{
 const rect=vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue({top:0,left:0,width:350,height:240} as DOMRect);
 try{render(<DialogFixture last first={false} position={{top:"50%",left:"50%",width:"1px",height:"1px"}}/>);
  const dialog=screen.getByRole("dialog");
  await waitFor(()=>expect(parseFloat(dialog.style.left)).toBeCloseTo(window.innerWidth/2+0.5-175));
  expect(parseFloat(dialog.style.top)).toBeCloseTo(window.innerHeight/2-240-12);
 }finally{rect.mockRestore();}
});
it("places primary navigation before progress buttons in keyboard order",async()=>{
 render(<DialogFixture/>);const user=userEvent.setup();
 await waitFor(()=>expect(screen.getByRole("heading")).toHaveFocus());
 await user.tab();expect(screen.getByRole("button",{name:"Next"})).toHaveFocus();
 await user.tab();expect(screen.getByRole("button",{name:"Go to step 1"})).toHaveFocus();
});
