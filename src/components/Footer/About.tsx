import * as Dialog from "@radix-ui/react-dialog";
import { useLayoutEffect } from "react";
import { X } from "lucide-react";
import { PROJECT_DISCLAIMER, PROJECT_TITLE } from "@/config/publicProject";
import { useToastModalPause } from "@/components/Toast/hooks/useToast";
import styles from "@/components/Toast/Toast.module.css";

export function About() {
  const pause = useToastModalPause();
  useLayoutEffect(() => {
    pause?.(true);
    return () => pause?.(false);
  }, [pause]);

  return <Dialog.Portal>
    {/* Keep backdrop interactions inside the existing first-interaction guard. */}
    <Dialog.Overlay className={styles.dialogOverlay} tabIndex={-1} />
    <Dialog.Content className={styles.dialogContent}>
      <Dialog.Close className={styles.dialogClose} aria-label="Close About">
        <X size={20} aria-hidden="true" />
      </Dialog.Close>
      <Dialog.Title className={styles.dialogTitle}>{PROJECT_TITLE}</Dialog.Title>
      <Dialog.Description className={styles.dialogMessage}>{PROJECT_DISCLAIMER}</Dialog.Description>
      <p className={styles.dialogMessage}>Created by Steve Barakat. Source code and third-party licenses are linked in the footer.</p>
    </Dialog.Content>
  </Dialog.Portal>;
}
