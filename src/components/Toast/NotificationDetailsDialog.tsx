import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ToastOptions } from "./hooks/useToast";
import styles from "./Toast.module.css";

type Props = {
  id: string; options: ToastOptions; signature: string; retired: boolean;
  onClose: () => void; onRestoreFocus: () => void; onAction: (id: string) => void;
};

export function NotificationDetailsDialog({ id, options, signature, retired, onClose, onRestoreFocus, onAction }: Props) {
  const messages = useMemo(() => [...new Set([...(Array.isArray(options.description) ? options.description : options.description ? [options.description] : []), ...(options.details ?? [])])], [options.description, options.details]);
  const prior = useRef(signature);
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (prior.current !== signature) {
      prior.current = signature;
      setAnnouncement([options.title, ...messages].join(". "));
    }
  }, [signature, options.title, messages]);
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className={styles.dialogOverlay} />
      <Dialog.Content data-notification-detail={id} className={styles.dialogContent}
        onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }}>
        <Dialog.Close className={styles.dialogClose} aria-label={`Close ${options.title} details`}><X size={20} aria-hidden="true" /></Dialog.Close>
        <Dialog.Title className={styles.dialogTitle}>{options.title}</Dialog.Title>
        <Dialog.Description asChild>
          <div className={styles.dialogMessage}>{messages.length ? messages.map((message, index) => <p key={index}>{message}</p>) : <p>No additional details.</p>}</div>
        </Dialog.Description>
        <span role="status" aria-atomic="true" className="sr-only">{announcement}</span>
        {retired && <p role="status">This notification is no longer active.</p>}
        {options.action && <div className={styles.dialogActions}>
          <button type="button" data-notification-action={id} aria-disabled={retired || options.action.pending} aria-busy={options.action.pending || undefined}
            onClick={() => { if (!retired && !options.action?.pending) onAction(id); }}>{options.action.label}</button>
        </div>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
