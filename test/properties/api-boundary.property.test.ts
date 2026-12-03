import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({ fetchWithTimeout: vi.fn() }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}));
vi.mock("../../src/lib/fetch-utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/fetch-utils")>()),
  fetchWithTimeout: harness.fetchWithTimeout,
}));

import { withCors } from "../../src/lib/cors";
import { mapWithConcurrency, settledValues } from "../../src/lib/fetch-utils";

type PypiRoute = { options: { server: { handlers: { GET: () => Promise<Response> } } } };

const CORS_HEADER_NAMES = ["Access-Control-Allow-Origin", "Access-Control-Allow-Methods"];

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("/api/pypi properties", () => {
  it("sends the public CORS headers whatever PyPI answers or however the fetch fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { Route } = await import("../../src/routes/api/pypi");
    const get = (Route as unknown as PypiRoute).options.server.handlers.GET;
    const upstream = fc.oneof(
      fc
        .integer({ min: 300, max: 599 })
        .filter((status) => status !== 304)
        .map((status) => new Response("x", { status })),
      fc.constant(
        new Response(JSON.stringify({ info: { version: "1.0.0", summary: "s" }, releases: {} })),
      ),
      fc.constant(new Error("offline")),
    );
    await fc.assert(
      fc.asyncProperty(upstream, async (answer) => {
        if (answer instanceof Error) harness.fetchWithTimeout.mockRejectedValueOnce(answer);
        else harness.fetchWithTimeout.mockResolvedValueOnce(answer.clone());
        const response = await get();
        expect(response.status).toBe(200);
        for (const name of CORS_HEADER_NAMES)
          expect(response.headers.get(name)).toBe(name.endsWith("Origin") ? "*" : "GET, OPTIONS");
      }),
      { numRuns: 100 },
    );
  });
});

describe("settledValues properties", () => {
  it("returns exactly the fulfilled values, in order, and never throws", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const outcome = fc.oneof(
      fc.record({ ok: fc.constant(true), value: fc.integer() }),
      fc.record({ ok: fc.constant(false), value: fc.integer() }),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(outcome, { maxLength: 20 }), async (outcomes) => {
        const promises = outcomes.map((o) =>
          o.ok ? Promise.resolve(o.value) : Promise.reject(new Error(String(o.value))),
        );
        const expected = outcomes.filter((o) => o.ok).map((o) => o.value);
        expect(await settledValues(promises)).toEqual(expected);
      }),
      { numRuns: 200 },
    );
  });
});

describe("mapWithConcurrency properties", () => {
  it("runs every item once, keeps input order and never exceeds the limit", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer(), { maxLength: 40 }),
        fc.integer({ min: 1, max: 8 }),
        async (items, limit) => {
          let running = 0;
          let peak = 0;
          const calls: number[] = [];
          const out = await mapWithConcurrency(items, limit, async (item) => {
            running += 1;
            peak = Math.max(peak, running);
            calls.push(item);
            await Promise.resolve();
            await Promise.resolve();
            running -= 1;
            return item * 2;
          });
          expect(out).toEqual(items.map((i) => i * 2));
          expect([...calls].sort((a, b) => a - b)).toEqual([...items].sort((a, b) => a - b));
          expect(peak).toBeLessThanOrEqual(limit);
          if (items.length >= limit) expect(peak).toBe(limit);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("withCors properties", () => {
  const headerName = fc.constantFrom(...CORS_HEADER_NAMES, "Content-Type", "X-Test");
  const headerValue = fc.stringMatching(/^[a-z0-9]{1,8}$/);
  const headers = fc.dictionary(headerName, headerValue);

  it("keeps every header the response already set and adds the public ones", async () => {
    await fc.assert(
      fc.asyncProperty(headers, fc.constantFrom(200, 201, 202, 206), async (initial, status) => {
        const wrapped = withCors(new Response("body", { status, headers: initial }));
        for (const [name, value] of Object.entries(initial)) {
          expect(wrapped.headers.get(name)).toBe(value);
        }
        for (const name of CORS_HEADER_NAMES) expect(wrapped.headers.has(name)).toBe(true);
        expect(wrapped.status).toBe(status);
        expect(await wrapped.text()).toBe("body");
      }),
    );
  });

  it("keeps empty-body statuses valid", () => {
    fc.assert(
      fc.property(fc.constantFrom(204, 205, 304), headers, (status, initial) => {
        const wrapped = withCors(new Response(null, { status, headers: initial }));
        expect(wrapped.status).toBe(status);
        expect(wrapped.body).toBeNull();
        expect(wrapped.headers.get("Access-Control-Allow-Origin")).toBe(
          initial["Access-Control-Allow-Origin"] ?? "*",
        );
      }),
    );
  });

  it("gives the same headers when applied twice", () => {
    fc.assert(
      fc.property(headers, (initial) => {
        const once = withCors(new Response("b", { headers: initial }));
        const twice = withCors(once);
        expect([...twice.headers]).toEqual([...once.headers]);
      }),
    );
  });
});
