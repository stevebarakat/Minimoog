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
  return (
    <RadixTooltip.Provider>
      <ToastProvider>
        <ErrorBoundary>
          <OfflineStatus />
          <Toolbar />
          <Minimoog />
          <Footer />
          <Onboarding />
        </ErrorBoundary>
        <MobileMessage />
      </ToastProvider>
    </RadixTooltip.Provider>
  );
}

export default App;
