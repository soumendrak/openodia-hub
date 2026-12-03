import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { getISTDateString } from "../../src/lib/ist-date";

const IST_OFFSET_MS = 19_800_000;
const instant = fc.integer({ min: Date.UTC(2024, 0, 1), max: Date.UTC(2032, 11, 31) });

describe("getISTDateString properties", () => {
  it("returns the Asia/Kolkata calendar day at every instant", () => {
    fc.assert(
      fc.property(instant, (ms) => {
        expect(getISTDateString(new Date(ms))).toBe(
          new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10),
        );
      }),
      { numRuns: 500 },
    );
  });

  it("never moves backwards as time moves forward", () => {
    fc.assert(
      fc.property(instant, fc.integer({ min: 0, max: 400 * 86_400_000 }), (ms, delta) => {
        expect(getISTDateString(new Date(ms + delta)) >= getISTDateString(new Date(ms))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
