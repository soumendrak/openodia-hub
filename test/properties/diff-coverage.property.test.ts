import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  assessDiffCoverage,
  type IstanbulCoverage,
  type IstanbulLocation,
} from "../../src/lib/diff-coverage";

const FILE = "src/lib/sample.ts";
const CWD = "/repo";

type Statement = { start: number; end: number; hits: number };

function coverageOf(statements: Statement[]): IstanbulCoverage {
  const statementMap: Record<string, IstanbulLocation> = {};
  const s: Record<string, number> = {};
  statements.forEach((statement, index) => {
    statementMap[String(index)] = {
      start: { line: statement.start },
      end: { line: statement.end },
    };
    s[String(index)] = statement.hits;
  });
  return { [FILE]: { path: `${CWD}/${FILE}`, statementMap, s } };
}

function uncoveredLines(statements: Statement[], changed: number[]): number[] {
  const result = assessDiffCoverage(
    new Map([[FILE, new Set(changed)]]),
    coverageOf(statements),
    CWD,
  );
  return result.uncovered.map((item) => item.line);
}

const line = fc.integer({ min: 20, max: 80 });
const enclosing = fc.array(
  fc.record({
    before: fc.integer({ min: 1, max: 15 }),
    after: fc.integer({ min: 1, max: 15 }),
    hits: fc.integer({ min: 1, max: 9 }),
  }),
  { maxLength: 4 },
);

describe("assessDiffCoverage properties", () => {
  it("reports an uncovered statement even when covered statements enclose it", () => {
    fc.assert(
      fc.property(line, enclosing, (target, wrappers) => {
        const statements: Statement[] = [
          ...wrappers.map((w) => ({
            start: target - w.before,
            end: target + w.after,
            hits: w.hits,
          })),
          { start: target, end: target, hits: 0 },
        ];
        expect(uncoveredLines(statements, [target])).toEqual([target]);
      }),
      { numRuns: 300 },
    );
  });

  it("reports a line when any statement of the same smallest span is uncovered, in any order", () => {
    fc.assert(
      fc.property(
        line,
        fc.array(fc.integer({ min: 0, max: 5 }), { minLength: 2, maxLength: 5 }),
        fc.nat(),
        (target, hits, rotate) => {
          fc.pre(hits.includes(0));
          const same = hits.map((count) => ({ start: target, end: target, hits: count }));
          const shift = rotate % same.length;
          const rotated = [...same.slice(shift), ...same.slice(0, shift)];
          expect(uncoveredLines(rotated, [target])).toEqual([target]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("treats a line as covered when every statement of the smallest span ran", () => {
    fc.assert(
      fc.property(
        line,
        fc.array(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 5 }),
        enclosing,
        (target, hits, wrappers) => {
          const statements: Statement[] = [
            ...wrappers.map((w) => ({ start: target - w.before, end: target + w.after, hits: 0 })),
            ...hits.map((count) => ({ start: target, end: target, hits: count })),
          ];
          expect(uncoveredLines(statements, [target])).toEqual([]);
        },
      ),
      { numRuns: 300 },
    );
  });
});
