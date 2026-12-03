import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseEventArchiveSearch } from "../../src/lib/event-archive";
import { isPermissive, normalizeSpdx } from "../../src/lib/license";
import {
  MAX_DIRECTORY_QUERY,
  boundDirectoryQuery,
  validateDirectorySearch,
} from "../../src/lib/organizer-directory";
import { normalizeSearch } from "../../src/lib/search";
import {
  refFromSplat,
  refFromUrl,
  refToPath,
  upstreamUrl,
  type ResourceRef,
} from "../../src/lib/resource-id";
import { mergeNonEmpty } from "../../src/lib/utils";

const notModelSegments = [
  "spaces",
  "blog",
  "docs",
  "papers",
  "collections",
  "organizations",
  "datasets",
];
const anything = fc.jsonValue({ maxDepth: 3 });
const word = fc.stringMatching(/^[a-z]{1,8}$/);
const segment = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9_-]{0,9}$/);

describe("directory query properties", () => {
  it("bounds the query and keeps only searchable text, for any router value", () => {
    fc.assert(
      fc.property(anything, (value) => {
        const q = boundDirectoryQuery(value);
        if (q !== undefined) {
          expect(q.length).toBeLessThanOrEqual(MAX_DIRECTORY_QUERY);
          expect(normalizeSearch(q)).not.toBe("");
        }
      }),
      { numRuns: 500 },
    );
  });

  it("returns text without edge whitespace after the length cap (a, 79 spaces, b)", () => {
    fc.assert(
      fc.property(
        word,
        fc.integer({ min: MAX_DIRECTORY_QUERY, max: MAX_DIRECTORY_QUERY + 20 }),
        word,
        (head, gap, tail) => {
          const q = boundDirectoryQuery(`${head}${" ".repeat(gap - head.length)}${tail}`);
          expect(q).toBe(q?.trim());
        },
      ),
      { examples: [["a", MAX_DIRECTORY_QUERY, "b"]] },
    );
  });

  it("keeps a short word whatever the amount of space around it", () => {
    fc.assert(
      fc.property(
        word,
        fc.integer({ min: 0, max: MAX_DIRECTORY_QUERY + 40 }),
        fc.integer({ min: 0, max: MAX_DIRECTORY_QUERY + 40 }),
        (head, before, after) => {
          expect(boundDirectoryQuery(`${" ".repeat(before)}${head}${" ".repeat(after)}`)).toBe(
            head,
          );
        },
      ),
    );
  });

  it("validates any search object without throwing and keeps both keys present", () => {
    fc.assert(
      fc.property(fc.dictionary(fc.constantFrom("q", "kind", "other"), anything), (search) => {
        const result = validateDirectorySearch(search);
        expect(Object.keys(result).sort()).toEqual(["kind", "q"]);
      }),
      { numRuns: 300 },
    );
  });
});

