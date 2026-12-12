import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { I18nProvider } from "@/i18n";
import { App } from "./App";
import { MotionRoot } from "@/design/motion";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionRoot>
      <I18nProvider>
        <App />
      </I18nProvider>
    </MotionRoot>
  </StrictMode>,
);

// Dev-only accessibility check: open the app with ?axe, then call window.__runAxe() in the
// console on any screen. Results are logged and returned.
if (import.meta.env.DEV && new URLSearchParams(location.search).has("axe")) {
  (window as unknown as { __runAxe: () => Promise<unknown> }).__runAxe = async () => {
    const { default: axe } = await import("axe-core");
    const res = await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] });
    const summary = res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(" ")) }));
    console.info("[axe]", summary);
    return summary;
  };
}
