"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const links = [
  {
    href: "/",
    label: "Dashboard",
    icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0h6m-6 0v-5a1 1 0 011-1h4a1 1 0 011 1v5",
    short: "Home",
  },
  {
    href: "/upload",
    label: "Upload session",
    icon: "M7 16a4 4 0 01-.88-7.9A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M9 19l3 3m0 0l3-3m-3 3V10",
    short: "Upload",
  },
  {
    href: "/runs",
    label: "History",
    icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
  },
  {
    href: "/coach",
    label: "Coach",
    icon: "M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.86 9.86 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z",
  },
  {
    href: "/plan",
    label: "Plan",
    icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01",
  },
  {
    href: "/goals",
    label: "Goals",
    icon: "M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z",
  },
  {
    href: "/races",
    label: "Races",
    icon: "M5 3v4M3 5h4M6 17v4m-2-2h4m10-14a4 4 0 11-8 0 4 4 0 018 0zM8.21 13.89L7 23l5-3 5 3-1.21-9.12",
  },
  {
    href: "/profile",
    label: "Profile",
    icon: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z",
  },
  {
    href: "/settings",
    label: "Settings",
    icon: "M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z",
  },
];

// Phone bottom bar: the post-workout loop (check, log, review, ask, plan).
// Everything else lives in the top bar's menu.
const MOBILE_TABS = ["/", "/runs", "/upload", "/coach", "/plan"];

