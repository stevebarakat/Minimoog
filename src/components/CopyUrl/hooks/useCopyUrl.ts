import { useState } from "react";
import { useSynthStore } from "@/store/synthStore";
import { copyURLToClipboard } from "@/utils/urlUtils";
import { useToast } from "@/components/Toast/hooks/useToast";

export function useCopyUrl() {
  const [showCopiedMessage, setShowCopiedMessage] = useState(false);
  const { showToast, removeToast } = useToast();

  const handleCopyURL = async () => {
    try {
      // The URL adapter selects and validates persistent leaves before formatting.
      await copyURLToClipboard(useSynthStore.getState());
      removeToast("copy-url-error");
      setShowCopiedMessage(true);
      setTimeout(() => setShowCopiedMessage(false), 2000);
    } catch (error) {
      console.error("Copy settings error:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";
      const msg = `Failed to copy preset URL: ${errorMessage}`;
      removeToast("copy-url-error");
      showToast({ id: "copy-url-error", title: "Preset Error", description: msg, variant: "error" });
    }
  };

  return {
    showCopiedMessage,
    handleCopyURL,
  };
}
