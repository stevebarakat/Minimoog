import { useState } from "react";
import Minimoog from "./components/Minimoog";
import Toolbar from "./components/Toolbar";
import ErrorBoundary from "./components/ErrorBoundary";
import { ToastProvider } from "./components/Toast/ToastProvider";
import Onboarding from "./components/Onboarding";
import * as RadixTooltip from "@radix-ui/react-tooltip";
import Footer from "./components/Footer";
import MobileMessage from "./components/MobileMessage";
import OfflineStatus from "./components/OfflineStatus";

function App() {
  const [midiStatusTarget, setMidiStatusTarget] = useState<HTMLDivElement | null>(null);
  return (
    <RadixTooltip.Provider>
      <ToastProvider>
        <ErrorBoundary>
          <OfflineStatus />
          <Toolbar midiStatusRef={setMidiStatusTarget} />
          <Minimoog midiStatusTarget={midiStatusTarget} />
          <Footer />
          <Onboarding />
        </ErrorBoundary>
        <MobileMessage />
      </ToastProvider>
    </RadixTooltip.Provider>
  );
}

export default App;