describe("event archive search properties", () => {
  it("returns only valid fields and gives the same result when parsed again", () => {
    fc.assert(
      fc.property(
        fc.dictionary(fc.constantFrom("q", "year", "sort", "community", "type", "x"), anything),
        (search) => {
          const parsed = parseEventArchiveSearch(search);
          expect(parseEventArchiveSearch({ ...parsed })).toEqual(parsed);
          expect(
            Object.keys(parsed).every((k) =>
              ["q", "year", "sort", "community", "type"].includes(k),
            ),
          ).toBe(true);
          if (parsed.year !== undefined) expect(parsed.year).toMatch(/^\d{4}$/);
          if (parsed.q !== undefined) expect(parsed.q.length).toBeLessThanOrEqual(80);
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe("mergeNonEmpty properties", () => {
  const value = fc.oneof(fc.string(), fc.integer(), fc.constant(undefined), fc.constant(null));
  const record = fc.dictionary(fc.constantFrom("a", "b", "c", "d"), value);

  it("never writes an empty value, keeps prior keys, and gives the same result when repeated", () => {
    fc.assert(
      fc.property(record, record, (prev, next) => {
        const prevCopy = structuredClone(prev);
        const merged = mergeNonEmpty(prev, next);
        expect(prev).toEqual(prevCopy);
        for (const key of Object.keys(prev)) expect(key in merged).toBe(true);
        for (const [key, v] of Object.entries(next)) {
          if (v === undefined || v === null || v === "") {
            expect((merged as Record<string, unknown>)[key]).toEqual(
              (prev as Record<string, unknown>)[key],
            );
          } else {
            expect((merged as Record<string, unknown>)[key]).toEqual(v);
          }
        }
        expect(mergeNonEmpty(merged, next)).toEqual(merged);
      }),
      { numRuns: 300 },
    );
  });
});

const unstableIds = ["llama2", "llama3", "llama3.1", "llama3.2", "odbl", "odc-by"];

describe("licence properties", () => {
  const raw = fc.oneof(
    fc.string({ maxLength: 20 }),
    fc.constantFrom(
      "MIT",
      " mit ",
      "Apache-2.0",
      "apache-2.0",
      "CC-BY-4.0",
      "cc-by-sa-4.0",
      "GPL-3.0",
      "NOASSERTION",
      "other",
    ),
  );

  const stableIds = [
    "MIT",
    " mit ",
    "Apache-2.0",
    "apache-2.0",
    "CC-BY-4.0",
    "cc-by-sa-4.0",
    "GPL-3.0",
  ];

  it("canonicalises a stable id to a value that canonicalises to itself", () => {
    fc.assert(
      fc.property(fc.constantFrom(...stableIds), (value) => {
        const once = normalizeSpdx(value);
        expect(once).not.toBe("");
        expect(normalizeSpdx(once)).toBe(once);
      }),
    );
  });

  it("canonicalises every table id to a value that canonicalises to itself (llama2, llama3, llama3.1, llama3.2, odbl, odc-by)", () => {
    fc.assert(
      fc.property(fc.constantFrom(...unstableIds), (value) => {
        const once = normalizeSpdx(value);
        expect(once).not.toBe("");
        expect(normalizeSpdx(once)).toBe(once);
      }),
    );
  });

  it("returns a string for every input, including names Object.prototype has", () => {
    fc.assert(
      fc.property(fc.constantFrom("__proto__", "constructor", "toString", "valueOf"), (value) => {
        expect(typeof normalizeSpdx(value)).toBe("string");
      }),
    );
  });

  it("gives the same id when applied twice, for any text and for the table ids", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string({ maxLength: 20 }),
          fc.constantFrom(...unstableIds, "__proto__", "Llama-3.1"),
        ),
        (value) => {
          const once = normalizeSpdx(value);
          expect(normalizeSpdx(once)).toBe(once);
        },
      ),
    );
  });

  it("never calls an unrecognised licence permissive", () => {
    fc.assert(
      fc.property(raw, (value) => {
        if (normalizeSpdx(value) === "") expect(isPermissive(normalizeSpdx(value))).toBe(false);
      }),
    );
  });
});

describe("resource id properties", () => {
  const ref = fc.oneof(
    fc.record({
      kind: fc.constant("gh" as const),
      id: fc.tuple(segment, segment).map((p) => p.join("/")),
    }),
    fc.record({
      kind: fc.constant("model" as const),
      id: fc.oneof(
        segment,
        fc.tuple(segment, segment).map((p) => p.join("/")),
      ),
    }),
    fc.record({
      kind: fc.constant("dataset" as const),
      id: fc.oneof(
        segment,
        fc.tuple(segment, segment).map((p) => p.join("/")),
      ),
    }),
  ) as fc.Arbitrary<ResourceRef>;

  it("round-trips a ref through its permalink and through its upstream URL", () => {
    fc.assert(
      fc.property(ref, (r) => {
        fc.pre(!(r.kind === "model" && notModelSegments.includes(r.id.split("/")[0])));
        fc.pre(!(r.kind === "gh" && r.id.endsWith(".git")));
        expect(refFromSplat(refToPath(r).slice("/r/".length))).toEqual(r);
        expect(refFromUrl(upstreamUrl(r))).toEqual(r);
      }),
      { numRuns: 500 },
    );
  });

  it("gives every parsed URL a ref that maps back to the same ref", () => {
    const url = fc.oneof(
      fc
        .tuple(segment, segment)
        .map(([a, b]) => `https://github.com/${a}/${b}${b.length % 2 ? ".git" : ""}`),
      fc
        .tuple(segment, segment)
        .filter(([a]) => !notModelSegments.includes(a))
        .map(([a, b]) => `https://huggingface.co/${a}/${b}`),
      fc.tuple(segment, segment).map(([a, b]) => `https://hf.co/datasets/${a}/${b}`),
    );
    fc.assert(
      fc.property(url, (u) => {
        const r = refFromUrl(u);
        expect(r).not.toBeNull();
        expect(refFromUrl(upstreamUrl(r!))).toEqual(r);
      }),
      { numRuns: 300 },
    );
  });

  it("does not treat a Hugging Face Space URL as a model id", () => {
    fc.assert(
      fc.property(segment, segment, (owner, name) => {
        const urls = [
          `https://huggingface.co/spaces/${name}`,
          `https://www.huggingface.co/spaces/${name}`,
          `https://hf.co/spaces/${name}`,
          `https://huggingface.co/spaces/${owner}/${name}`,
        ];
        for (const url of urls) {
          const ref = refFromUrl(url);
          expect(ref).toBeNull();
        }
      }),
      { numRuns: 300, examples: [["owner", "demo"]] },
    );
  });
});
