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
      <p className={styles.dialogMessage}>
        This application uses the Csound-derived Huovilainen filter.
        Copyright © 2004 Victor Lazzarini. C++ adaptation: Dimitri Diakopoulos
        and MoogLadders contributors. C/WebAssembly adaptation: Steve Barakat.
      </p>
      <p className={styles.dialogMessage}>
        The filter library and its use are covered by the GNU Lesser General
        Public License version 2.1 or, at your option, any later version.
        The filter is provided WITHOUT ANY WARRANTY, including the implied
        warranties of merchantability and fitness for a particular purpose.{" "}
        <a href="/audio/moog-filters/COPYING.LESSER" target="_blank" rel="noopener noreferrer">Read the LGPL 2.1 license</a>
        {" · "}
        <a href="/audio/moog-filters/NOTICE.html" target="_blank" rel="noopener noreferrer">Full filter notices, source and build instructions</a>
      </p>
    </Dialog.Content>
  </Dialog.Portal>;
}
