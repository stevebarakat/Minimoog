import * as React from "react";

export type ToastOptions = {
  id?: string;
  title: string;
  description?: string | string[];
  details?: string[];
  variant?: "error" | "info" | "success";
  // Keep unresolved feedback behind the bell; all floating cards still time out.
  persistent?: boolean;
  retain?: boolean;
  action?: { label: string; onClick: () => void; pending?: boolean };
};
export type ToastContextValue = {
  showToast: (opts: ToastOptions) => void;
  closeToast: (id?: string) => void;
  removeToast: (id: string) => void;
  setPresentationPaused: (paused: boolean) => void;
};

const ToastContext = React.createContext<ToastContextValue | undefined>(
  undefined
);

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return ctx;
}

// A dialog can also be rendered independently of the application's provider.
export function useToastModalPause() {
  return React.useContext(ToastContext)?.setPresentationPaused;
}

export { ToastContext };
