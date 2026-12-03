import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { computeFacets, type FacetDef, type Selection } from "../../src/lib/facets";

type Item = { id: number; license: string[]; task: string[]; size: string[] };

const VOCAB = {
  license: ["MIT", "Apache-2.0", "GPL-3.0"],
  task: ["translation", "ner", "asr", "qa"],
  size: ["small", "large"],
} as const;

const DEFS: FacetDef<Item>[] = [
  { key: "license", title: "License", values: (i) => i.license },
  { key: "task", title: "Task", values: (i) => i.task },
  { key: "size", title: "Size", values: (i) => i.size },
];

const subset = (values: readonly string[], maxLength: number) =>
  fc.uniqueArray(fc.constantFrom(...values), { maxLength });

const items = fc
  .array(
    fc.record({
      license: subset(VOCAB.license, 2),
      task: subset(VOCAB.task, 3),
      size: subset(VOCAB.size, 1),
    }),
    { maxLength: 25 },
  )
  .map((rows) => rows.map((row, id) => ({ id, ...row })));

const selection = fc
  .record({
    license: subset(VOCAB.license, 3),
    task: subset(VOCAB.task, 4),
    size: subset(VOCAB.size, 2),
  })
  .map(
    (chosen): Selection => ({
      license: new Set(chosen.license),
      task: new Set(chosen.task),
      size: new Set(chosen.size),
    }),
  );

const searchModulus = fc.integer({ min: 1, max: 3 });

describe("computeFacets properties", () => {
  it("makes every shown count equal or lower bound what selecting that option returns", () => {
    fc.assert(
      fc.property(items, selection, searchModulus, (list, chosen, modulus) => {
        const search = (item: Item) => item.id % modulus !== 1;
        const { options } = computeFacets(list, DEFS, chosen, search);
        for (const def of DEFS) {
          for (const option of options[def.key]) {
            const next: Selection = {
              ...chosen,
              [def.key]: new Set([...chosen[def.key], option.value]),
            };
            const returned = computeFacets(list, DEFS, next, search).filtered.length;
            if (chosen[def.key].has(option.value) || chosen[def.key].size > 0) {
              expect(returned).toBeGreaterThanOrEqual(option.count);
            } else {
              expect(returned).toBe(option.count);
            }
          }
        }
      }),
      { numRuns: 400 },
    );
  });

  it("returns only items that match the search and every selected facet", () => {
    fc.assert(
      fc.property(items, selection, (list, chosen) => {
        const { filtered } = computeFacets(list, DEFS, chosen);
        for (const item of filtered) {
          for (const def of DEFS) {
            const picked = chosen[def.key];
            if (picked.size > 0) expect(def.values(item).some((v) => picked.has(v))).toBe(true);
          }
        }
      }),
    );
  });

  it("lists options with no reachable item after every reachable option", () => {
    fc.assert(
      fc.property(items, selection, (list, chosen) => {
        const { options } = computeFacets(list, DEFS, chosen);
        for (const def of DEFS) {
          const counts = options[def.key].map((o) => o.count);
          const firstZero = counts.indexOf(0);
          if (firstZero >= 0) expect(counts.slice(firstZero).every((c) => c === 0)).toBe(true);
        }
      }),
    );
  });

  it("keeps the same option values when a selection changes", () => {
    fc.assert(
      fc.property(items, selection, selection, (list, first, second) => {
        const valuesOf = (chosen: Selection) =>
          Object.fromEntries(
            DEFS.map((def) => [
              def.key,
              computeFacets(list, DEFS, chosen)
                .options[def.key].map((o) => o.value)
                .sort(),
            ]),
          );
        expect(valuesOf(first)).toEqual(valuesOf(second));
      }),
    );
  });
});
