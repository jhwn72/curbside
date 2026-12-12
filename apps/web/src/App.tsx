import { lazy, Suspense, useEffect, useState } from "react";
import { motion } from "motion/react";
import { spring, startRoute } from "@/design/motion";
import { BRAND } from "@curbside/shared";
import { LOCALES, useI18n, type Locale } from "@/i18n";
import { ToastProvider } from "@/components/ui";
import { getJson } from "@/lib/api";
import { Onboarding } from "@/onboarding/Onboarding";
import type { PartialProfile } from "@/onboarding/extract";
import { Dashboard } from "@/dashboard/Dashboard";

// The night landing (radar hero) loads on its own chunk; it shows when the URL has no hash.
const Landing = lazy(() => import("@/landing/Landing"));

type Route = "landing" | "profile" | "map";
/** "#/map", "#/map?confirmed=1" (just opened the magic link), "#/", "#/?link=expired", "#/?link=in_use". */
const parseHash = () => {
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const q = new URLSearchParams(query);
  return {
    route: (path === "/map" ? "map" : location.hash === "" || path === "/welcome" ? "landing" : "profile") as Route,
    confirmed: q.get("confirmed") === "1",
    linkIssue: q.get("link") === "expired" ? ("expired" as const) : q.get("link") === "in_use" ? ("in_use" as const) : undefined,
  };
};
const routeFromHash = Object.assign((): Route => parseHash().route, { last: undefined as Route | undefined });

type ProfileResponse = { profile: PartialProfile; email_confirmed: boolean };

export function App() {
  const { t, locale, setLocale } = useI18n();
  const [route, setRoute] = useState<Route>(routeFromHash);
  const [profile, setProfile] = useState<PartialProfile>({});
  const [{ confirmed, linkIssue }, setFlags] = useState(() => {
    const { confirmed, linkIssue } = parseHash();
    return { confirmed, linkIssue };
  });
  const [restored, setRestored] = useState(false);
  const [emailConfirmed, setEmailConfirmed] = useState(false);

  // A session cookie (from onboarding or the magic link) brings the owner's saved profile back.
  useEffect(() => {
    getJson<ProfileResponse>("/v1/profile").then((res) => {
      if (res.state === "ok" && res.data.profile?.business_type) setProfile((p) => (p.business_type ? p : res.data.profile));
      if (res.state === "ok") setEmailConfirmed(Boolean(res.data.email_confirmed));
      setRestored(true);
    });
  }, []);

  useEffect(() => {
    const on = () => {
      const h = parseHash();
      const apply = () => {
        setRoute(h.route);
        setFlags({ confirmed: h.confirmed, linkIssue: h.linkIssue });
      };
      // Page changes cross-fade with the View Transitions API (instant under reduced motion).
      if (h.route !== routeFromHash.last) startRoute(apply);
      else apply();
      routeFromHash.last = h.route;
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [route]);

  const go = (r: Route) => {
    location.hash = r === "map" ? "#/map" : "#/";
  };

  const navLink = (r: Route, label: string) => (
    <a
      href={r === "map" ? "#/map" : "#/"}
      aria-current={route === r ? "page" : undefined}
      className={
        "cs-focus-glow relative inline-flex min-h-11 items-center rounded-full px-4 text-chip font-medium whitespace-nowrap no-underline transition-colors duration-300 " +
        (route === r ? "text-card" : "text-ink hover:bg-fill-subtle")
      }
    >
      {/* The active pill slides between links (shared element, spring.shared). */}
      {route === r && <motion.span layoutId="cs-nav-pill" transition={spring.shared} aria-hidden="true" className="absolute inset-0 rounded-full bg-ink" />}
      <span className="relative">{label}</span>
    </a>
  );

  if (route === "landing") {
    return (
      <main id="main" tabIndex={-1} className="outline-none">
        <Suspense fallback={<div className="cs-night min-h-[100svh]" style={{ background: "var(--cs-night)" }} />}>
          <Landing profile={profile} onEnter={() => go("profile") /* the hashchange handler runs the view transition */} />
        </Suspense>
      </main>
    );
  }

  return (
    <ToastProvider closeLabel={t("toast.close")}>
      <a href="#main" className="sr-only-focusable fixed top-3 left-3 z-50 rounded-full bg-ink px-5 py-3 text-card">
        {t("app.skip")}
      </a>
      <header className="cs-glass z-40 border-b border-hairline shadow-[inset_0_-1px_0_rgba(255,255,255,.7)] sm:sticky sm:top-0">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
          <a href="#/" className="mr-auto text-[22px] font-semibold tracking-tight text-ink no-underline">
            {BRAND.name}
          </a>
          <nav aria-label={t("nav.label")} className="order-last flex w-full gap-1 md:order-none md:w-auto">
            {navLink("profile", t("nav.profile"))}
            {navLink("map", t("nav.map"))}
          </nav>
          <label className="flex items-center gap-2 text-[15px] text-ink-soft">
            <span className="sr-only">{t("ui.language")}</span>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
            </svg>
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
              className="min-h-11 rounded-full border border-line bg-card px-3 text-[16px] text-ink"
            >
              {LOCALES.map((l) => (
                <option key={l.code} value={l.code} lang={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="outline-none">
        {route === "profile" ? (
          <Onboarding profile={profile} setProfile={setProfile} onShowMap={() => go("map")} linkIssue={linkIssue} />
        ) : (
          <Dashboard
            profile={profile}
            restored={restored}
            emailConfirmed={emailConfirmed}
            welcome={confirmed}
            onWelcomed={() => {
              // Drop ?confirmed=1 so a reload doesn't replay the arrival.
              history.replaceState(null, "", "#/map");
              setFlags((f) => ({ ...f, confirmed: false }));
            }}
          />
        )}
      </main>

      <footer className="mx-auto max-w-[1600px] px-4 pt-4 pb-10 text-[15px] leading-relaxed text-ink-soft sm:px-6">
        <p>{t("footer.legal")}</p>
        <p className="mt-1 text-ink-muted">{t("footer.map")}</p>
      </footer>
    </ToastProvider>
  );
}
