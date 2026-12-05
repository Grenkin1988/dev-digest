/* DocTree — the repo's docs as a folder tree; clicking a doc selects it. */
"use client";

import React from "react";
import { Icon } from "@devdigest/ui";
import type { TreeNode } from "../../helpers";
import { s } from "./styles";

function Nodes({ nodes, selected, onSelect }: { nodes: TreeNode[]; selected: string | null; onSelect: (path: string) => void }) {
  return (
    <ul style={s.list}>
      {nodes.map((n) =>
        n.kind === "folder" ? (
          <li key={n.path}>
            <details open>
              <summary className="mono" style={s.folder}>
                {n.name}/
              </summary>
              <div style={s.indent}>
                <Nodes nodes={n.children} selected={selected} onSelect={onSelect} />
              </div>
            </details>
          </li>
        ) : (
          <li key={n.doc.path}>
            <button
              type="button"
              className="mono"
              aria-current={selected === n.doc.path ? "true" : undefined}
              aria-label={n.doc.path}
              onClick={() => onSelect(n.doc.path)}
              style={s.doc(selected === n.doc.path)}
            >
              <Icon.FileText size={14} style={s.icon(selected === n.doc.path)} aria-hidden />
              {n.name}
            </button>
          </li>
        ),
      )}
    </ul>
  );
}

export function DocTree({ nodes, selected, onSelect }: { nodes: TreeNode[]; selected: string | null; onSelect: (path: string) => void }) {
  return <Nodes nodes={nodes} selected={selected} onSelect={onSelect} />;
}
