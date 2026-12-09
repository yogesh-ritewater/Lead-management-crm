"use client";

// A wide table's own scrollbar sits under its last row, out of sight. This wrapper adds a second, thin scrollbar
// above the table (right-hand 30% of the width) that moves with it. Shown only when the table is too wide.
//
// Smoothness: the bar the user last pressed, wheeled, touched or keyed leads and the other follows. Scroll events
// from the follower are ignored, so the two never push each other back and forth.
import { useEffect, useRef, useState } from "react";

export function ScrollTable({ className, children }: { className: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const [inner, setInner] = useState(0);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const el = box.current;
    const t = top.current;
    if (!el || !t) return;

    const measure = () => {
      setWide(el.scrollWidth > el.clientWidth + 1);
      // The top bar is narrower than the table, so its inner width is scaled to give a matching scroll range.
      if (t.clientWidth) setInner(t.clientWidth + (el.scrollWidth - el.clientWidth) * (t.clientWidth / el.clientWidth));
    };

    // The bar under the user's mouse, finger or keyboard leads; scroll events from the other one are ignored.
    // Browsers merge scroll events, so while the user scrolls the follower also checks the leader once per frame,
    // and stops half a second after the leader stops moving.
    let leader: HTMLElement = el;
    let last = -1;
    let quietSince = 0;
    let frame = 0;
    const sync = () => {
      const to = leader === el ? t : el;
      const fromRange = leader.scrollWidth - leader.clientWidth;
      const toRange = to.scrollWidth - to.clientWidth;
      const want = fromRange > 0 ? (leader.scrollLeft / fromRange) * toRange : 0;
      if (Math.abs(to.scrollLeft - want) >= 0.5) to.scrollLeft = want;
    };
    const tick = () => {
      const now = performance.now();
      if (leader.scrollLeft !== last) {
        last = leader.scrollLeft;
        quietSince = now;
        sync();
      }
      frame = now - quietSince < 500 ? requestAnimationFrame(tick) : 0;
    };
    const kick = () => {
      quietSince = performance.now();
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const lead = (who: HTMLElement) => () => {
      if (leader !== who) last = -1;
      leader = who;
      kick();
    };
    const follow = (from: HTMLElement) => {
      if (from !== leader) return; // the follower's own movement: ignore
      sync();
      kick();
    };
    const onTable = () => follow(el);
    const onTop = () => follow(t);
    // Real actions only: pressing a bar (grabbing its scrollbar counts), the wheel, touch or the keyboard.
    // Hover is not used: the table's content moving under a still mouse fires hover events of its own.
    const LEAD_EVENTS = ["pointerdown", "wheel", "touchstart", "keydown"] as const;
    const leadTable = lead(el);
    const leadTop = lead(t);
    for (const e of LEAD_EVENTS) {
      el.addEventListener(e, leadTable, { passive: true });
      t.addEventListener(e, leadTop, { passive: true });
    }

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(t);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener("scroll", onTable, { passive: true });
    t.addEventListener("scroll", onTop, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      for (const e of LEAD_EVENTS) {
        el.removeEventListener(e, leadTable);
        t.removeEventListener(e, leadTop);
      }
      ro.disconnect();
      el.removeEventListener("scroll", onTable);
      t.removeEventListener("scroll", onTop);
    };
  }, []);

  return (
    <div>
      <div
        ref={top}
        aria-hidden
        className={`mb-1 ml-auto w-[30%] min-w-56 overflow-x-auto overflow-y-hidden ${wide ? "h-3" : "invisible h-0"}`}
      >
        <div style={{ width: inner, height: 1 }} />
      </div>
      <div ref={box} className={className}>
        {children}
      </div>
    </div>
  );
}
