import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { dedupeEventsByUrl, eventUrlKey } from "../../src/lib/event-url";

const slug = fc
  .stringMatching(/^[a-z0-9][a-z0-9-]{0,12}$/)
  .filter((value) => !value.startsWith("cohost-"));
const queryKey = fc.constantFrom(
  "a",
  "b",
  "id",
  "utm_source",
  "utm_medium",
  "fbclid",
  "gclid",
  "ref",
);
const query = fc.array(fc.tuple(queryKey, fc.stringMatching(/^[a-z0-9]{0,4}$/)), { maxLength: 4 });

const gdgUrlFrom = (idArb: typeof slug) =>
  fc
    .tuple(
      idArb,
      fc.boolean(),
      fc.boolean(),
      fc.option(idArb, { nil: undefined }),
      query,
      fc.boolean(),
    )
    .map(([id, trailing, upper, cohost, params, fragment]) => {
      const host = upper ? "GDG.Community.Dev" : "gdg.community.dev";
      const path = `/events/details/${id}${cohost ? `/cohost-${cohost}` : ""}${trailing ? "/" : ""}`;
      const search = params.length ? `?${params.map(([k, v]) => `${k}=${v}`).join("&")}` : "";
      return `https://${host}${path}${search}${fragment ? "#section" : ""}`;
    });

const gdgUrl = gdgUrlFrom(slug);
const shortGdgUrl = gdgUrlFrom(fc.constantFrom("a", "b", "c"));

const keyOf = (url: string) => eventUrlKey(url);

