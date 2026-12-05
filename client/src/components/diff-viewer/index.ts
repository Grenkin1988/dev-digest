/* diff-viewer — unified-diff viewer with optional inline GitHub comments.
   Public surface: the DiffViewer component + the DiffCommentApi contract. */
export { DiffViewer } from "./DiffViewer";
export type { DiffCommentApi } from "./comments";
export type { DiffFindingApi } from "./smart-diff";
export type { DiffNavTarget } from "./helpers";
export { diffTotals } from "./smart-diff";
export { STICKY_OFFSET_VAR } from "./constants";
