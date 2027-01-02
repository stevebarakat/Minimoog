import * as Dialog from "@radix-ui/react-dialog";
import { useLayoutEffect } from "react";
import { X } from "lucide-react";
import { useToastModalPause } from "@/components/Toast/hooks/useToast";
import dialogStyles from "@/components/Toast/Toast.module.css";
import styles from "./Licenses.module.css";
import noticePage from "../../../public/audio/moog-filters/NOTICE.html?raw";
import lgpl from "../../../public/audio/moog-filters/COPYING.LESSER?raw";
import mit from "../../../LICENSE?raw";

// The notice page opens with current copyright, adaptation and license/warranty
// notices. Its later technical history stays in the downloadable original.
const noticeDocument = new DOMParser().parseFromString(noticePage, "text/html");
const credits = Array.from(noticeDocument.querySelectorAll("main > p"))
  .slice(0, 3)
  .map((paragraph) => paragraph.textContent?.replace(/\s+/g, " ").trim());
const documents = [
  { title: "GNU Lesser General Public License 2.1", text: lgpl },
  { title: "Original application license (MIT)", text: mit },
];
const downloads = [
  ["NOTICE.html", "Readable filter notice page"],
  ["COPYING.LESSER", "Full LGPL 2.1 license"],
  ["LICENSE.MIT", "Application/worklet MIT license"],
  ["THIRD_PARTY_NOTICES.md", "Filter attribution and upstream notices"],
  ["UNLICENSE", "Upstream Unlicense"],
  ["huovilainen/huovilainenFilterKernel.c", "Matching filter C source"],
  ["huovilainen/build.sh", "Reproducible WASM build script"],
  ["huovilainen/README.md", "Build and modification instructions"],
  ["huovilainen/SHA256SUMS", "Source, binary and build checksums"],
  ["huovilainen/huovilainen-worklet-processor.js", "AudioWorklet interface"],
];

export function Licenses() {
  const pause = useToastModalPause();
  useLayoutEffect(() => {
    pause?.(true);
    return () => pause?.(false);
  }, [pause]);

  return (
    <Dialog.Portal>
      <Dialog.Overlay className={dialogStyles.dialogOverlay} tabIndex={-1} />
      <Dialog.Content className={dialogStyles.dialogContent} aria-describedby={undefined}>
        <Dialog.Close
          className={dialogStyles.dialogClose}
          aria-label="Close Licenses and Credits"
        >
          <X size={20} aria-hidden="true" />
        </Dialog.Close>
        <Dialog.Title className={dialogStyles.dialogTitle}>
          Licenses and Credits
        </Dialog.Title>
        <div className={styles.text}>
          {credits.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </div>
        {documents.map(({ title, text }) => (
          <details className={styles.document} key={title}>
            <summary>{title}</summary>
            <div className={styles.text} data-license-text>
              {text
                .replace(/\f/g, "")
                .split(/\r?\n[ \t]*\r?\n/)
                .filter((paragraph) => paragraph.trim())
                .map((paragraph, paragraphIndex) => (
                  <p key={paragraphIndex}>{paragraph}</p>
                ))}
            </div>
          </details>
        ))}
        <details className={styles.document}>
          <summary>Source code and legal files</summary>
          <ul className={styles.downloads}>
            {downloads.map(([path, label]) => (
              <li key={path}>
                <a href={`/audio/moog-filters/${path}`} download>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </details>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