describe("eventUrlKey properties", () => {
  it("gives the same key when applied to its own output", () => {
    fc.assert(
      fc.property(gdgUrl, (url) => {
        expect(keyOf(keyOf(url))).toBe(keyOf(url));
      }),
      { numRuns: 500 },
    );
  });

  it("ignores fragments, tracking parameters, trailing slashes, host case and a cohost suffix", () => {
    fc.assert(
      fc.property(slug, slug, (id, chapter) => {
        const plain = `https://gdg.community.dev/events/details/${id}`;
        const noisy = `https://GDG.community.dev/events/details/${id}/cohost-${chapter}/?utm_source=x&fbclid=y&gclid=z#top`;
        expect(keyOf(noisy)).toBe(keyOf(plain));
        expect(keyOf(`${plain}/`)).toBe(keyOf(plain));
      }),
      { numRuns: 300 },
    );
  });

  it("ignores the order of query parameters", () => {
    const uniqueQuery = fc.uniqueArray(fc.tuple(queryKey, fc.stringMatching(/^[a-z0-9]{0,4}$/)), {
      selector: ([name]) => name,
      maxLength: 4,
    });
    fc.assert(
      fc.property(slug, uniqueQuery, fc.nat(), (id, params, rotate) => {
        const shift = params.length ? rotate % params.length : 0;
        const rotated = [...params.slice(shift), ...params.slice(0, shift)];
        const build = (list: typeof params) =>
          `https://example.org/${id}${list.length ? `?${list.map(([k, v]) => `${k}=${v}`).join("&")}` : ""}`;
        expect(keyOf(build(rotated))).toBe(keyOf(build(params)));
      }),
      { numRuns: 300 },
    );
  });

  it("gives the same key when applied to its own output for text that is not a URL ('a/ #b')", () => {
    const pieces = fc
      .array(fc.constantFrom("a", "b", "/", " ", "#", "?", "\n", "\t", ".", "https://", "a.b"), {
        maxLength: 10,
      })
      .map((parts) => parts.join(""));
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 12 }), pieces), (text) => {
        expect(keyOf(keyOf(text))).toBe(keyOf(text));
      }),
      { numRuns: 1000, examples: [["a/ #b"], ["https://a #"]] },
    );
  });

  it("strips every cohost suffix after the id, so stacked suffixes give the same key as none, also for ids that start with cohost-", () => {
    const eventId = fc.oneof(
      slug,
      slug.map((value) => `cohost-${value}`),
    );
    fc.assert(
      fc.property(
        eventId,
        fc.array(
          fc.tuple(
            fc.constantFrom("/", "//"),
            fc.constantFrom("cohost-", "Cohost-", "COHOST-"),
            slug,
          ),
          { minLength: 1, maxLength: 3 },
        ),
        fc.constantFrom("", "/", "//"),
        (id, chapters, trailing) => {
          const base = `https://gdg.community.dev/events/details/${id}`;
          const stacked = `${base}${chapters.map(([gap, prefix, chapter]) => `${gap}${prefix}${chapter}`).join("")}${trailing}`;
          expect(keyOf(stacked)).toBe(keyOf(base));
          expect(keyOf(base)).toBe(base);
        },
      ),
      {
        numRuns: 300,
        examples: [
          [
            "x",
            [
              ["/", "cohost-", "a"],
              ["/", "cohost-", "b"],
            ],
            "",
          ],
          [
            "cohost-a",
            [
              ["/", "COHOST-", "b"],
              ["//", "cohost-", "c"],
            ],
            "//",
          ],
        ],
      },
    );
  });

  it("keeps a cohost segment that sits in the middle of the path", () => {
    expect(keyOf("https://gdg.community.dev/events/details/x/cohost-a/y")).toBe(
      "https://gdg.community.dev/events/details/x/cohost-a/y",
    );
    fc.assert(
      fc.property(slug, slug, slug, (id, chapter, after) => {
        const url = `https://gdg.community.dev/events/details/${id}/cohost-${chapter}/${after}`;
        expect(keyOf(url)).toBe(url);
      }),
      { numRuns: 300, examples: [["x", "a", "y"]] },
    );
  });

  it("keeps a bare cohost- segment at the end of the path", () => {
    expect(keyOf("https://gdg.community.dev/events/details/x/cohost-")).toBe(
      "https://gdg.community.dev/events/details/x/cohost-",
    );
    fc.assert(
      fc.property(slug, fc.constantFrom("", "/"), (id, trailing) => {
        const bare = `https://gdg.community.dev/events/details/${id}/cohost-`;
        expect(keyOf(`${bare}${trailing}`)).toBe(bare);
      }),
      { numRuns: 300, examples: [["x", ""]] },
    );
  });

  it("strips a trailing cohost suffix when /events/details is not at the start of the path", () => {
    expect(keyOf("https://gdg.community.dev/chapter/events/details/cohost-a")).toBe(
      "https://gdg.community.dev/chapter/events/details",
    );
    fc.assert(
      fc.property(
        fc.array(slug, { minLength: 1, maxLength: 2 }),
        slug,
        fc.constantFrom("", "/"),
        (prefix, chapter, trailing) => {
          const head = `https://gdg.community.dev/${prefix.join("/")}/events/details`;
          expect(keyOf(`${head}/cohost-${chapter}${trailing}`)).toBe(head);
        },
      ),
      { numRuns: 300, examples: [[["chapter"], "a", ""]] },
    );
  });
});

describe("dedupeEventsByUrl properties", () => {
  const item = fc.record({ url: shortGdgUrl, tag: fc.integer() });
  const items = fc.oneof(
    fc.array(item, { maxLength: 3 }),
    fc.array(item, { minLength: 4, maxLength: 20 }),
  );

  it("keeps the first of each destination, in order, and is a no-op when repeated", () => {
    fc.assert(
      fc.property(items, (list) => {
        const out = dedupeEventsByUrl(list);
        const keys = out.map((item) => keyOf(item.url));
        expect(new Set(keys).size).toBe(keys.length);
        expect(new Set(keys)).toEqual(new Set(list.map((item) => keyOf(item.url))));
        for (const item of out) {
          const firstIndex = list.findIndex(
            (candidate) => keyOf(candidate.url) === keyOf(item.url),
          );
          expect(list[firstIndex]).toBe(item);
        }
        expect(dedupeEventsByUrl(out)).toEqual(out);
      }),
      { numRuns: 300 },
    );
  });
});
