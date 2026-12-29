import { describe, expect, it } from "vitest";
import { pageHeight } from "@/src/lib/screenHeight";

const iphone: [number, number] = [390, 844];

describe("page height", () => {
  it("is the browser's business inside Safari", () => {
    expect(pageHeight({ standalone: false, pageWidth: 390, screen: iphone })).toBeNull();
  });

  it("is the whole screen when started from the home screen, held either way", () => {
    expect(pageHeight({ standalone: true, pageWidth: 390, screen: iphone })).toBe(844);
    expect(pageHeight({ standalone: true, pageWidth: 844, screen: iphone })).toBe(390);
  });

  it("is left alone in an iPad window", () => {
    expect(pageHeight({ standalone: true, pageWidth: 507, screen: [820, 1180] })).toBeNull();
  });
});
