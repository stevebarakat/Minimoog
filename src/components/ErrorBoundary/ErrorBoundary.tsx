import React from "react";
import { resetSynthSettingsResult } from "@/utils/typedStorage";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
  reload?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  resetResult?: ReturnType<typeof resetSynthSettingsResult>;
}

class ErrorBoundaryInner extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch() {
    // Error logging can be added here
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div
          style={{
            padding: 32,
            textAlign: "center",
            color: "hsl(0 100% 35%)",
            background: "hsl(0 0% 9%)",
            minHeight: "100vh",
            fontSize: "1.2rem",
          }}
        >
          <h2>Something went wrong.</h2>
          <div
            style={{
              color: "hsl(0 100% 37%)",
              background: "hsl(0 100% 97%)",
              padding: 16,
              borderRadius: 8,
              maxWidth: 600,
              margin: "16px auto",
            }}
          >
            {this.state.error?.message}
          </div>
          <button type="button" onClick={() => { const resetResult = resetSynthSettingsResult(); if (resetResult.settingsCleared && resetResult.identityCleared) (this.props.reload ?? (() => window.location.reload()))(); else this.setState({ resetResult }); }}>Reset saved synth settings and reload</button>
          {this.state.resetResult && <p role="alert">{this.state.resetResult.settingsCleared
            ? "Saved synth settings were cleared, but the preset label could not be removed. You can reload to continue."
            : this.state.resetResult.identityCleared
              ? "The preset label was cleared, but saved synth settings could not be removed. Check browser storage access."
              : "Saved synth settings and the preset label could not be cleared. Check browser storage access."}</p>}
          {this.state.resetResult?.settingsCleared && <button type="button" onClick={() => (this.props.reload ?? (() => window.location.reload()))()}>Reload</button>}
          <p>
            Please try refreshing the page. If the problem persists, add an
            issue on{" "}
            <a href="https://github.com/stevebarakat/minimoog/issues">GitHub</a>
            .
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function ErrorBoundary(props: ErrorBoundaryProps) {
  return <ErrorBoundaryInner {...props} />;
}
