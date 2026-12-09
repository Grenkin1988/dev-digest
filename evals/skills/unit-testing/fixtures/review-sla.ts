import { randomUUID } from 'node:crypto';

export interface OpenPr {
  number: number;
  openedAt: string;
  reviewedAt: string | null;
}

export type SlaState = 'reviewed' | 'on-track' | 'at-risk' | 'breached';

export interface SlaReport {
  reportId: string;
  pr: number;
  state: SlaState;
  hoursOpen: number;
  dueAt: string;
  checkedAt: string;
}

const HOUR_MS = 60 * 60 * 1000;

export function computeSlaStatus(pr: OpenPr, slaHours = 24): SlaReport {
  const opened = new Date(pr.openedAt).getTime();
  if (Number.isNaN(opened)) {
    throw new Error(`PR #${pr.number}: invalid openedAt "${pr.openedAt}"`);
  }
  const now = Date.now();
  const end = pr.reviewedAt ? new Date(pr.reviewedAt).getTime() : now;
  const hoursOpen = Math.round(((end - opened) / HOUR_MS) * 10) / 10;
  const dueAt = new Date(opened + slaHours * HOUR_MS).toISOString();

  let state: SlaState;
  if (pr.reviewedAt) state = 'reviewed';
  else if (hoursOpen >= slaHours) state = 'breached';
  else if (hoursOpen >= slaHours * 0.75) state = 'at-risk';
  else state = 'on-track';

  return {
    reportId: randomUUID(),
    pr: pr.number,
    state,
    hoursOpen,
    dueAt,
    checkedAt: new Date(now).toISOString(),
  };
}
