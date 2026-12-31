import "@rbe/orgme-ui/styles.css";
import { applyTheme, readStoredTheme } from "@rbe/orgme-ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./page.css";

applyTheme(readStoredTheme());
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
