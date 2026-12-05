/* Pure helpers for the Project Context page. */
import type { IndexStatus, ProjectDoc } from "@devdigest/shared";

export type TreeNode =
  | { kind: "folder"; name: string; path: string; children: TreeNode[] }
  | { kind: "doc"; name: string; doc: ProjectDoc };

/** Group doc paths into a folder tree: files first, then sub-folders, each sorted by name. */
export function groupByFolder(docs: ProjectDoc[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const doc of docs) {
    const parts = doc.path.split("/");
    let level = root;
    let acc = "";
    for (const part of parts.slice(0, -1)) {
      acc = acc ? `${acc}/${part}` : part;
      let folder = level.find((n): n is Extract<TreeNode, { kind: "folder" }> => n.kind === "folder" && n.name === part);
      if (!folder) {
        folder = { kind: "folder", name: part, path: acc, children: [] };
        level.push(folder);
      }
      level = folder.children;
    }
    level.push({ kind: "doc", name: parts[parts.length - 1]!, doc });
  }
  return sortTree(root);
}

function sortTree(nodes: TreeNode[]): TreeNode[] {
  const byName = (a: TreeNode, b: TreeNode) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const docs = nodes.filter((n) => n.kind === "doc").sort(byName);
  const folders = nodes
    .filter((n): n is Extract<TreeNode, { kind: "folder" }> => n.kind === "folder")
    .sort(byName)
    .map((f) => ({ ...f, children: sortTree(f.children) }));
  return [...docs, ...folders];
}

export type IndexView = "never" | "running" | "done" | "error";

/** Collapse the contract's status enum (it also carries the repo-intel values) to what the bar shows. */
export function indexView(status: IndexStatus["status"] | undefined): IndexView {
  switch (status) {
    case "running":
    case "cloning":
    case "parsing":
    case "embedding":
      return "running";
    case "done":
      return "done";
    case "error":
      return "error";
    default:
      return "never";
  }
}

export type Ago = { key: "now" } | { key: "minutes" | "hours" | "days"; count: number };

/** How long before `now` an ISO timestamp was, as a message key plus count. */
export function agoOf(iso: string, now: number): Ago {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return { key: "now" };
  if (minutes < 60) return { key: "minutes", count: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { key: "hours", count: hours };
  return { key: "days", count: Math.floor(hours / 24) };
}
