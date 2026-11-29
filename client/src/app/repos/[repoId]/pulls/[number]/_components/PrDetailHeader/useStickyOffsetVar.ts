"use client";

import React from "react";
import { STICKY_OFFSET_VAR } from "@/components/diff-viewer";

/**
 * The PR header is itself `position: sticky; top: 0` in the shell's scroll
 * container, so anything else sticky below it (the smart-diff group headers)
 * must stick under it, not at 0 where the header covers it. This publishes the
 * header's live height as a CSS custom property on its parent, which also
 * contains the tab body.
 */
export function useStickyOffsetVar() {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const publish = () => host.style.setProperty(STICKY_OFFSET_VAR, `${el.offsetHeight}px`);
    publish();
    if (typeof ResizeObserver === "undefined") return () => host.style.removeProperty(STICKY_OFFSET_VAR);
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      host.style.removeProperty(STICKY_OFFSET_VAR);
    };
  }, []);
  return ref;
}
