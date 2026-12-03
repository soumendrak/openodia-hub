import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHAPTERS } from "../../src/routes/api/events";
import { eventUrlKey } from "../../src/lib/event-url";
import { UPSERT_SQL, syncEventsToD1, type D1Like } from "../../src/lib/events-store";

const D1_MAX_BOUND_PARAMETERS = 100;
const D1_FREE_QUERIES_PER_INVOCATION = 50;

const fixtureUrl = (i: number) => {
  const base = `https://gdg.community.dev/events/details/e-${i}`;
  if (i % 3 === 0) return `${base}/`;
  if (i % 3 === 1) return `${base}/cohost-x?utm_source=x`;
  return `${base}?utm_source=x`;
};

const eventsPage = (count: number) =>
  `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        prerenderData: {
          upcomingEvents: {
            results: Array.from({ length: count }, (_, i) => ({
              title: `Event ${i}`,
              start_date: "2031-01-01T10:00:00Z",
              url: fixtureUrl(i),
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
  const upsertRows: { id: string; url: string }[] = [];
  let prepared = 0;
  const statement = (query: string) => {
    const self = {
      bind: (...values: unknown[]) => {
        binds.push(values.length);
        if (query === UPSERT_SQL) {
          const rows = JSON.parse(String(values[0])) as unknown[][];
          for (const row of rows) {
            upsertRows.push({ id: String(row[0]), url: String(row[1]) });
          }
        }
        return self;
      },
      run: async () => ({}),
      all: async () => ({ results: [] }),
    };
    return self;
  };
  const db: D1Like = {
    prepare: (query: string) => {
      prepared += 1;
      return statement(query);
    },
    batch: async () => ({}),
  };
  return { db, binds, prepared: () => prepared, upsertRows };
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
  const { db, binds, prepared, upsertRows } = recordingDb();
  const result = await syncEventsToD1(db);
  return {
    upserted: result.upserted,
    maxBound: Math.max(0, ...binds),
    prepared: prepared(),
    upsertRows,
  };
}

const options = { numRuns: 12, examples: [[99], [100], [101], [260]] as [number][] };

describe("syncEventsToD1 properties", () => {
  it("stores every event it reads at any event count", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 260 }), async (count) => {
        const expectedRows = Array.from({ length: count }, (_, i) => {
          const url = fixtureUrl(i);
          return { id: eventUrlKey(url), url };
        });
        const result = await syncWith(count);
        expect(result.upserted).toBe(count);
        expect(result.upsertRows).toEqual(expectedRows);
        for (const row of expectedRows) expect(row.id).not.toBe(row.url);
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
