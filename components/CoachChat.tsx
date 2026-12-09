"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Markdown } from "@/components/Markdown";
import { HoldConfirmButton } from "@/components/HoldDeleteButton";
import { CoachModelPicker } from "@/components/CoachModelPicker";
import { HeaderSelect } from "@/components/HeaderSelect";
import { COACH_MODELS, COACH_TONES } from "@/lib/coachDefs";

type Msg = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "Give me feedback on my latest run.",
  "Am I on track for my goal?",
  "What workout should I do next?",
  "How's my pacing and heart rate looking?",
];

export function CoachChat({
  hasGoal,
  hasRuns,
  model: initialModel,
  tone: initialTone,
  hasAnthropicKey,
  demo,
}: {
  hasGoal: boolean;
  hasRuns: boolean;
  model: string;
  tone: string;
  hasAnthropicKey: boolean;
  demo?: boolean;
}) {
  // Current model/tone, mirrored from the pickers: the mobile summary line shows
  // them, and the demo (which can't save) sends them with each request.
  const [model, setModel] = useState(initialModel);
  const [tone, setTone] = useState(initialTone);
  const [pickersOpen, setPickersOpen] = useState(false); // mobile only
  const [kbOpen, setKbOpen] = useState(false); // on-screen keyboard showing
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const askedRef = useRef(false);
  const router = useRouter();

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    });
  }, []);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;
      setInput("");
      setSending(true);
      setMessages((m) => [...m, { role: "user", content: trimmed }, { role: "assistant", content: "" }]);
      scrollToBottom();

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // The demo account stores nothing server-side, so send the thread back
        // with each turn to keep the conversation going. Ignored otherwise.
        body: JSON.stringify({ message: trimmed, history: messages, model, tone }),
        });

        if (!res.ok || !res.body) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || "The coach could not respond.");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let acc = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          acc += decoder.decode(value, { stream: true });
          setMessages((m) => {
            const copy = [...m];
            copy[copy.length - 1] = { role: "assistant", content: acc };
            return copy;
          });
          scrollToBottom();
        }

        // The coach edits goals/plans/projections via tools. Each executed tool
        // streams a "✓ …" action line — when one ran, invalidate the cached
        // server components so the dashboard / plan / goals pages show the change
        // (without this, those pages keep serving stale data until a hard reload).
        if (acc.includes("✓")) router.refresh();
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Something went wrong.";
        setMessages((m) => {
          const copy = [...m];
          copy[copy.length - 1] = { role: "assistant", content: `**Something went wrong.** ${msg}` };
          return copy;
        });
      } finally {
        setSending(false);
        scrollToBottom();
      }
    },
    [sending, scrollToBottom, router, messages, model, tone]
  );

  // Load history, then auto-send any ?ask= prompt once.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/chat");
        const data = await res.json();
        setMessages(data.messages?.map((m: Msg) => ({ role: m.role, content: m.content })) ?? []);
      } catch {
        /* ignore */
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!loaded || askedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const ask = params.get("ask");
    if (ask) {
      askedRef.current = true;
      window.history.replaceState({}, "", window.location.pathname);
      send(ask);
    }
  }, [loaded, send]);

  useEffect(() => {
    scrollToBottom();
  }, [loaded, scrollToBottom]);

  // The composer grows with its content (up to the max-h cap) instead of
  // scrolling inside a one-line box.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [input]);

  // iOS Safari overlays the keyboard instead of resizing the page, so a 100vh
  // column gets scrolled up and the composer floats over a dead gap. Track the
  // visual viewport so the composer hugs the keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    // Size the column to what's actually visible (--vvh) rather than 100dvh
    // minus a computed keyboard height — iOS versions disagree on whether the
    // keyboard shrinks innerHeight, which left a gap above it. The keyboard is
    // "open" when the visible height drops well below the tallest seen.
    // ponytail: rotating with the keyboard open can misjudge once; maxH resets on rotate.
    let maxH = 0;
    let wasOpen = false;
    const update = () => {
      maxH = Math.max(maxH, vv.height);
      const open = vv.height < maxH - 120;
      root.style.setProperty("--vvh", `${Math.round(vv.height)}px`);
      root.toggleAttribute("data-kb", open); // hides the bottom nav (in-data-kb: in Nav)
      setKbOpen(open);
      if (open && !wasOpen) {
        // Pin the page once as the keyboard opens. Only on resize, never on
        // scroll: fighting iOS's own scrolling is what made it stutter.
        window.scrollTo(0, 0);
        scrollToBottom();
      }
      wasOpen = open;
    };
    const onRotate = () => (maxH = 0);
    update();
    vv.addEventListener("resize", update);
    window.addEventListener("orientationchange", onRotate);
    return () => {
      vv.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", onRotate);
      root.style.removeProperty("--vvh");
      root.removeAttribute("data-kb");
    };
  }, [scrollToBottom]);

  const [clearing, setClearing] = useState(false);
  async function clearChat() {
    setClearing(true);
    await fetch("/api/chat", { method: "DELETE" });
    setMessages([]);
    setClearing(false);
  }

  const empty = messages.length === 0;

  return (
    <div className={`flex flex-col h-(--vvh,100dvh) md:h-[calc(100vh-1rem)] max-w-3xl mx-auto px-4 md:px-6 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-4 ${
        kbOpen ? "pb-2" : "pb-[calc(var(--nav-h,5rem)+0.5rem)]"
      } md:pb-4`}>
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-border">
        <div className="flex items-center gap-3 min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="w-9 h-9 rounded-full object-contain bg-accent-soft" />
          <div className="min-w-0">
            {/* Title row wraps: closed, the summary button takes its own line
                (basis-full); open, it's just an arrow beside the title. */}
            <div className="flex flex-wrap items-center gap-x-1">
            <h1 className="font-semibold leading-tight">Coach</h1>
            {/* Mobile: one "model · tone ⌄" line that expands into the pickers. */}
            <button
              type="button"
              onClick={() => setPickersOpen((o) => !o)}
              aria-expanded={pickersOpen}
              className={`md:hidden flex items-center gap-1 max-w-full text-xs text-muted ${
                pickersOpen ? "" : "basis-full mt-0.5"
              }`}
            >
              {/* Open: the dropdowns show the same info, so only the arrow stays (to close). */}
              {pickersOpen ? (
                <span className="sr-only">Hide model and tone</span>
              ) : (
                <span className="truncate">
                  {COACH_MODELS.find((m) => m.id === model)?.label ?? model} ·{" "}
                  {COACH_TONES.find((t) => t.id === tone)?.label ?? tone}
                </span>
              )}
              <svg
                className={`shrink-0 w-3.5 h-3.5 transition-transform duration-200 ${pickersOpen ? "rotate-180" : ""}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            </div>
            <div className={`${pickersOpen ? "flex" : "hidden"} md:flex mt-1.5 md:mt-0.5 flex-wrap items-end gap-2`}>
              <CoachModelPicker
                initialModel={model}
                hasAnthropicKey={hasAnthropicKey}
                demo={demo}
                onChange={setModel}
              />
              <HeaderSelect
                label="Tone"
                initial={tone}
                options={COACH_TONES}
                endpoint="/api/coach-tone"
                field="tone"
                ariaLabel="Coach personality"
                demo={demo}
                onChange={setTone}
              />
              {!demo && (
                <a href="/settings" className="text-xs text-accent hover:underline whitespace-nowrap py-1">
                  View more
                </a>
              )}
            </div>
          </div>
        </div>
        {!empty && (
          <HoldConfirmButton
            label="Clear"
            busyLabel="Clearing…"
            title="Hold to clear the conversation"
            confirmText="Clear the whole conversation?"
            onConfirm={clearChat}
            busy={clearing}
          />
        )}
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain overflow-x-hidden py-4 space-y-4">
        {empty && loaded && (
          <div className="text-center mt-10 animate-in">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="" className="w-14 h-14 rounded-2xl object-contain mx-auto mb-4" />
            <h2 className="text-lg font-medium">Hi! I&apos;m your running coach.</h2>
            <p className="text-muted text-sm mt-1 max-w-md mx-auto">
              {hasRuns
                ? "Ask me anything about your training, or pick a starter below."
                : "Upload a run and set a goal, then ask me for feedback and a plan."}
            </p>
            {!hasGoal && (
              <p className="text-sm mt-3">
                <a href="/goals" className="text-accent underline">Set a goal</a> so I can tailor your plan.
              </p>
            )}
            <div className="flex flex-wrap gap-2 justify-center mt-5 stagger-in">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="text-sm px-3 py-1.5 rounded-full border border-border hover:border-accent hover:text-accent transition-[border-color,color,transform] duration-150 ease-out active:scale-[0.97]"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] min-w-0 wrap-anywhere rounded-2xl px-4 py-2.5 text-sm animate-in ${
                m.role === "user"
                  ? "bg-accent-soft text-foreground rounded-br-md"
                  : "bg-card border border-border rounded-bl-md"
              }`}
            >
              {m.role === "assistant" ? (
                m.content ? (
                  <Markdown text={m.content} />
                ) : (
                  <span className="flex gap-1 py-1">
                    <span className="typing-dot w-1.5 h-1.5 rounded-full bg-muted" />
                    <span className="typing-dot w-1.5 h-1.5 rounded-full bg-muted" style={{ animationDelay: "0.2s" }} />
                    <span className="typing-dot w-1.5 h-1.5 rounded-full bg-muted" style={{ animationDelay: "0.4s" }} />
                  </span>
                )
              ) : (
                <span className="whitespace-pre-wrap">{m.content}</span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="border-t border-border pt-3"
      >
        <div className="flex items-end gap-2 bg-card border border-border rounded-2xl px-3 py-2 transition-[border-color,box-shadow] duration-150 focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-soft)]">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            placeholder="Ask your coach…"
            className="no-ring flex-1 resize-none bg-transparent outline-none text-sm max-h-32 py-1"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="shrink-0 grid place-items-center w-9 h-9 rounded-xl bg-ink text-white hover:bg-black transition-[transform,background-color,opacity] duration-150 ease-out active:scale-[0.94] disabled:opacity-40 disabled:active:scale-100"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </form>
    </div>
  );
}
