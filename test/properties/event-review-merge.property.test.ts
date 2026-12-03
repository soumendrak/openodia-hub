import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mergeReviewedEvents } from "../../src/lib/event-lifecycle";
import type { Event } from "../../src/data/events/types";

const BASE_MS = Date.UTC(2031, 0, 1);
const stamp = (offsetSeconds: number) => new Date(BASE_MS + offsetSeconds * 1000).toISOString();
const second = fc.integer({ min: 0, max: 5_000_000 });

const event = (over: Partial<Event>): Event => ({
  year: "2031",
  date: "January 1",
  title: "Event",
  url: "https://example.org/event",
  type: "Talk",
  community: "Community",
  description: "Description",
  ...over,
});

const TEXT_FIELDS = ["title", "description", "location"] as const;

describe("mergeReviewedEvents properties", () => {
  it("keeps the value whose own field review time is newest, whatever the record-wide times say", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TEXT_FIELDS),
        second,
        second,
        second,
        second,
        (key, previousField, nextField, previousRecord, nextRecord) => {
          fc.pre(previousField !== nextField);
          const previous = event({
            [key]: "previous value",
            reviewedAt: stamp(previousRecord),
            reviewedFields: [key],
            reviewedTimes: { [key]: stamp(previousField) },
          });
          const next = event({
            [key]: "next value",
            reviewedAt: stamp(nextRecord),
            reviewedFields: [key],
            reviewedTimes: { [key]: stamp(nextField) },
          });
          const merged = mergeReviewedEvents(previous, next);
          expect(merged[key]).toBe(nextField > previousField ? "next value" : "previous value");
          expect(merged.reviewedTimes?.[key]).toBe(stamp(Math.max(previousField, nextField)));
        },
      ),
      { numRuns: 300 },
    );
  });

  const reviewedDay = (startField: number, nextStartField: number, nextRecord: number) => {
    const previous = event({
      startDate: "2031-02-01",
      endDate: "2031-02-02",
      reviewedAt: stamp(startField),
      reviewedFields: ["startDate", "endDate"],
      reviewedTimes: { startDate: stamp(startField), endDate: stamp(startField) },
    });
    const next = event({
      startDate: "2031-03-04",
      endDate: "2031-03-05",
      reviewedAt: stamp(nextRecord),
      reviewedFields: ["startDate"],
      reviewedTimes: { startDate: stamp(nextStartField) },
    });
    return mergeReviewedEvents(previous, next);
  };

  it("keeps the reviewed end date when the new start date is not newer for its own field", () => {
    fc.assert(
      fc.property(
        second,
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 1, max: 1000 }),
        (start, back, ahead) => {
          const merged = reviewedDay(start + 1000, start + 1000 - back, start + 1000 + ahead);
          expect(merged.startDate).toBe("2031-02-01");
          expect(merged.endDate).toBe("2031-02-02");
        },
      ),
      { numRuns: 200 },
    );
  });

  it("drops the old reviewed end date when a newer review moves the start date alone", () => {
    fc.assert(
      fc.property(second, fc.integer({ min: 1, max: 1000 }), (start, ahead) => {
        const merged = reviewedDay(start, start + ahead, start + ahead);
        expect(merged.startDate).toBe("2031-03-04");
        expect(merged.endDate).toBe("2031-03-05");
      }),
      { numRuns: 200 },
    );
  });

  it("keeps the reviewed end date when a newer review keeps the same start date", () => {
    fc.assert(
      fc.property(second, fc.integer({ min: 1, max: 1000 }), (start, ahead) => {
        const previous = event({
          startDate: "2031-02-01",
          endDate: "2031-02-02",
          reviewedAt: stamp(start),
          reviewedFields: ["startDate", "endDate"],
          reviewedTimes: { startDate: stamp(start), endDate: stamp(start) },
        });
        const next = event({
          startDate: "2031-02-01",
          endDate: "2031-02-09",
          reviewedAt: stamp(start + ahead),
          reviewedFields: ["startDate"],
          reviewedTimes: { startDate: stamp(start + ahead) },
        });
        const merged = mergeReviewedEvents(previous, next);
        expect(merged.startDate).toBe("2031-02-01");
        expect(merged.endDate).toBe("2031-02-02");
        expect(merged.reviewedFields).toEqual(expect.arrayContaining(["startDate", "endDate"]));
      }),
      { numRuns: 200 },
    );
  });
});
