import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App.tsx";
import { ErrorNote, Loading } from "./components/ui.tsx";
import { SessionProvider } from "./lib/session.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider
        loading={<Loading />}
        failed={(message) => (
          <div className="mx-auto max-w-lg p-6">
            <ErrorNote message={message} onRetry={() => location.reload()} />
          </div>
        )}
      >
        <App />
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