export function Nav({ email, demo }: { email: string | null; demo?: boolean }) {
  // Settings is the owner's API keys and integrations — no link for the demo.
  const navLinks = demo ? links.filter((l) => l.href !== "/settings") : links;
  // The links the mobile top-bar menu groups together.
  const youLinks = navLinks.filter((l) => !MOBILE_TABS.includes(l.href));
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  // Hide the mobile bars when scrolling down, reveal them when scrolling up.
  const [barsHidden, setBarsHidden] = useState(false);
  // Mobile-only "You" menu (Profile + Settings) in the top bar.
  const [youOpen, setYouOpen] = useState(false);

  // Close the menu on navigation, when the bars hide on scroll (the menu is
  // anchored to the top bar's position), and on Escape.
  useEffect(() => setYouOpen(false), [pathname]);
  useEffect(() => {
    if (barsHidden) setYouOpen(false);
  }, [barsHidden]);
  useEffect(() => {
    if (!youOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setYouOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [youOpen]);

  // Publish the bottom bar's real height as --nav-h so full-height pages (the
  // coach chat) reserve exactly that much — it varies with the safe area.
  const bottomNavRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = bottomNavRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      document.documentElement.style.setProperty("--nav-h", `${el.offsetHeight}px`)
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let lastY = window.scrollY;
    function onScroll() {
      const y = window.scrollY;
      // The coach page never scrolls as a whole (its messages scroll inside),
      // but iOS nudges the window when the keyboard opens; hiding the bars
      // there would leave the composer floating over an empty strip.
      if (window.location.pathname === "/coach") setBarsHidden(false);
      else if (y < 12)
        setBarsHidden(false); // always visible near the top
      else if (y > lastY + 5)
        setBarsHidden(true); // scrolling down
      else if (y < lastY - 5) setBarsHidden(false); // scrolling up
      lastY = y;
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // No app chrome on the auth screens.
  if (pathname === "/login" || pathname === "/signup") return null;

  async function logout() {
    setLoggingOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {/* Mobile top bar: the logo is the home/dashboard link, kept visible while
          scrolling so Dashboard can drop off the crowded bottom bar. */}
      <header
        className={`md:hidden fixed top-0 inset-x-0 z-20 h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] border-b border-border bg-card/90 backdrop-blur flex items-center justify-between px-4 transition-transform duration-300 ${
          barsHidden ? "-translate-y-full" : "translate-y-0"
        }`}
      >
        <Link href="/" className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="Home"
            className="w-8 h-8 rounded-lg object-contain"
          />
        </Link>

        {/* "You": Profile + Settings grouped behind one person icon. */}
        <button
          type="button"
          onClick={() => setYouOpen((o) => !o)}
          aria-expanded={youOpen}
          aria-haspopup="menu"
          aria-label="Goals, races, profile and settings"
          className={`p-2.5 -mr-2.5 rounded-lg transition-[color,background-color,transform] duration-150 ease-out active:scale-95 ${
            youOpen || youLinks.some((l) => pathname.startsWith(l.href))
              ? "text-accent"
              : "text-foreground/70"
          }`}
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.8}>
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
            />
          </svg>
        </button>

      </header>

      {/* The "You" menu lives OUTSIDE the header: the header's translate
          transform would turn fixed positioning relative to it, shrinking the
          tap-to-close backdrop to the bar's own strip. z-50 = popover layer. */}
      {youOpen && (
        <div className="md:hidden fixed inset-0 z-50" onClick={() => setYouOpen(false)}>
          <div
            role="menu"
            onClick={(e) => e.stopPropagation()}
            className="absolute top-[calc(4rem+env(safe-area-inset-top))] right-3 w-44 rounded-xl border border-border bg-card p-1.5 animate-menu-in"
            style={{ boxShadow: "var(--shadow-lift)" }}
          >
            {youLinks.map((l) => {
              const active = pathname.startsWith(l.href);
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  role="menuitem"
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] ${
                    active
                      ? "bg-accent-soft text-accent font-medium"
                      : "text-foreground/80 hover:bg-black/4"
                  }`}
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d={l.icon} />
                  </svg>
                  {l.label}
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <nav
        ref={bottomNavRef}
        className={`in-data-kb:hidden md:hidden fixed bottom-0 inset-x-0 z-20 border-t border-border bg-card flex px-1 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] transition-transform duration-300 ease-out ${
          barsHidden ? "translate-y-full" : "translate-y-0"
        }`}
      >
        {MOBILE_TABS.map((href) => navLinks.find((l) => l.href === href)!)
          .map((l) => {
            const active =
              l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`flex-1 min-h-11 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-[color,transform] duration-150 ease-out active:scale-95 ${active ? "text-accent" : "text-muted"}`}
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  strokeWidth={1.8}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d={l.icon}
                  />
                </svg>
                {l.short ?? l.label}
              </Link>
            );
          })}
      </nav>
      <aside className="w-60 shrink-0 border-r border-border bg-card px-4 py-6 hidden md:flex flex-col gap-1 sticky top-0 h-screen">
        <Link href="/" className="flex items-center gap-2 px-2 mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="Gunna"
            className="w-9 h-9 rounded-xl object-contain"
          />
          <div className="leading-tight">
            <div className="font-semibold">Gunna</div>
            <div className="text-xs text-muted">AI Running Coach</div>
          </div>
        </Link>
        {/* Logging a session is the app's main action: one ink button, not a
            list item. Page headers no longer repeat it. */}
        {!demo && (
          <Link
            href="/upload"
            className="mb-4 flex items-center justify-center gap-2 rounded-lg bg-ink px-3 py-2.5 text-sm font-medium text-white transition-[transform,background-color] duration-150 ease-out hover:bg-black active:scale-[0.98]"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
            </svg>
            Upload session
          </Link>
        )}
        {navLinks.filter((l) => demo || l.href !== "/upload").map((l) => {
          const active =
            l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
          return (
            <Link
              key={l.href}
              href={l.href}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] ${
                active
                  ? "bg-accent-soft text-accent font-medium"
                  : "text-foreground/70 hover:bg-black/4"
              }`}
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                strokeWidth={1.8}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d={l.icon} />
              </svg>
              {l.label}
            </Link>
          );
        })}
        <div className="mt-auto pt-4 border-t border-border">
          {/* The demo session belongs to the owner's account — never show its
              real email to public visitors. */}
          {(demo || email) && (
            <div
              className="px-3 py-1 text-xs text-muted truncate"
              title={demo ? undefined : email ?? undefined}
            >
              {demo ? "Demo account · read-only" : email}
            </div>
          )}
          <button
            onClick={logout}
            disabled={loggingOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-foreground/70 hover:bg-black/4 transition-[background-color,transform] duration-150 ease-out active:scale-[0.98] disabled:opacity-50"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              strokeWidth={1.8}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
              />
            </svg>
            {loggingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </aside>
    </>
  );
}
