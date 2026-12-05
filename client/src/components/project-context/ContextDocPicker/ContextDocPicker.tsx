/* ContextDocPicker — the repo's docs as a checklist: tick to attach (appended at the
   end), drag or ArrowUp/ArrowDown on the handle to reorder, Detach for a path that no
   longer exists, Preview under the list. Every change calls `onSave` with the full new
   ordered path list. Presentational: the caller owns the data (doc list, preview), the
   filter text and the (optimistic) save, and passes the preview as `children`. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import type { AttachedDoc, ProjectDocList } from "@devdigest/shared";
import { moveItem } from "@/lib/reorder";
import { LIST_CAP } from "../constants";
import { toggleAttached, visibleRows } from "../helpers";
import { DocRow } from "./_components/DocRow";
import { s } from "./styles";

/** The doc list as the caller loaded it. `serverFiltered` = the server already narrowed it to the typed filter. */
export interface DocPickerSource {
  data: ProjectDocList | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  serverFiltered: boolean;
}

export function ContextDocPicker({
  attached,
  onSave,
  source,
  q,
  onQChange,
  previewPath,
  onPreviewChange,
  children,
}: {
  attached: AttachedDoc[];
  onSave: (paths: string[]) => void;
  source: DocPickerSource;
  q: string;
  onQChange: (q: string) => void;
  previewPath: string | null;
  onPreviewChange: (path: string | null) => void;
  /** The preview of `previewPath`, rendered under the list. */
  children?: React.ReactNode;
}) {
  const t = useTranslations("context");
  const [dragPath, setDragPath] = React.useState<string | null>(null);
  const [overPath, setOverPath] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState("");
  const { data } = source;

  if (source.isLoading || (!data && !source.isError)) return <Skeleton height={160} />;
  if (source.isError || !data) {
    return <ErrorState title={t("picker.loadError")} onRetry={source.onRetry} />;
  }
  if (data.state === "not_available") {
    return <EmptyState icon="GitBranch" title={t("notCloned")} />;
  }

  const paths = attached.map((a) => a.path);
  const rows = visibleRows(data.docs, attached, q, source.serverFiltered);
  const canReorder = q.trim() === "";

  const move = (path: string, delta: number) => {
    const from = paths.indexOf(path);
    const next = moveItem(paths, from, from + delta);
    if (next === paths) return;
    onSave(next);
    setAnnouncement(
      t("picker.moved", { name: path.slice(path.lastIndexOf("/") + 1), pos: next.indexOf(path) + 1, total: next.length }),
    );
  };
  const drop = (target: string) => {
    if (dragPath && dragPath !== target) onSave(moveItem(paths, paths.indexOf(dragPath), paths.indexOf(target)));
    setDragPath(null);
    setOverPath(null);
  };

  return (
    <div style={s.wrap}>
      <div style={s.search}>
        <Icon.Search size={13} style={s.searchIcon} aria-hidden />
        <input
          value={q}
          onChange={(e) => onQChange(e.target.value)}
          placeholder={t("picker.filterPlaceholder")}
          aria-label={t("picker.filterPlaceholder")}
          style={s.searchInput}
        />
      </div>

      {data.docs.length === 0 && attached.length === 0 && q === "" ? (
        <div style={s.note}>{t("empty", { roots: data.search_roots.join(", ") })}</div>
      ) : rows.length === 0 ? (
        <div style={s.note}>{t("picker.noMatch")}</div>
      ) : (
        rows.map((row) => (
          <DocRow
            key={row.path}
            row={row}
            canReorder={canReorder}
            previewing={previewPath === row.path}
            drag={{
              dragging: dragPath === row.path,
              over: overPath === row.path && dragPath !== row.path,
              onStart: () => setDragPath(row.path),
              onOver: () => setOverPath(row.path),
              onDrop: () => drop(row.path),
              onEnd: () => {
                setDragPath(null);
                setOverPath(null);
              },
            }}
            onToggle={() => onSave(toggleAttached(paths, row.path))}
            onMove={(delta) => move(row.path, delta)}
            onPreview={() => onPreviewChange(previewPath === row.path ? null : row.path)}
          />
        ))
      )}

      {data.truncated && <div style={s.note}>{t("picker.truncated", { shown: Math.min(LIST_CAP, data.total), total: data.total })}</div>}
      {previewPath && children}
      <div aria-live="polite" role="status" style={s.srOnly}>
        {announcement}
      </div>
    </div>
  );
}
