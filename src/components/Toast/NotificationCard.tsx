import { useEffect, useMemo, useRef, useState } from "react";
import { Root, Title, Description, Close } from "@radix-ui/react-toast";
import { Cable, Link2, Download, WifiOff, CircleAlert, CheckCircle2, Info } from "lucide-react";
import type { ToastOptions } from "./hooks/useToast";
import { cn } from "@/utils";
import styles from "./Toast.module.css";

type Props = {
  id: string; options: ToastOptions; signature: string; retired: boolean; dialogOpen: boolean;
  onPresented: (id: string) => void; onDismiss: (id: string) => void;
  onExpire: (id: string) => void; onRetiredBlur: (id: string) => void; onOpenDetails: (id: string, opener: HTMLButtonElement) => void;
};
export function NotificationCard({ id, options, signature, retired, dialogOpen, onPresented, onDismiss, onExpire, onRetiredBlur, onOpenDetails }: Props) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [windowActive, setWindowActive] = useState(() => document.hasFocus());
  const [pageVisible, setPageVisible] = useState(() => document.visibilityState !== "hidden");
  const [inView, setInView] = useState(() => typeof IntersectionObserver === "undefined");
  const [announcement, setAnnouncement] = useState("");
  const prior = useRef(signature);
  const [element, setElement] = useState<HTMLLIElement | null>(null);
  const remaining = useRef(5000);
  const important = options.persistent ?? options.variant === "error";
  const summary = Array.isArray(options.description) ? options.description[0] : options.description;
  const details = useMemo(() => [...(Array.isArray(options.description) ? options.description.slice(1) : []), ...(options.details ?? [])], [options.description, options.details]);
  const Icon = id.startsWith("midi") ? Cable : id === "shared-link" ? Link2 : id === "app-update" ? Download : id.startsWith("offline") ? WifiOff : options.variant === "error" ? CircleAlert : options.variant === "success" ? CheckCircle2 : Info;
  useEffect(() => { onPresented(id); }, [id, onPresented]);
  useEffect(() => {
    if (important && !dialogOpen && !document.activeElement?.closest("[data-notification-id]")) element?.scrollIntoView?.({ block: "nearest" });
  }, [important, element, dialogOpen]);
  useEffect(() => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting && entry.intersectionRatio > 0), {
      root: element.closest("[data-notification-viewport]"),
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  useEffect(() => {
    const blur = () => setWindowActive(false), focus = () => setWindowActive(true);
    window.addEventListener("blur", blur); window.addEventListener("focus", focus);
    const visibility = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", visibility);
    return () => { window.removeEventListener("blur", blur); window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  useEffect(() => {
    remaining.current = 5000;
    if (prior.current !== signature) {
      prior.current = signature;
      setAnnouncement([options.title, summary, ...details].filter(Boolean).join(". "));
    }
  }, [signature, options.title, summary, details]);
  // All cards expire after five visible seconds; retention belongs to the provider.
  // Hover/focus and offscreen/background presentation do not consume that budget.
  useEffect(() => {
    if (retired || dialogOpen || hovered || focused || !windowActive || !pageVisible || !inView) return;
    const started = performance.now();
    const timer = window.setTimeout(() => onExpire(id), remaining.current);
    return () => { window.clearTimeout(timer); remaining.current = Math.max(0, remaining.current - (performance.now() - started)); };
  }, [id, signature, retired, dialogOpen, hovered, focused, windowActive, pageVisible, inView, onExpire]);
  return <Root ref={setElement} open duration={Infinity} type={options.variant === "error" && (id === "audio-context" || id === "engine") ? "foreground" : "background"}
    data-notification-id={id} aria-label={options.title} style={{ touchAction: "pan-y" }} className={cn(styles.toast, styles[options.variant ?? "info"])}
    onOpenChange={open => { if (!open) onDismiss(id); }} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) { setFocused(false); if (retired) onRetiredBlur(id); }
    }}>
    <button type="button" className={styles.openCard} data-notification-open={id} aria-label={`Open ${options.title} details`}
      onClick={event => onOpenDetails(id, event.currentTarget)}>
      <Icon size={20} aria-hidden="true" focusable="false" />
      <span className={styles.copy}>
        <Title asChild><span className={styles.title}>{options.title}</span></Title>
        <Description asChild><span className={styles.description}>{summary || "View notification details"}</span></Description>
      </span>
    </button>
    <span role="status" aria-atomic="true" className="sr-only">{dialogOpen ? "" : announcement}</span>
    <Close className={styles.close} aria-label={`Dismiss ${options.title}`}>×</Close>
  </Root>;
}
