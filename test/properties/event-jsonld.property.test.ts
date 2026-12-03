import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { eventListSchema, offerAvailable, serializeJsonLd } from "../../src/lib/jsonld";

type Input = Parameters<typeof eventListSchema>[0][number];

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 19_800_000;

const instant = fc.integer({ min: Date.UTC(2024, 0, 1), max: Date.UTC(2032, 11, 31) });
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const istDay = (ms: number) => isoDay(ms + IST_OFFSET_MS);
const text = fc.string({ minLength: 1, maxLength: 12 }).filter((s) => s.trim().length > 0);
const httpsUrl = text.map((s) => `https://example.org/${encodeURIComponent(s)}`);

const base = (over: Partial<Input>): Input => ({
  name: "Event",
  url: "https://example.org/event-page",
  description: "Description",
  startDate: "2030-01-01",
  ...over,
});

const item = (e: Input, now: Date) =>
  eventListSchema([e], now).itemListElement[0].item as Record<string, unknown>;

describe("Event JSON-LD properties", () => {
  const freeFlag = fc.constantFrom(true, false, undefined);

  it("emits a free offer exactly while the IST calendar day has not passed the event end, and only when the event is free", () => {
    fc.assert(
      fc.property(instant, fc.integer({ min: -3, max: 3 }), freeFlag, (ms, shift, free) => {
        const endDate = istDay(ms + shift * DAY_MS);
        const offered = "offers" in item(base({ startDate: endDate, free }), new Date(ms));
        expect(offered).toBe(free === true && endDate >= istDay(ms));
      }),
      { numRuns: 500 },
    );
  });

  it("keeps a free offer on a later day of a multi-day event, and only when the event is free", () => {
    fc.assert(
      fc.property(
        instant,
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 0, max: 10 }),
        freeFlag,
        (ms, daysBefore, daysAfter, free) => {
          const startDate = istDay(ms - daysBefore * DAY_MS);
          const endDate = istDay(ms + daysAfter * DAY_MS);
          const today = istDay(ms);
          expect(startDate < today).toBe(true);
          expect(today <= endDate).toBe(true);
          const offered = "offers" in item(base({ startDate, endDate, free }), new Date(ms));
          expect(offered).toBe(free === true);
        },
      ),
      { numRuns: 400 },
    );
  });

  it("never publishes the event info page as the virtual attendance URL", () => {
    fc.assert(
      fc.property(fc.option(httpsUrl, { nil: undefined }), httpsUrl, (joinUrl, url) => {
        const location = item(base({ url, joinUrl, location: "Online" }), new Date(0)).location as {
          "@type": string;
          url?: string;
        };
        expect(location["@type"]).toBe("VirtualLocation");
        expect(location.url).toBe(joinUrl);
      }),
      { numRuns: 300 },
    );
  });

  it("omits the virtual attendance URL when joinUrl is empty", () => {
    fc.assert(
      fc.property(httpsUrl, (url) => {
        const location = item(base({ url, joinUrl: "", location: "online" }), new Date(0)).location;
        expect(location).toEqual({ "@type": "VirtualLocation" });
      }),
      { numRuns: 100 },
    );
  });

  it("sets the offer url only from a non-empty registration url", () => {
    const registration = fc.oneof(
      fc.constant(undefined),
      fc.record({
        state: fc.constant("open" as const),
        url: fc.option(httpsUrl, { nil: undefined }),
      }),
      fc.record({ state: fc.constant("open" as const), url: fc.constant("") }),
    );
    fc.assert(
      fc.property(registration, httpsUrl, (reg, url) => {
        const offers = item(base({ url, free: true, registration: reg }), new Date(0)).offers as {
          url?: string;
        };
        expect(offers).toBeDefined();
        expect(offers.url).toBe(reg?.url ? reg.url : undefined);
      }),
      { numRuns: 300 },
    );
  });

  it("emits no offer unless the event is free, scheduled, and registration is unreviewed or open", () => {
    const lifecycle = fc.constantFrom("scheduled", "postponed", "cancelled");
    const registration = fc.constantFrom(
      undefined,
      "unknown",
      "not-open",
      "open",
      "closed",
      "sold-out",
      "waitlist",
    );
    fc.assert(
      fc.property(lifecycle, registration, freeFlag, (state, regState, free) => {
        const e = base({
          free,
          lifecycle: {
            state,
            evidenceUrl: "https://example.org/e",
            verifiedAt: "2030-01-01T00:00:00Z",
          },
          registration: regState && { state: regState },
        });
        const available = state === "scheduled" && (regState === undefined || regState === "open");
        expect(offerAvailable(e)).toBe(available);
        expect("offers" in item(e, new Date(0))).toBe(free === true && available);
      }),
    );
  });

  it("serializes any text without a raw less-than sign and parses back to the same data", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 40 }), (s) => {
        const data = { name: s, nested: { list: [s, `</script>${s}`] } };
        const out = serializeJsonLd(data);
        expect(out).not.toContain("<");
        expect(JSON.parse(out)).toEqual(data);
      }),
      { numRuns: 500 },
    );
  });
});
