import { StrictMode, useLayoutEffect } from "react";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToastProvider } from "../ToastProvider";
import { useToast, type ToastContextValue } from "../hooks/useToast";
import { useSynthStore } from "@/store/synthStore";
import { createMockStore } from "@/test/testHelpers";
import { useOnboarding } from "@/components/Onboarding/hooks/useOnboarding";

let api: ToastContextValue | undefined;
function Controls() { api = useToast(); return <button>Instrument focus</button>; }
function controls() { if (!api) throw Error("Missing Toast provider"); return api; }
const view = () => <ToastProvider><Controls/></ToastProvider>;
const card = (name: string) => { const node = [...document.querySelectorAll<HTMLElement>("[data-notification-id]")].find(node => node.getAttribute("aria-label") === name); if (!node) throw Error("Missing card: " + name); return node; };
const openDetails = (name: string) => { fireEvent.click(screen.getByRole("button", { name: `Open ${name} details` })); return screen.getByRole("dialog", { name }); };
const closeDetails = (name: string) => { fireEvent.click(screen.getByRole("button", { name: `Close ${name} details` })); tick(0); };
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(document, "hasFocus").mockReturnValue(true); api = undefined; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("deduplicates topics without stealing musical focus or restarting expiry", () => {
  render(view()); const instrument = screen.getByText("Instrument focus"); instrument.focus();
  expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
  act(() => controls().showToast({ id: "ready", title: "Ready", variant: "success" }));
  tick(2000);
  act(() => controls().showToast({ title: "Ready", variant: "success", id: "ready" }));
  expect(screen.getAllByRole("listitem", { name: "Ready" })).toHaveLength(1);
  expect(instrument).toHaveFocus();
  tick(3100); expect(screen.queryByRole("listitem")).toBeNull(); expect(instrument).toHaveFocus();
  expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
});
it("defers routine messages during held notes but shows actionable errors immediately", () => {
  const state = createMockStore({ activeKeys: "C4" });
  vi.mocked(useSynthStore).mockImplementation(selector => typeof selector === "function" ? selector(state) : state);
  const h = render(view());
  act(() => { controls().showToast({ id: "routine", title: "Offline ready" }); controls().showToast({ id: "error", title: "Audio error", variant: "error" }); });
  expect(screen.queryByRole("listitem", { name: "Offline ready" })).toBeNull();
  expect(card("Audio error")).toBeInTheDocument(); tick(10000); expect(screen.queryByRole("listitem", { name: "Audio error" })).toBeNull();
  expect(screen.getByRole("button", { name: "Notifications (2)" })).toBeInTheDocument();
  state.activeKeys = null; h.rerender(view()); expect(card("Offline ready")).toBeInTheDocument();
  tick(5100); expect(screen.queryByRole("listitem", { name: "Offline ready" })).toBeNull();
});
it("retains shared-patch information and the latest recovery action after automatic dismissal", () => {
  render(view()); const original = vi.fn(), latest = vi.fn();
  act(() => controls().showToast({ id: "shared", title: "Shared patch", details: ["Original patch; edits saved separately."], retain: true, action: { label: "Open without this link", onClick: original } }));
  tick(5100); expect(screen.queryByRole("listitem")).toBeNull();
  act(() => controls().showToast({ id: "shared", title: "Shared patch", details: ["Original patch; edits saved separately."], retain: true, action: { label: "Open without this link", onClick: latest } }));
  expect(screen.queryByRole("listitem")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Notifications (1)" }));
  openDetails("Shared patch");
  expect(screen.getByText("Original patch; edits saved separately.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Open without this link" }));
  expect(latest).toHaveBeenCalledTimes(1); expect(original).not.toHaveBeenCalled();
});
it("pauses expiry during hover, keyboard focus and window blur", () => {
  render(view()); act(() => controls().showToast({ title: "Saved", details: ["Details text"] }));
  tick(1000); fireEvent.pointerEnter(card("Saved")); tick(5000); expect(card("Saved")).toBeInTheDocument();
  fireEvent.pointerLeave(card("Saved")); openDetails("Saved");
  tick(5000); expect(card("Saved")).toBeInTheDocument();
  closeDetails("Saved");
  act(() => screen.getByRole("button", { name: "Dismiss Saved" }).focus()); tick(5000); expect(card("Saved")).toBeInTheDocument();
  act(() => screen.getByText("Instrument focus").focus()); fireEvent.blur(window); tick(5000); expect(card("Saved")).toBeInTheDocument();
  fireEvent.focus(window); tick(4100); expect(screen.queryByRole("listitem")).toBeNull();
});
it("keeps action focus through retry updates and prevents pending or retired callbacks", () => {
  render(view()); const retry = vi.fn();
  const publish = (pending: boolean, error = true) => controls().showToast({ id: "midi", title: "MIDI", description: pending ? "Connecting" : error ? "Denied" : "Connected", variant: error ? "error" : "success", persistent: error, retain: error, action: { label: "Retry MIDI access", onClick: retry, pending } });
  act(() => publish(false)); const dialog = openDetails("MIDI"); const button = screen.getByRole("button", { name: "Retry MIDI access" });
  act(() => button.focus()); act(() => publish(true)); expect(button).toHaveFocus(); expect(button).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(button); expect(retry).not.toHaveBeenCalled();
  expect(within(dialog).getByRole("status")).toHaveTextContent("Connecting"); expect(within(dialog).getByRole("status")).not.toContainElement(button);
  act(() => publish(false, false)); tick(5000); expect(button).toHaveFocus(); expect(button).toBeInTheDocument();
  act(() => controls().removeToast("midi")); fireEvent.click(button); expect(retry).not.toHaveBeenCalled();
  closeDetails("MIDI"); expect(screen.queryByRole("listitem")).toBeNull();
});
it("dismisses persistent errors without resolving them and restores explicit action focus", () => {
  render(view()); const retry = vi.fn();
  act(() => controls().showToast({ id: "failure", title: "Failure", variant: "error", action: { label: "Retry", onClick: retry } }));
  act(() => screen.getByRole("button", { name: "Dismiss Failure" }).focus());
  fireEvent.click(screen.getByRole("button", { name: "Dismiss Failure" }));
  expect(screen.getByRole("button", { name: "Notifications (1)" })).toHaveFocus(); expect(retry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Notifications (1)" })); expect(card("Failure")).toBeInTheDocument();
});
it("defers the actual modal presentation, including errors, without losing actions", () => {
  render(<StrictMode>{view()}</StrictMode>);
  act(() => { controls().setPresentationPaused(true); controls().showToast({ title: "Update", persistent: true }); });
  expect(screen.queryByRole("listitem")).toBeNull(); expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
  act(() => controls().setPresentationPaused(false)); expect(card("Update")).toBeInTheDocument();
});
it("keeps legacy multi-line feedback in a user-opened named dialog", () => {
  render(view());
  act(() => controls().showToast({ title: "Microphone Error", description: ["Microphone access needs attention.", "Check site permissions.", "Enable External Input to try again."], details: ["Microphone access needs attention."], variant: "error" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Check site permissions.")).toBeNull();
  const dialog = openDetails("Microphone Error");
  expect(dialog).toHaveAccessibleDescription("Microphone access needs attention. Check site permissions. Enable External Input to try again.");
  expect(within(dialog).getByText("Check site permissions.")).toBeVisible();
  closeDetails("Microphone Error");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss Microphone Error" }));
  fireEvent.click(screen.getByRole("button", { name: "Notifications (1)" }));
  expect(card("Microphone Error")).toBeInTheDocument();
  act(() => controls().showToast({ title: "Microphone Error", description: ["Microphone access needs attention."], variant: "error" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("shows an icon-only bell and count, and returns focus outside when the final transient card is dismissed", () => {
  render(view()); const instrument = screen.getByText("Instrument focus"); instrument.focus();
  act(() => controls().showToast({ title: "Saved", variant: "success" }));
  const bell = screen.getByRole("button", { name: "Notifications (1)" });
  expect(bell).toHaveTextContent(/^1$/);
  expect(bell.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  act(() => screen.getByRole("button", { name: "Dismiss Saved" }).focus());
  fireEvent.click(screen.getByRole("button", { name: "Dismiss Saved" }));
  expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
  expect(instrument).toHaveFocus();
  act(() => controls().showToast({ title: "Saved again", variant: "success" }));
  act(() => screen.getByRole("button", { name: "Notifications (1)" }).focus());
  tick(5100);
  expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
  expect(instrument).toHaveFocus();
});
it("announces changed error details even when the compact summary is unchanged", () => {
  render(view());
  act(() => controls().showToast({ id: "midi", title: "MIDI", description: "Access needs attention.", details: ["Permission denied."], variant: "error" }));
  const original = card("MIDI");
  act(() => controls().showToast({ id: "midi", title: "MIDI", description: "Access needs attention.", details: ["Device unavailable."], variant: "error" }));
  expect(card("MIDI")).toBe(original);
  expect(within(original).getByRole("status")).toHaveTextContent("Device unavailable.");
});
it("preserves a fresh action when a transient message is closed and replaced in one batch", () => {
  render(view()); const first = vi.fn(), latest = vi.fn();
  act(() => controls().showToast({ id: "task", title: "Task started", action: { label: "Act", onClick: first }, retain: false }));
  act(() => {
    controls().closeToast("task");
    controls().showToast({ id: "task", title: "Task failed", action: { label: "Act", onClick: latest }, variant: "error" });
  });
  openDetails("Task failed"); fireEvent.click(screen.getByRole("button", { name: "Act" }));
  expect(latest).toHaveBeenCalledTimes(1); expect(first).not.toHaveBeenCalled();
});
it("expires errors, recovery and updates after five seconds but keeps their actions behind the bell", () => {
  render(view()); const update = vi.fn(), recover = vi.fn();
  act(() => {
    controls().showToast({ id: "error", title: "Error", variant: "error" });
    controls().showToast({ id: "update", title: "Update", persistent: true, action: { label: "Update and reload", onClick: update } });
    controls().showToast({ id: "recover", title: "Recovery", retain: true, action: { label: "Recover", onClick: recover } });
    controls().showToast({ id: "success", title: "Saved", variant: "success" });
  });
  tick(4999); expect(screen.getAllByRole("listitem")).toHaveLength(4);
  tick(1); expect(screen.queryByRole("listitem")).toBeNull();
  expect(update).not.toHaveBeenCalled(); expect(recover).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Notifications (3)" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  expect(screen.queryByRole("listitem", { name: "Saved" })).toBeNull();
  openDetails("Recovery"); fireEvent.click(screen.getByRole("button", { name: "Recover" })); expect(recover).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
  closeDetails("Recovery"); act(() => screen.getByText("Instrument focus").focus());
  tick(5000); expect(screen.queryByRole("listitem")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Notifications (3)" }));
  openDetails("Update"); fireEvent.click(screen.getByRole("button", { name: "Update and reload" })); expect(update).toHaveBeenCalledTimes(1);
});
it("only consumes visible time, preserving the remainder while offscreen or in a hidden tab", () => {
  let intersection: ((visible: boolean) => void) | undefined;
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) {
      intersection = visible => callback([{ isIntersecting: visible, intersectionRatio: visible ? 1 : 0 }]);
    }
    observe() {} disconnect = disconnect;
  });
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const view = render(<ToastProvider><Controls/></ToastProvider>);
  act(() => controls().showToast({ title: "Visible time" }));
  tick(10000); expect(card("Visible time")).toBeInTheDocument();
  act(() => intersection?.(true)); tick(2000);
  act(() => intersection?.(false)); tick(10000);
  act(() => intersection?.(true));
  visibility.mockReturnValue("hidden"); fireEvent(document, new Event("visibilitychange")); tick(10000);
  visibility.mockReturnValue("visible"); fireEvent(document, new Event("visibilitychange"));
  tick(2999); expect(card("Visible time")).toBeInTheDocument();
  tick(1); expect(screen.queryByRole("listitem")).toBeNull();
  view.unmount(); expect(disconnect).toHaveBeenCalled();
});
it("queues early layout-effect events before the dialog mounts and starts expiry only after onboarding dismissal", () => {
  const action = vi.fn();
  const observe = vi.fn();
  let intersect: (() => void) | undefined;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) { intersect = () => callback([{ isIntersecting: true, intersectionRatio: 1 }]); }
    observe = observe; disconnect() {}
  });
  function EarlyEvent() {
    const { showToast } = useToast();
    useLayoutEffect(() => { showToast({ id: "recovery", title: "Queued recovery", retain: true, action: { label: "Recover", onClick: action } }); }, [showToast]);
    return null;
  }
  const content = (paused: boolean) => <StrictMode><ToastProvider presentationPaused={paused}><EarlyEvent/></ToastProvider></StrictMode>;
  const view = render(content(true));
  expect(screen.queryByRole("listitem")).toBeNull(); expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
  tick(10000); expect(screen.queryByRole("listitem")).toBeNull(); expect(action).not.toHaveBeenCalled();
  expect(observe).not.toHaveBeenCalled();
  view.rerender(content(false)); expect(card("Queued recovery")).toBeInTheDocument();
  expect(observe).toHaveBeenCalledWith(card("Queued recovery"));
  act(() => intersect?.());
  tick(4999); expect(card("Queued recovery")).toBeInTheDocument();
  tick(1); expect(screen.queryByRole("listitem")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Notifications (1)" }));
  openDetails("Queued recovery"); fireEvent.click(screen.getByRole("button", { name: "Recover" })); expect(action).toHaveBeenCalledTimes(1);
});
it.each([true, false])("decides initial onboarding from the preference before any delayed startup (enabled %s)", enabled => {
  const state = createMockStore({ options: { welcomeTour: enabled, tooltips: false, magnifyKnobs: false, onboardingVisible: false } });
  vi.mocked(useSynthStore).mockImplementation(selector => typeof selector === "function" ? selector(state) : state);
  const completed = vi.fn(); window.addEventListener("onboarding-completed", completed);
  try {
    const hook = renderHook(() => useOnboarding());
    expect(hook.result.current.isVisible).toBe(enabled);
    if (enabled) { act(() => hook.result.current.closeOnboarding()); expect(completed).toHaveBeenCalledTimes(1); }
    tick(1000); expect(hook.result.current.isVisible).toBe(false);
  } finally { window.removeEventListener("onboarding-completed", completed); }
});
it("opens full details only from the card, closes on Escape and restores card focus", () => {
  render(view()); const action = vi.fn();
  act(() => controls().showToast({ id: "midi", title: "MIDI", description: "Access needs attention.", details: ["Full permission instructions."], variant: "error", action: { label: "Retry", onClick: action } }));
  const root = card("MIDI");
  expect(within(root).getAllByRole("button")).toHaveLength(2);
  expect(within(root).queryByRole("button", { name: "Retry" })).toBeNull();
  expect(within(root).queryByRole("button", { name: "Details" })).toBeNull();
  expect(root.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  const opener = screen.getByRole("button", { name: "Open MIDI details" }); opener.focus();
  const dialog = openDetails("MIDI");
  expect(dialog).toHaveAccessibleDescription("Access needs attention. Full permission instructions.");
  expect(action).not.toHaveBeenCalled();
  fireEvent.keyDown(document, { key: "Escape" }); tick(0);
  expect(screen.queryByRole("dialog")).toBeNull(); expect(opener).toHaveFocus();
  act(() => controls().showToast({ id: "midi", title: "MIDI", description: "Changed error", variant: "error" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss MIDI" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("pauses the existing visible-time budget and queues new cards while details are open", () => {
  render(view());
  act(() => controls().showToast({ title: "Saved", description: "Patch saved." })); tick(2000);
  openDetails("Saved");
  act(() => controls().showToast({ title: "Another message" }));
  tick(20000); expect(card("Saved")).toBeInTheDocument();
  expect(document.querySelector('[aria-label="Another message"][data-notification-id]')).toBeNull();
  closeDetails("Saved"); act(() => screen.getByText("Instrument focus").focus());
  expect(card("Another message")).toBeInTheDocument();
  tick(2999); expect(card("Saved")).toBeInTheDocument();
  tick(1); expect(document.querySelector('[aria-label="Saved"][data-notification-id]')).toBeNull();
  tick(2000); expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
});
it("retires a dialog action safely and restores outside focus when its source is removed", () => {
  render(view()); const instrument = screen.getByText("Instrument focus"); instrument.focus(); const action = vi.fn();
  act(() => controls().showToast({ id: "source", title: "Source", variant: "error", action: { label: "Act", onClick: action } }));
  openDetails("Source"); const button = screen.getByRole("button", { name: "Act" }); button.focus();
  act(() => controls().removeToast("source"));
  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("dialog")).toHaveTextContent("no longer active");
  fireEvent.click(button); expect(action).not.toHaveBeenCalled();
  closeDetails("Source"); expect(instrument).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
  act(() => controls().showToast({ id: "source", title: "Source", variant: "error" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
