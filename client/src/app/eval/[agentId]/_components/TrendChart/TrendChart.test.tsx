import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalDatasetChange, EvalTrendPointDto } from "@devdigest/shared";
import evalMessages from "../../../../../../messages/en/eval.json";
import { TrendChart } from "./TrendChart";

const NOW = new Date("2026-12-12T12:00:00Z");

function point(over: Partial<EvalTrendPointDto> = {}): EvalTrendPointDto {
  return {
    run_id: "r1",
    ran_at: "2026-12-10T09:40:00Z",
    agent_version: 5,
    dataset_version: 3,
    recall: 0.82,
    precision: 0.71,
    citation_accuracy: 0.95,
    ...over,
  };
}

function renderChart(points: EvalTrendPointDto[], changes: EvalDatasetChange[] = []) {
  return render(
    <NextIntlClientProvider locale="en" now={NOW} timeZone="UTC" messages={{ eval: evalMessages }}>
      <TrendChart points={points} datasetChanges={changes} />
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe("TrendChart tooltip (AC-46)", () => {
  const POINTS = [
    point({ run_id: "r1", ran_at: "2026-12-08T10:00:00Z", agent_version: 4, recall: 0.7, precision: 0.6, citation_accuracy: 0.9 }),
    point({ run_id: "r2" }),
  ];

  it("opens on focus with ran-at, agent version, dataset version and the three scores, and closes on blur", () => {
    renderChart(POINTS);
    expect(screen.queryByRole("tooltip")).toBeNull();
    const second = screen.getAllByRole("img", { name: /agent v5/ })[0]!;
    expect(second).toHaveAttribute("tabindex", "0");
    fireEvent.focus(second);
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("Dec 10, 2026, 9:40 AM · agent v5 · dataset v3 · Recall 82% · Precision 71% · Citation 95%");
    fireEvent.blur(second);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("opens on hover, shows the hovered run's values and closes on mouse leave", () => {
    renderChart(POINTS);
    const first = screen.getAllByRole("img", { name: /agent v4/ })[0]!;
    fireEvent.mouseEnter(first);
    expect(screen.getByRole("tooltip")).toHaveTextContent("agent v4 · dataset v3 · Recall 70% · Precision 60% · Citation 90%");
    fireEvent.mouseLeave(first);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("closes on Escape while a point has focus", () => {
    renderChart(POINTS);
    const first = screen.getAllByRole("img", { name: /agent v4/ })[0]!;
    fireEvent.focus(first);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.keyDown(first, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("shows n/a for a metric the run has no value for, never 0%", () => {
    renderChart([point({ recall: null })]);
    expect(screen.getByRole("img", { name: /Recall n\/a/ })).toBeInTheDocument();
  });
});

describe("TrendChart dataset versions and legend (AC-45, AC-47)", () => {
  it("AC-47: a range that spans two dataset versions shows the warning and a labelled marker", () => {
    renderChart(
      [point({ run_id: "r1", dataset_version: 2 }), point({ run_id: "r2", dataset_version: 3, ran_at: "2026-12-11T10:00:00Z" })],
      [{ index: 1, from: 2, to: 3 }],
    );
    expect(screen.getByRole("alert")).toHaveTextContent("This range spans 2 dataset versions");
    expect(screen.getByText("dataset v2 → v3")).toBeInTheDocument();
  });

  it("AC-47: one dataset version shows no warning and no marker", () => {
    renderChart([point({ run_id: "r1" }), point({ run_id: "r2", ran_at: "2026-12-11T10:00:00Z" })]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/dataset v\d → v\d/)).toBeNull();
  });

  it("AC-45: has a legend naming the three series, and an empty message with no counted run", () => {
    const first = renderChart([point()]);
    const legend = screen.getByRole("list", { name: "Series" });
    expect(legend).toHaveTextContent("Recall");
    expect(legend).toHaveTextContent("Precision");
    expect(legend).toHaveTextContent("Citation");
    first.unmount();
    renderChart([]);
    expect(screen.getByText("No counted runs in this range.")).toBeInTheDocument();
  });
});
