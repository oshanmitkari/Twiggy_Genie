import { Component, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { Alert } from "./ui/index.jsx";
import Logo from "./ui/Logo.jsx";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles.css";

// If anything in the UI throws while rendering, show a way out instead of a blank page.
class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("UI crashed:", error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <Logo size={40} />
        <Alert tone="danger" title="Something went wrong on this page">
          Reloading usually fixes it. Your cart and orders are saved on the server.
          <code className="crash-detail">{String(this.state.error?.message || this.state.error)}</code>
        </Alert>
        <div className="row end">
          <button className="ghost" onClick={() => { localStorage.removeItem("twiggy_token"); location.reload(); }}>
            Log out and reload
          </button>
          <button className="primary" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
