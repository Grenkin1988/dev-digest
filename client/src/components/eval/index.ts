/* components/eval — the eval UI shared by the agent Evals tab, the skill Evals tab and the
   /eval dashboard. Named exports only (no `export *`). */
export { EvalSuitePanel, type EvalSuiteFeatures } from "./EvalSuitePanel";
export { CompareView } from "./CompareView";
export { MetricTiles, type TileSparklines } from "./MetricTiles";
export { RunHistory } from "./RunHistory";
export { RunResults } from "./RunResults";
export { canCompare, formatMetric, toggleSelected } from "./helpers";
