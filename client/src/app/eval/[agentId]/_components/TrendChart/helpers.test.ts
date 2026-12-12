import { describe, it, expect } from "vitest";
import type { EvalTrendPointDto } from "@devdigest/shared";
import { changeXs, datasetVersionCount, linePath, seriesCoords, xAt, yAt } from "./helpers";

const point = (over: Partial<EvalTrendPointDto> = {}): EvalTrendPointDto => ({
  run_id: "r",
  ran_at: "2026-12-01T10:00:00Z",
  agent_version: 1,
  dataset_version: 1,
  recall: 0.5,
  precision: 0.5,
  citation_accuracy: 0.5,
  ...over,
});

describe("scales (AC-45)", () => {
  it("spreads the runs evenly from the left edge to the right edge of the plot", () => {
    expect(xAt(0, 3, 40, 600)).toBe(40);
    expect(xAt(1, 3, 40, 600)).toBe(340);
    expect(xAt(2, 3, 40, 600)).toBe(640);
  });

  it("puts a lone run in the middle of the plot", () => {
    expect(xAt(0, 1, 40, 600)).toBe(340);
  });

  it("maps 0% to the bottom and 100% to the top of the single y axis", () => {
    expect(yAt(0, 10, 200)).toBe(210);
    expect(yAt(1, 10, 200)).toBe(10);
    expect(yAt(0.5, 10, 200)).toBe(110);
  });
});

describe("seriesCoords / linePath (AC-45)", () => {
  it("skips runs with no value for the metric but keeps the run's x", () => {
    const pts = [point({ recall: 0.2 }), point({ recall: null }), point({ recall: 1 })];
    const coords = seriesCoords(pts, "recall", { left: 0, width: 200, top: 0, height: 100 });
    expect(coords).toEqual([
      { index: 0, x: 0, y: 80 },
      { index: 2, x: 200, y: 0 },
    ]);
  });

  it("draws one path through the coordinates, and none for fewer than two", () => {
    expect(linePath([{ index: 0, x: 0, y: 80 }, { index: 1, x: 100, y: 0 }])).toBe("M0,80 L100,0");
    expect(linePath([{ index: 0, x: 0, y: 80 }])).toBe("");
    expect(linePath([])).toBe("");
  });
});

describe("dataset changes (AC-47)", () => {
  it("places a change marker halfway between the run before and the run after the change", () => {
    expect(changeXs([{ index: 2, from: 2, to: 3 }], 3, 0, 200)).toEqual([{ x: 150, from: 2, to: 3 }]);
  });

  it("counts the distinct dataset versions of the runs in range", () => {
    expect(datasetVersionCount([])).toBe(0);
    expect(datasetVersionCount([point({ dataset_version: 3 }), point({ dataset_version: 3 })])).toBe(1);
    expect(datasetVersionCount([point({ dataset_version: 2 }), point({ dataset_version: 3 })])).toBe(2);
  });
});
