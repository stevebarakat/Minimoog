import { X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import type { OnboardingStep, TooltipPosition } from "../types";
import { OnboardingNavigation } from "./OnboardingNavigation";
import styles from "../Onboarding.module.css";
import { useLayoutEffect, useRef, useState } from "react";
import { useToastModalPause } from "@/components/Toast/hooks/useToast";

type OnboardingTooltipProps = {
  step: OnboardingStep;
  tooltipPosition: TooltipPosition;
  currentStep: number;
  totalSteps: number;
  isFirstStep: boolean;
  isLastStep: boolean;
  isOnboardingEnabled: boolean;
  onSkip: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onComplete: () => void;
  onGoToStep: (step: number) => void;
  onToggleOnboarding: () => void;
};

export function OnboardingTooltip(props: OnboardingTooltipProps) {
  const { step, tooltipPosition, currentStep, totalSteps, isFirstStep, isLastStep, isOnboardingEnabled, onSkip, onPrevious, onNext, onComplete, onGoToStep, onToggleOnboarding } = props;
  const opener = useRef(document.activeElement);
  const primaryAction = useRef<HTMLButtonElement>(null);
  const pauseNotifications = useToastModalPause();
  useLayoutEffect(() => {
    pauseNotifications?.(true);
    return () => pauseNotifications?.(false);
  }, [pauseNotifications]);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ top: 20, left: 20 });
  useLayoutEffect(() => {
    const rect = content?.getBoundingClientRect();
    if (!rect) return;
    const pixels = (value: string, extent: number) => parseFloat(value) * (value.trim().endsWith("%") ? extent / 100 : 1);
    const anchorTop = pixels(tooltipPosition.top, window.innerHeight), anchorLeft = pixels(tooltipPosition.left, window.innerWidth);
    const anchorWidth = pixels(tooltipPosition.width, window.innerWidth), anchorHeight = pixels(tooltipPosition.height, window.innerHeight);
    const preferredTop = isFirstStep ? (window.innerHeight - rect.height) / 2 : step.position === "top" ? anchorTop - rect.height - 12 : anchorTop + anchorHeight + 12;
    const preferredLeft = isFirstStep ? (window.innerWidth - rect.width) / 2 : anchorLeft + anchorWidth / 2 - rect.width / 2;
    setPosition({
      top: Math.max(10, Math.min(preferredTop, window.innerHeight - rect.height - 10)),
      left: Math.max(10, Math.min(preferredLeft, window.innerWidth - rect.width - 10)),
    });
  }, [content, tooltipPosition, isFirstStep, currentStep, step.position]);

  useLayoutEffect(() => { primaryAction.current?.focus(); }, [currentStep]);

  return <Dialog.Root open onOpenChange={open => { if (!open) onSkip(); }}>
    <Dialog.Portal>
      <Dialog.Content ref={setContent} className={styles.tooltip} style={{ position: "fixed", ...position }}
        onOpenAutoFocus={event => { event.preventDefault(); primaryAction.current?.focus(); }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          const previous = opener.current;
          if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected && !previous.matches(":disabled")) previous.focus();
          else if (!window.matchMedia("(max-width: 760px)").matches) document.querySelector('[data-testid="power-button"]')?.closest('label')?.focus();
        }}
        onPointerDownOutside={event => event.preventDefault()}
        onInteractOutside={event => event.preventDefault()}>
        <button type="button" className={styles.closeButton} onClick={onSkip} aria-label="Skip onboarding"><X width={24} height={24} /></button>
        <div className={styles.content}>
          <Dialog.Title asChild><h3 className={styles.title}>{step.title}</h3></Dialog.Title>
          <Dialog.Description asChild><p className={styles.description}>{step.description}</p></Dialog.Description>
          <OnboardingNavigation primaryActionRef={primaryAction} totalSteps={totalSteps} currentStep={currentStep} isFirstStep={isFirstStep} isLastStep={isLastStep} isOnboardingEnabled={isOnboardingEnabled} onPrevious={onPrevious} onNext={onNext} onComplete={onComplete} onGoToStep={onGoToStep} onToggleOnboarding={onToggleOnboarding} />
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
