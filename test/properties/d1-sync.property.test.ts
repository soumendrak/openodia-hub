import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAPTERS } from "../../src/routes/api/events";
import { syncEventsToD1, type D1Like } from "../../src/lib/events-store";

const D1_MAX_BOUND_PARAMETERS = 100;
const D1_FREE_QUERIES_PER_INVOCATION = 50;

const eventsPage = (count: number) =>
  `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        prerenderData: {
          upcomingEvents: {
            results: Array.from({ length: count }, (_, i) => ({
              title: `Event ${i}`,
              start_date: "2031-01-01T10:00:00Z",
              url: `https://gdg.community.dev/events/details/e-${i}`,
            })),
            count,
            links: { next: null },
          },
          pastEvents: { results: [], count: 0, links: { next: null } },
        },
      },
    },
  })}</script>`;

function recordingDb() {
  const binds: number[] = [];
  let prepared = 0;
  const statement = () => {
    const self = {
      bind: (...values: unknown[]) => {
        binds.push(values.length);
        return self;
      },
      run: async () => ({}),
      all: async () => ({ results: [] }),
    };
    return self;
  };
  const db: D1Like = {
    prepare: () => {
      prepared += 1;
      return statement();
    },
    batch: async () => ({}),
  };
  return { db, binds, prepared: () => prepared };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function syncWith(count: number) {
  const firstSlug = CHAPTERS[0].slug;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const body = String(input).includes(`/${firstSlug}/`) ? eventsPage(count) : eventsPage(0);
      return new Response(body, { status: 200 });
    }),
  );
  const { db, binds, prepared } = recordingDb();
  const result = await syncEventsToD1(db);
  return { upserted: result.upserted, maxBound: Math.max(0, ...binds), prepared: prepared() };
}

const options = { numRuns: 12, examples: [[99], [100], [101], [260]] as [number][] };

describe("syncEventsToD1 properties", () => {
  it("stores every event it reads at any event count", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 260 }), async (count) => {
        expect((await syncWith(count)).upserted).toBe(count);
      }),
      options,
    );
  }, 60_000);

  it("never binds more parameters to one statement than D1 allows", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 260 }), async (count) => {
        expect((await syncWith(count)).maxBound).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMETERS);
      }),
      options,
    );
  }, 60_000);

  it("never prepares more statements than the D1 query budget allows", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 260 }), async (count) => {
        expect((await syncWith(count)).prepared).toBeLessThanOrEqual(
          D1_FREE_QUERIES_PER_INVOCATION,
        );
      }),
      options,
    );
  }, 60_000);
});
