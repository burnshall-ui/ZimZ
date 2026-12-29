"use client";

import { useEffect } from "react";

/**
 * Started from the home screen, an iPhone reports a page height that is short by
 * the status bar, although the page reaches below it. That leaves an empty strip
 * at the bottom. There the real height goes into --screen-height, everywhere
 * else the variable stays unset and 100dvh applies.
 */
export function useScreenHeight() {
  useEffect(() => {
    // Only Apple's touch devices know this property.
    if (!(navigator as { standalone?: boolean }).standalone || navigator.maxTouchPoints === 0) return;
    const { style } = document.documentElement;
    const measure = () => {
      // screen keeps its upright numbers when the phone is turned
      const sides = [screen.width, screen.height].sort((a, b) => a - b);
      const full = innerHeight > innerWidth ? sides[1] : sides[0];
      const missing = full - innerHeight;
      if (missing > 0 && missing < 100) style.setProperty("--screen-height", `${full}px`);
      else style.removeProperty("--screen-height");
    };
    measure();
    addEventListener("resize", measure);
    addEventListener("pageshow", measure);
    return () => {
      removeEventListener("resize", measure);
      removeEventListener("pageshow", measure);
      style.removeProperty("--screen-height");
    };
  }, []);
}
