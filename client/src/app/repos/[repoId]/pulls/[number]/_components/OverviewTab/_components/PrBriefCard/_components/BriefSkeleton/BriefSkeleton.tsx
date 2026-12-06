"use client";

import React from "react";
import { Skeleton } from "@devdigest/ui";

const boxStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 8 };

/** Placeholder bars shown while the brief loads or generates. */
export function BriefSkeleton() {
  return (
    <div style={boxStyle} data-testid="brief-skeleton">
      <Skeleton height={16} width="90%" />
      <Skeleton height={16} width="65%" />
      <Skeleton height={16} width="78%" />
    </div>
  );
}
