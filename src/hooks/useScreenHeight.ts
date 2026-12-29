"use client";

import { useEffect } from "react";
import { pageHeight } from "@/src/lib/screenHeight";

/** Puts the height of the page into --screen-height where 100dvh is wrong, see pageHeight. */
export function useScreenHeight() {
  useEffect(() => {
    const { style } = document.documentElement;
    const measure = () => {
      const height = pageHeight({
        // Only Safari knows this property, and only touch devices have a home screen.
        standalone: (navigator as { standalone?: boolean }).standalone === true && navigator.maxTouchPoints > 0,
        pageWidth: innerWidth,
        screen: [screen.width, screen.height],
      });
      if (height) style.setProperty("--screen-height", `${height}px`);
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
