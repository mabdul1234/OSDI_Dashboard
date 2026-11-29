// MOTION MECHANICS shared by every visual direction (the look is in motion.css; timings are the --t-* tokens).
// Nothing here waits on motion: data is saved and state changes at once, and these helpers only let an element stay
// on screen a moment longer so it can leave, or slide rows to where they now are. All of it is a no-op under
// prefers-reduced-motion, because motion.css sets every duration to 0 there.
import { ReactNode, createElement, useEffect, useLayoutEffect, useRef, useState } from "react";

/** The longest transition on an element right now (duration + delay, in ms), as the browser computed it. */
function transitionMs(el: Element) {
  const s = getComputedStyle(el);
  const list = (v: string) => v.split(",").map((t) => parseFloat(t) * (t.trim().endsWith("ms") ? 1 : 1000) || 0);
  const durations = list(s.transitionDuration);
  const delays = list(s.transitionDelay);
  return Math.max(0, ...durations.map((d, i) => d + (delays[i % delays.length] ?? 0)));
}

/** A motion token (like "--t-advance") in ms, resolved through --motion (0 under reduced motion). */
export function tokenMs(name: string) {
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;transition-duration:var(${name})`;
  document.body.appendChild(probe);
  const ms = transitionMs(probe);
  probe.remove();
  return ms;
}

/** Keeps something mounted after `open` turns false, until its exit transition (data-state="closed") has run. Opening
 * again mid-exit just reverses it: the transition picks up from where it is. */
export function usePresence<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const ms = ref.current ? transitionMs(ref.current) : 0;
    if (!ms) { setMounted(false); return; }
    const timer = setTimeout(() => setMounted(false), ms + 30);
    return () => clearTimeout(timer);
  }, [open, mounted]);
  return { ref, mounted: open || mounted, closing: !open && mounted, state: open ? "open" : "closed" };
}

/** Closing content can't be clicked or focused while it leaves. (React 18 has no `inert` prop yet.) */
export const inertWhile = (closing: boolean) => (closing ? { inert: "" } : {});

/** Expand / collapse by height, with the grid-rows trick (motion.css, .expand). Children mount when it opens and
 * unmount once it has closed. Content that is open when the page first draws doesn't animate. */
export function Expand({ open, children, className = "" }: { open: boolean; children: ReactNode; className?: string }) {
  const { ref, mounted, closing, state } = usePresence<HTMLDivElement>(open);
  const [instant, setInstant] = useState(open);
  useEffect(() => { setInstant(false); }, []);
  // While it moves, the content is clipped; once settled it isn't (so a dropdown inside can spill out)
  const [settled, setSettled] = useState(open);
  useEffect(() => {
    if (!open) { setSettled(false); return; }
    if (settled || !ref.current) return;
    const timer = setTimeout(() => setSettled(true), transitionMs(ref.current) + 30);
    return () => clearTimeout(timer);
  }, [open, settled, ref]);
  // While it closes, it keeps showing what it showed when open (the props behind it may already have moved on)
  const kept = useRef(children);
  if (open) kept.current = children;
  if (!mounted) return null;
  return (
    <div ref={ref} className={("expand " + className).trim()} data-state={state} data-appear={instant ? "instant" : undefined}
      data-settled={settled && !closing ? "" : undefined}>
      <div className="expand-inner" {...inertWhile(closing)}>{open ? children : kept.current}</div>
    </div>
  );
}

/** FLIP: when the list's members or order change, every child that moved slides from where it was to where it is
 * (transform only, interruptible: a new change measures from the current on-screen position). Children are matched
 * by their data-flip attribute. Pass a key that changes when the list does (ids joined), not on every render. */
export function useFlip<T extends HTMLElement>(listKey: string) {
  const ref = useRef<T>(null);
  const last = useRef<{ key: string; spots: Map<string, { x: number; y: number }> } | null>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const origin = box.getBoundingClientRect();
    const spots = new Map<string, { x: number; y: number }>();
    const items = Array.from(box.children).filter((c): c is HTMLElement => c instanceof HTMLElement && !!c.dataset.flip);
    for (const el of items) {
      const r = el.getBoundingClientRect();
      spots.set(el.dataset.flip!, { x: r.left - origin.left, y: r.top - origin.top });
    }
    const before = last.current;
    last.current = { key: listKey, spots };
    if (!before || before.key === listKey || !tokenMs("--t-list")) return;
    for (const el of items) {
      const was = before.spots.get(el.dataset.flip!);
      const now = spots.get(el.dataset.flip!)!;
      if (!was || (Math.abs(was.x - now.x) < 1 && Math.abs(was.y - now.y) < 1)) continue;
      el.style.transition = "none";
      el.style.transform = `translate(${was.x - now.x}px, ${was.y - now.y}px)`;
      void el.offsetWidth;   // commit the starting point, then let it go
      el.style.transition = "transform var(--t-list) var(--ease-out)";
      el.style.transform = "";
      el.addEventListener("transitionend", () => { el.style.transition = ""; }, { once: true });
    }
  });
  return ref;
}

/** A list element (ol, ul, tbody, div) whose children slide to their new places when the list changes (useFlip).
 * Give each child a data-flip key. */
export function FlipList({ as: Tag = "div", listKey, children, ...rest }: {
  as?: "ol" | "ul" | "tbody" | "div"; listKey: string; children: ReactNode; className?: string; id?: string;
}) {
  const ref = useFlip<HTMLElement>(listKey);
  return createElement(Tag, { ref, ...rest }, children);
}
