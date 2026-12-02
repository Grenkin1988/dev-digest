import { INDEX_STATUS_FAILED, INDEX_STATUS_PARTIAL } from './constants.js';
import type {
  BlastDegradation,
  BlastGrouped,
  BlastIndexState,
  BlastInput,
  BlastStats,
} from './types.js';

/** Pure: no I/O, no clock. */

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** One-line, template-built summary (no LLM). */
export function buildSummary(stats: BlastStats, changedCount: number): string {
  if (stats.callers === 0) {
    return `${plural(changedCount, 'changed symbol', 'changed symbols')}, no downstream callers found.`;
  }
  return (
    `${plural(stats.symbols, 'changed symbol reaches', 'changed symbols reach')} ` +
    `${plural(stats.callers, 'caller', 'callers')}, ` +
    `${plural(stats.endpoints, 'endpoint', 'endpoints')} and ${plural(stats.crons, 'cron', 'crons')}.`
  );
}

/**
 * Flat facade result -> per-symbol groups.
 *  - callers are grouped by `viaSymbol`;
 *  - a caller that sits in the declaring file of the symbol it reaches is
 *    dropped (the persistent path does not guarantee self-exclusion);
 *  - endpoints/crons of a group = de-duplicated union of `factsByFile` over its callers;
 *  - `other_endpoints` = facade endpoints not attributable to any group;
 *  - groups sort by max caller rank desc, caller count desc, symbol name.
 */
export function groupBlast(input: BlastInput): BlastGrouped {
  const declFiles = new Map<string, Set<string>>();
  for (const s of input.changedSymbols) {
    const files = declFiles.get(s.name);
    if (files) files.add(s.file);
    else declFiles.set(s.name, new Set([s.file]));
  }

  const byVia = new Map<string, BlastInput['callers']>();
  for (const c of input.callers) {
    if (declFiles.get(c.viaSymbol)?.has(c.file)) continue; // self-reference
    const arr = byVia.get(c.viaSymbol);
    if (arr) arr.push(c);
    else byVia.set(c.viaSymbol, [c]);
  }

  const facts = input.factsByFile ?? {};
  const groups = [...byVia.entries()].map(([symbol, callers]) => {
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const c of callers) {
      for (const e of facts[c.file]?.endpoints ?? []) endpoints.add(e);
      for (const j of facts[c.file]?.crons ?? []) crons.add(j);
    }
    return {
      symbol,
      maxRank: Math.max(...callers.map((c) => c.rank)),
      callers: callers.map((c) => ({ name: c.symbol, file: c.file, line: c.line })),
      endpoints_affected: [...endpoints],
      crons_affected: [...crons],
    };
  });
  groups.sort(
    (a, b) =>
      b.maxRank - a.maxRank ||
      b.callers.length - a.callers.length ||
      a.symbol.localeCompare(b.symbol),
  );

  const attributed = new Set(groups.flatMap((g) => g.endpoints_affected));
  const otherEndpoints = input.impactedEndpoints.filter((e) => !attributed.has(e));
  const allCrons = new Set(groups.flatMap((g) => g.crons_affected));

  const stats: BlastStats = {
    symbols: input.changedSymbols.length,
    callers: groups.reduce((n, g) => n + g.callers.length, 0),
    endpoints: attributed.size + new Set(otherEndpoints).size,
    crons: allCrons.size,
  };

  return {
    changed_symbols: input.changedSymbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind })),
    downstream: groups.map(({ maxRank: _maxRank, ...g }) => g),
    other_endpoints: [...new Set(otherEndpoints)],
    stats,
  };
}

/** First match wins (see the module README for the table). */
export function resolveDegradation(
  blast: BlastInput,
  state: BlastIndexState,
  enabled: boolean,
): BlastDegradation {
  if (!enabled) return { degraded: true, reason: 'flag_off' };
  if (state.status === INDEX_STATUS_FAILED) return { degraded: true, reason: 'index_failed' };
  if (state.degradedReason) return { degraded: true, reason: state.degradedReason };
  if (blast.degraded) return { degraded: true, reason: blast.reason ?? 'no_data' };
  if (state.status === INDEX_STATUS_PARTIAL) return { degraded: true, reason: 'index_partial' };
  return { degraded: false, reason: null };
}
