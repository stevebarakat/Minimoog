import Minimoog from "./components/Minimoog";
import Toolbar from "./components/Toolbar";
import ErrorBoundary from "./components/ErrorBoundary";
import { ToastProvider } from "./components/Toast/ToastProvider";
import Onboarding from "./components/Onboarding";
import * as RadixTooltip from "@radix-ui/react-tooltip";
import Footer from "./components/Footer";
import MobileMessage from "./components/MobileMessage";
import OfflineStatus from "./components/OfflineStatus";
import { useOnboarding } from "./components/Onboarding";
import { ONBOARDING_STEPS } from "./components/Onboarding/data";
import { useIsMobile } from "./hooks/useMediaQuery";

function App() {
  const onboarding = useOnboarding(ONBOARDING_STEPS.length);
  const isMobile = useIsMobile();
  return (
    <RadixTooltip.Provider>
      <ToastProvider presentationPaused={onboarding.isVisible && !isMobile}>
        <ErrorBoundary>
          <OfflineStatus />
          <Toolbar />
          <Minimoog />
          <Footer />
          <Onboarding onboarding={onboarding} />
        </ErrorBoundary>
        <MobileMessage />
      </ToastProvider>
    </RadixTooltip.Provider>
  );
}

export default App;
