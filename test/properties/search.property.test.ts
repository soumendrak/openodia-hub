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
  it("gives the same text when applied twice, for any text", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string({ unit: "binary", maxLength: 40 }),
          fc
            .array(fc.constantFrom("oriya", "Oriya", "ଓଡ଼ିଆ", "_", "-", " ", "x"), { maxLength: 8 })
            .map((parts) => parts.join("")),
        ),
        (value) => {
          const once = normalizeSearch(value);
          expect(normalizeSearch(once)).toBe(once);
        },
      ),
      { numRuns: 1000 },
    );
  });

  it("gives the same text when applied twice, for text with underscores (oriya_, _oriya, fullwidth oriya＿)", () => {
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
  });

  it("returns single-spaced text with no edge spaces", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 40 }), (value) => {
        const out = normalizeSearch(value);
        expect(out).toBe(out.trim());
        expect(out).not.toMatch(/\s{2,}/);
        expect(out).toMatch(/^[a-z0-9\u0B00-\u0B7F ]*$/);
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
  const tokenOf = (document: SearchDocument) =>
    `${document.title} ${document.summary} ${document.keywords.join(" ")}`
      .split(/\s+/)
      .find((token) => token.length >= 3) ?? document.title.split(/\s+/)[0];

  const catalog = (
    query: string,
    allowed: SearchKind[],
    blocked: SearchKind[],
  ): SearchDocument[] => {
    const kinds = [...allowed, ...blocked];
    return kinds.flatMap((kind) =>
      [0, 1].map((n) => {
        const titleHit = kind === allowed[0] && n === 0;
        return {
          id: `${kind}-${n}`,
          kind,
          title: titleHit ? `${query} ${kind} ${n}` : "000",
          summary: titleHit || n === 1 ? "" : query,
          url: "https://example.org/x",
          keywords: titleHit || n === 0 ? [] : [query],
        };
      }),
    );
  };

  it("returns unique ids, best score first, within the limit and the kind filter", () => {
    fc.assert(
      fc.property(
        word,
        fc.uniqueArray(fc.constantFrom(...KINDS), { minLength: 2, maxLength: 4 }),
        fc.integer({ min: 2, max: 3 }),
        fc.integer({ min: 2, max: 2 }),
        (query, kinds, limit, perKindLimit) => {
          const allowed = kinds.slice(0, Math.ceil(kinds.length / 2));
          const blocked = kinds.slice(allowed.length);
          const documents = catalog(query, allowed, blocked);
          expect(tokenOf(documents[0]!)).toBe(query);
          const results = searchDocuments(documents, query, {
            limit,
            kinds: allowed,
            perKindLimit,
          });
          const diversified = allowed.reduce(
            (count, kind) =>
              count + Math.min(documents.filter((d) => d.kind === kind).length, perKindLimit),
            0,
          );
          expect(results.length).toBeGreaterThan(0);
          expect(results.length).toBe(Math.min(limit, diversified));
          expect(new Set(results.map((r) => r.id)).size).toBe(results.length);
          for (const r of results) {
            expect(allowed).toContain(r.kind);
            expect(blocked).not.toContain(r.kind);
            expect(r.score).toBeGreaterThan(0);
          }
          for (const kind of KINDS) {
            expect(results.filter((r) => r.kind === kind).length).toBeLessThanOrEqual(perKindLimit);
          }
          const scores = results.map((r) => r.score);
          expect(results.length).toBeGreaterThan(1);
          expect(new Set(scores).size).toBeGreaterThan(1);
          expect([...scores].sort((x, y) => y - x)).toEqual(scores);
          expect(scores[0]!).toBeGreaterThan(scores[scores.length - 1]!);
        },
      ),
      {
        numRuns: 300,
        examples: [["odia", ["model", "dataset", "page"], 3, 2]],
      },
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

  it("gives a zero score to a typo shorter than four letters that is not an exact or prefix match", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z]{3}$/),
        fc.integer({ min: 0, max: 2 }),
        fc.stringMatching(/^[a-z]$/),
        (field, at, letter) => {
          fc.pre(letter !== field[at]);
          const typo = `${field.slice(0, at)}${letter}${field.slice(at + 1)}`;
          fc.pre(typo !== field && typo !== "dog");
          const document: SearchDocument = {
            id: "x",
            kind: "model",
            title: `${field} dog`,
            summary: "",
            url: "https://example.org/x",
            keywords: [],
          };
          fc.pre(!`${document.title} ${document.summary}`.includes(typo));
          expect(scoreSearchDocument(document, typo)).toBe(0);
          expect(searchDocuments([document], typo)).toEqual([]);
        },
      ),
      { numRuns: 300, examples: [["cat", 0, "b"]] },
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
