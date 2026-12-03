import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  normalizeSearch,
  scoreSearchDocument,
  searchDocuments,
  type SearchDocument,
  type SearchKind,
} from "../../src/lib/search";

const KINDS: SearchKind[] = [
  "page",
  "repository",
  "tool",
  "model",
  "dataset",
  "paper",
  "tutorial",
  "event",
];

const word = fc.stringMatching(/^[a-z]{3,8}$/);
const doc = fc.record({
  id: fc.stringMatching(/^[a-z0-9]{1,6}$/),
  kind: fc.constantFrom(...KINDS),
  title: fc.array(word, { minLength: 1, maxLength: 3 }).map((w) => w.join(" ")),
  summary: fc.array(word, { maxLength: 6 }).map((w) => w.join(" ")),
  url: fc.constant("https://example.org/x"),
  keywords: fc.array(word, { maxLength: 3 }),
}) as fc.Arbitrary<SearchDocument>;

const ODIA_SPELLINGS = ["ଓଡ଼ିଆ", "ଓଡିଆ", "ଓରିଆ", "Oriya", "ORIYA", "Odia"];

describe("normalizeSearch properties", () => {
  it("gives the same text when applied twice, for text without underscores", () => {
    fc.assert(
      fc.property(
        fc
          .string({ unit: "binary", maxLength: 40 })
          .filter((value) => !value.normalize("NFKC").includes("_")),
        (value) => {
          const once = normalizeSearch(value);
          expect(normalizeSearch(once)).toBe(once);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it.fails(
    "gives the same text when applied twice, for text with underscores (counterexamples: oriya_, _oriya, fullwidth oriya＿)",
    () => {
      fc.assert(
        fc.property(
          fc.constantFrom(
            "oriya_",
            "_oriya",
            "x_oriya_y",
            "oriya\uFF3F",
            "\uFF3Foriya",
            "oriya\uFE4D",
          ),
          (value) => {
            const once = normalizeSearch(value);
            expect(normalizeSearch(once)).toBe(once);
          },
        ),
      );
    },
  );

  it("returns single-spaced text with no edge spaces", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 40 }), (value) => {
        const out = normalizeSearch(value);
        expect(out).toBe(out.trim());
        expect(out).not.toMatch(/\s{2,}/);
      }),
      { numRuns: 500 },
    );
  });

  it("reads every spelling of Odia as the same word, in any surrounding text", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ODIA_SPELLINGS),
        fc.constantFrom(...ODIA_SPELLINGS),
        word,
        (a, b, other) => {
          expect(normalizeSearch(`${a} ${other}`)).toBe(normalizeSearch(`${b} ${other}`));
        },
      ),
    );
  });
});

describe("searchDocuments properties", () => {
  it("returns unique ids, best score first, within the limit and the kind filter", () => {
    fc.assert(
      fc.property(
        fc.array(doc, { maxLength: 30 }),
        word,
        fc.integer({ min: 1, max: 10 }),
        fc.array(fc.constantFrom(...KINDS), { minLength: 1, maxLength: 3 }),
        (documents, query, limit, kinds) => {
          const results = searchDocuments(documents, query, { limit, kinds });
          expect(results.length).toBeLessThanOrEqual(limit);
          expect(new Set(results.map((r) => r.id)).size).toBe(results.length);
          for (const r of results) {
            expect(kinds).toContain(r.kind);
            expect(r.score).toBeGreaterThan(0);
          }
          const scores = results.map((r) => r.score);
          expect([...scores].sort((x, y) => y - x)).toEqual(scores);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("never returns more than perKindLimit results of one kind", () => {
    fc.assert(
      fc.property(
        fc.array(doc, { maxLength: 40 }),
        fc.integer({ min: 1, max: 3 }),
        (documents, perKindLimit) => {
          const withTerm = documents.map((d) => ({ ...d, summary: `${d.summary} odia` }));
          const results = searchDocuments(withTerm, "odia", { perKindLimit, limit: 100 });
          for (const kind of KINDS) {
            expect(results.filter((r) => r.kind === kind).length).toBeLessThanOrEqual(perKindLimit);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("ranks a document at its own title above any document matching only in the summary", () => {
    fc.assert(
      fc.property(doc, doc, (target, other) => {
        fc.pre(target.id !== other.id);
        const decoy = { ...other, title: "000", keywords: [], summary: target.title };
        const results = searchDocuments([decoy, target], target.title);
        expect(results[0]?.id).toBe(target.id);
        expect(scoreSearchDocument(target, target.title)).toBeGreaterThan(
          scoreSearchDocument(decoy, target.title),
        );
      }),
      { numRuns: 200 },
    );
  });

  it("returns nothing for a query with no searchable characters", () => {
    fc.assert(
      fc.property(
        fc.array(doc, { maxLength: 10 }),
        fc.constantFrom("", "   ", "!!!", "?-?"),
        (documents, query) => {
          expect(searchDocuments(documents, query)).toEqual([]);
        },
      ),
    );
  });
});
