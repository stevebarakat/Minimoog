import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { Bell } from "lucide-react";
import { Provider, Viewport } from "@radix-ui/react-toast";
import { useSynthStore } from "@/store/synthStore";
import { ToastContext, type ToastOptions } from "./hooks/useToast";
import { NotificationCard } from "./NotificationCard";
import { NotificationDetailsDialog } from "./NotificationDetailsDialog";
import styles from "./Toast.module.css";

type Record = { id: string; instance: number; options: ToastOptions; signature: string; hidden: boolean; presented: boolean; retired: boolean };
const focused = (id: string) => {
  const element = document.activeElement?.closest<HTMLElement>("[data-notification-id], [data-notification-detail]");
  return (element?.dataset.notificationId ?? element?.dataset.notificationDetail) === id;
};
const retains = (options: ToastOptions) => options.retain ?? Boolean(options.persistent || options.variant === "error" || options.action);

export function ToastProvider({ children, presentationPaused = false }: { children: React.ReactNode; presentationPaused?: boolean }) {
  const [records, setRecords] = useState<Record[]>([]);
  const nextInstance = useRef(0);
  const [paused, setPresentationPaused] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const detailOpener = useRef<HTMLButtonElement | null>(null);
  const playing = useSynthStore(state => Boolean(state.activeKeys));
  const current = useRef(new Map<string, ToastOptions["action"]>());
  const launcher = useRef<HTMLButtonElement>(null);
  const outsideFocus = useRef<HTMLElement | null>(null);
  const setLauncher = useCallback((element: HTMLButtonElement | null) => {
    if (!element && document.activeElement === launcher.current && outsideFocus.current?.isConnected) outsideFocus.current.focus();
    launcher.current = element;
  }, []);
  useEffect(() => {
    const rememberFocus = () => {
      const element = document.activeElement;
      if (element instanceof HTMLElement && element !== document.body && !element.closest("[data-notification-id], [data-notification-detail], [data-notification-launcher], [data-notification-viewport]")) outsideFocus.current = element;
    };
    rememberFocus();
    document.addEventListener("focusin", rememberFocus);
    return () => document.removeEventListener("focusin", rememberFocus);
  }, []);
  const showToast = useCallback((options: ToastOptions) => {
    const id = options.id ?? `${options.variant ?? "info"}:${options.title}`;
    if (options.action) current.current.set(id, options.action);
    else current.current.delete(id);
    const signature = JSON.stringify({ title: options.title, description: options.description, details: options.details,
      variant: options.variant, persistent: options.persistent, retain: options.retain,
      action: options.action && { label: options.action.label, pending: Boolean(options.action.pending) } });
    const instance = ++nextInstance.current;
    setRecords(previous => {
      const existing = previous.find(record => record.id === id);
      if (existing?.signature === signature && !existing.retired) return previous;
      const next = { id, instance: existing && !existing.retired ? existing.instance : instance, options, signature, hidden: false, presented: existing?.presented ?? false, retired: false };
      return existing ? previous.map(record => record.id === id ? next : record) : [...previous, next];
    });
  }, []);
  const closeToast = useCallback((id?: string) => {
    setRecords(previous => {
      const target = id ?? previous[previous.length - 1]?.id;
      return previous.flatMap(record => {
        if (record.id !== target) return [record];
        if (!record.retired && retains(record.options)) return [{ ...record, hidden: true }];
        return [];
      });
    });
  }, []);
  const removeToast = useCallback((id: string) => {
    current.current.delete(id);
    const keepFocus = focused(id);
    setRecords(previous => previous.flatMap(record => record.id !== id ? [record] : keepFocus ? [{ ...record, retired: true }] : []));
  }, []);
  const presented = useCallback((id: string) => {
    setRecords(previous => previous.map(record => record.id === id && !record.presented ? { ...record, presented: true } : record));
  }, []);
  const invoke = useCallback((id: string) => {
    const action = current.current.get(id);
    if (action && !action.pending) action.onClick();
  }, []);
  const selected = records.find(record => record.id === detailId);
  useEffect(() => {
    if (presentationPaused || paused || !selected) setDetailId(null);
  }, [presentationPaused, paused, selected]);
  const openDetails = useCallback((id: string, opener: HTMLButtonElement) => {
    detailOpener.current = opener;
    setDetailId(id);
  }, []);
  const closeDetails = useCallback(() => {
    setDetailId(null);
    setRecords(previous => previous.filter(record => record.id !== detailId || !record.retired));
  }, [detailId]);
  const restoreDetailFocus = useCallback(() => {
    if (document.querySelector('[role="dialog"]:not([data-notification-detail])')) return;
    if (detailOpener.current?.isConnected) detailOpener.current.focus();
    else if (launcher.current) launcher.current.focus();
    else if (outsideFocus.current?.isConnected) outsideFocus.current.focus();
  }, []);
  const dismiss = useCallback((id: string) => {
    if (focused(id) || document.activeElement?.hasAttribute("data-notification-viewport")) {
      const record = records.find(record => record.id === id);
      const retained = record && !record.retired && retains(record.options);
      if (records.length > 1 || retained) launcher.current?.focus();
      else if (outsideFocus.current?.isConnected) outsideFocus.current.focus();
      else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
    closeToast(id);
  }, [closeToast, records]);
  const context = useMemo(() => ({ showToast, closeToast, removeToast, setPresentationPaused }), [showToast, closeToast, removeToast]);
  return <ToastContext.Provider value={context}>
    <Provider swipeDirection="right">
      {children}
      {!presentationPaused && !paused && <>
        {records.length > 0 && <button ref={setLauncher} data-notification-launcher type="button" className={styles.launcher}
          aria-label={`Notifications (${records.length})`} onClick={() => setRecords(previous => previous.map(record => ({ ...record, hidden: false, presented: true })))}>
          <Bell size={20} aria-hidden="true" focusable="false" />
          <span className={styles.badge} aria-hidden="true">{records.length}</span>
        </button>}
        {records.filter(record => !record.hidden && (!selected || record.presented) && (record.presented || !playing || (record.options.persistent ?? record.options.variant === "error"))).map(record =>
          // A clear followed by a show can be batched. A new record still needs a
          // fresh card timer and announcement; passive dedup retains its instance.
          <NotificationCard key={`${record.id}:${record.instance}`} id={record.id} options={record.options} signature={record.signature} retired={record.retired} dialogOpen={Boolean(selected)}
            onPresented={presented} onDismiss={dismiss} onExpire={closeToast} onRetiredBlur={removeToast} onOpenDetails={openDetails} />)}
        <Viewport data-notification-viewport className={styles.viewport} label="Notifications (F8)" />
        {selected && <NotificationDetailsDialog key={selected.id} id={selected.id} options={selected.options} signature={selected.signature} retired={selected.retired}
          onClose={closeDetails} onRestoreFocus={restoreDetailFocus} onAction={invoke} />}
      </>}
    </Provider>
  </ToastContext.Provider>;
}

export default ToastProvider;
