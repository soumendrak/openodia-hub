import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { events, parseEventDateRange } from "../../src/data/events";
import { preciseDate } from "../../src/lib/event-lifecycle";
import { eventUrlKey } from "../../src/lib/event-url";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

describe("checked-in event data", () => {
  it("holds events to check", () => {
    expect(events.length).toBeGreaterThan(50);
  });

  it("gives every event a precise start day and, when present, an end day that is not earlier", () => {
    for (const event of events) {
      expect(preciseDate(event.startDate), event.title).toBe(true);
      if (event.endDate !== undefined) {
        expect(preciseDate(event.endDate), event.title).toBe(true);
        expect(event.endDate >= event.startDate!, event.title).toBe(true);
      }
    }
  });

  it("keeps the year field equal to the year of the start day", () => {
    for (const event of events) expect(event.startDate!.slice(0, 4), event.title).toBe(event.year);
  });

  it.fails(
    "gives no two events the same destination key (counterexample: seven TFUG Bhubaneswar events share https://www.tfugbbsr.in/event)",
    () => {
      const keys = events.map((event) => eventUrlKey(event.url));
      expect(keys.length - new Set(keys).size).toBe(0);
    },
  );

  it("serves only absolute https event links", () => {
    for (const event of events) {
      expect(new URL(event.url).protocol, event.title).toBe("https:");
      if (event.joinUrl) expect(new URL(event.joinUrl).protocol, event.title).toBe("https:");
    }
  });

  it("lists events newest year first and, within a year, newest start day first", () => {
    for (let i = 1; i < events.length; i++) {
      const previous = events[i - 1];
      const current = events[i];
      expect(Number(previous.year) >= Number(current.year)).toBe(true);
      if (previous.year === current.year) {
        expect(previous.startDate! >= current.startDate!).toBe(true);
      }
    }
  });
});

describe("parseEventDateRange properties", () => {
  const year = fc.integer({ min: 2020, max: 2035 });
  const month = fc.integer({ min: 0, max: 11 });
  const dayOfMonth = fc.integer({ min: 1, max: 31 });
  const daysInMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

  it("reads a single day as the same start and end day", () => {
    fc.assert(
      fc.property(year, month, dayOfMonth, (y, m, d) => {
        fc.pre(d <= daysInMonth(y, m));
        const range = parseEventDateRange(`${d} ${MONTHS[m]} ${y}`, String(y));
        expect(day(range.start!)).toBe(
          `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        );
        expect(day(range.end!)).toBe(day(range.start!));
      }),
      {
        numRuns: 300,
        examples: [
          [2024, 1, 29],
          [2020, 0, 31],
          [2026, 4, 31],
        ],
      },
    );
  });

  it("reads a same-month range with either dash as start then end", () => {
    fc.assert(
      fc.property(
        year,
        month,
        dayOfMonth,
        dayOfMonth,
        fc.constantFrom("-", "–", "—"),
        (y, m, a, b, dash) => {
          fc.pre(a <= daysInMonth(y, m) && b <= daysInMonth(y, m));
          const [first, last] = a <= b ? [a, b] : [b, a];
          const range = parseEventDateRange(`${first}${dash}${last} ${MONTHS[m]} ${y}`, String(y));
          expect(range.start!.getDate()).toBe(first);
          expect(range.end!.getDate()).toBe(last);
          expect(range.start!.getMonth()).toBe(m);
          expect(range.end!.getMonth()).toBe(m);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("reads a multi-month range in one year as the given start and end day and month", () => {
    fc.assert(
      fc.property(year, month, month, dayOfMonth, dayOfMonth, (y, m1, m2, d1, d2) => {
        fc.pre(m1 < m2);
        fc.pre(d1 <= daysInMonth(y, m1) && d2 <= daysInMonth(y, m2));
        const range = parseEventDateRange(
          `${d1} ${MONTHS[m1]} - ${d2} ${MONTHS[m2]} ${y}`,
          String(y),
        );
        expect(range.start!.getFullYear()).toBe(y);
        expect(range.end!.getFullYear()).toBe(y);
        expect(range.start!.getMonth()).toBe(m1);
        expect(range.end!.getMonth()).toBe(m2);
        expect(range.start!.getDate()).toBe(d1);
        expect(range.end!.getDate()).toBe(d2);
      }),
      { numRuns: 300 },
    );
  });

  it("puts the end of a range that crosses the new year in the year after the event year", () => {
    fc.assert(
      fc.property(year, month, month, dayOfMonth, dayOfMonth, (y, m1, m2, d1, d2) => {
        fc.pre(m1 > m2);
        fc.pre(d1 <= daysInMonth(y, m1) && d2 <= daysInMonth(y + 1, m2));
        const range = parseEventDateRange(
          `${d1} ${MONTHS[m1]} - ${d2} ${MONTHS[m2]} ${y}`,
          String(y),
        );
        expect(range.start!.getTime()).toBeLessThanOrEqual(range.end!.getTime());
        expect(range.start!.getFullYear()).toBe(y);
        expect(range.end!.getFullYear()).toBe(y + 1);
        expect([range.start!.getMonth(), range.start!.getDate()]).toEqual([m1, d1]);
        expect([range.end!.getMonth(), range.end!.getDate()]).toEqual([m2, d2]);
      }),
      { numRuns: 300, examples: [[2026, 11, 0, 28, 3]] },
    );
  });

  it("keeps a range inside the stated year when both ends are in the same month", () => {
    fc.assert(
      fc.property(year, month, dayOfMonth, dayOfMonth, (y, m, d1, d2) => {
        fc.pre(d1 <= d2 && d2 <= daysInMonth(y, m));
        const range = parseEventDateRange(
          `${d1} ${MONTHS[m]} - ${d2} ${MONTHS[m]} ${y}`,
          String(y),
        );
        expect(range.start!.getFullYear()).toBe(y);
        expect(range.end!.getFullYear()).toBe(y);
      }),
      { numRuns: 300 },
    );
  });
});
