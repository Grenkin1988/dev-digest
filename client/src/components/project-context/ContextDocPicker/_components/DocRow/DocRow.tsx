/* DocRow — one doc in the picker: drag handle (also ArrowUp/ArrowDown), checkbox,
   name, type, token estimate or "too large", Preview, and Detach for a missing path. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { PickerRow } from "../../../helpers";
import { s } from "./styles";

export interface DocRowDrag {
  dragging: boolean;
  over: boolean;
  onStart: () => void;
  onOver: () => void;
  onDrop: () => void;
  onEnd: () => void;
}

export function DocRow({
  row,
  canReorder,
  previewing,
  drag,
  onToggle,
  onMove,
  onPreview,
}: {
  row: PickerRow;
  canReorder: boolean;
  previewing: boolean;
  drag: DocRowDrag;
  onToggle: () => void;
  onMove: (delta: number) => void;
  onPreview: () => void;
}) {
  const t = useTranslations("context");
  const draggable = row.attached && !row.missing && canReorder;
  const blocked = row.tooLarge && !row.attached;

  return (
    <div
      data-testid="context-doc-row"
      draggable={draggable}
      onDragStart={() => draggable && drag.onStart()}
      onDragOver={(e) => {
        if (draggable) {
          e.preventDefault();
          drag.onOver();
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (draggable) drag.onDrop();
      }}
      onDragEnd={drag.onEnd}
      style={s.row(row.attached, drag.dragging, drag.over, row.missing)}
    >
      <button
        type="button"
        disabled={!draggable}
        aria-label={t("picker.reorder", { path: row.path })}
        title={t("picker.reorder", { path: row.path })}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            onMove(e.key === "ArrowUp" ? -1 : 1);
          }
        }}
        style={s.handle(draggable)}
      >
        <Icon.Menu size={15} aria-hidden />
      </button>
      {row.missing ? (
        <Icon.AlertTriangle size={14} style={{ color: "var(--warn)" }} aria-hidden />
      ) : (
        <input
          type="checkbox"
          checked={row.attached}
          disabled={blocked}
          onChange={onToggle}
          aria-label={row.path}
        />
      )}
      <span className="mono" style={s.name}>
        {row.missing ? row.path : row.name}
      </span>
      {!row.missing && row.folder && (
        <span className="mono" style={s.folder}>
          {row.folder}
        </span>
      )}
      {row.type && <Badge color="var(--text-muted)">{row.type}</Badge>}
      <span style={s.spacer} />
      {row.missing ? (
        <>
          <span style={s.warn}>{t("picker.missing")}</span>
          <button type="button" style={s.linkBtn} aria-label={t("picker.detachAria", { path: row.path })} onClick={onToggle}>
            {t("picker.detach")}
          </button>
        </>
      ) : (
        <>
          {row.tooLarge ? (
            <span style={s.warn}>{t("picker.tooLarge")}</span>
          ) : (
            row.tokens != null && <span style={s.meta}>{t("picker.tokens", { count: row.tokens })}</span>
          )}
          <button
            type="button"
            style={s.linkBtn}
            aria-pressed={previewing}
            aria-label={t("picker.previewAria", { path: row.path })}
            onClick={onPreview}
          >
            {t("picker.preview")}
          </button>
        </>
      )}
    </div>
  );
}
