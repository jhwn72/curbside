import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { I18nProvider } from "@/i18n";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);

// Dev-only accessibility check: open the app with ?axe to log axe-core results to the console.
if (import.meta.env.DEV && new URLSearchParams(location.search).has("axe")) {
  import("axe-core").then(async ({ default: axe }) => {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] });
    (window as unknown as { __axe: unknown }).__axe = res;
    console.info("[axe]", res.violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.length}`));
  });
}
