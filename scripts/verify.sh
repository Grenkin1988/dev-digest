#!/usr/bin/env bash
#
# DevDigest verify — one command for lint + typecheck + tests, with a SHORT summary.
#
#   scripts/verify.sh                 # quick: only packages touched vs the base (+ uncommitted)
#   scripts/verify.sh --full          # every package (the "run everything" check) + client next build
#   scripts/verify.sh --full --e2e    # ...plus the hermetic e2e (Docker; slow)
#   scripts/verify.sh server client   # just these packages
#   scripts/verify.sh --base HEAD~3   # quick mode against another base
#   scripts/verify.sh --dry-run       # print what would run, run nothing
#   scripts/verify.sh --bootstrap     # install missing deps of every package (fresh worktree), run nothing
#
# Before running, every package a check needs must have its own real node_modules (a fresh
# git worktree has none; a junction/symlink to another checkout breaks ESLint plugin
# resolution). Missing deps stop the run with exit 2; --bootstrap installs them from each
# package's lockfile (pnpm-lock.yaml → pnpm install --frozen-lockfile, else npm ci).
#
# Why: agents that run `pnpm test` themselves pull the whole log into their context, and
# every later turn re-sends it. This script keeps the full logs on disk in .verify/ and
# prints only pass/fail per check plus the first failing lines. /sdd-run-lite runs it from
# the main session and hands .verify/summary.md to the reviewer.
#
# Exit code: 0 when every check passed, 1 when any failed, 2 on bad usage or missing deps.
# Server *.it.test.ts need Docker Postgres; without it those tests fail (said in the summary).

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/.verify"
# evals: only its `typecheck` runs here (it has no lint/test script; `eval*` call a real model).
ALL_PKGS=(server client reviewer-core mcp-server e2e evals)

full=0; e2e=0; dry=0; bootstrap=0; base=""; pkgs=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --full) full=1 ;;
    --bootstrap) bootstrap=1 ;;
    --e2e) e2e=1 ;;
    --dry-run) dry=1 ;;
    --base) base="${2:-}"; shift ;;
    -h|--help) sed -n '2,24p' "$0"; exit 0 ;;
    -*) echo "verify: unknown option $1" >&2; exit 2 ;;
    *) pkgs+=("$1") ;;
  esac
  shift
done

cd "$ROOT" || exit 2

# --- dependencies -------------------------------------------------------------------
# A package's deps are usable only as a real node_modules directory: a fresh worktree has
# none, and a junction/symlink to another checkout breaks ESLint plugin resolution.
deps_ok() { [[ -d "$1/node_modules" && ! -L "$1/node_modules" ]]; }
install_deps() {
  local p=$1
  if [[ -L "$p/node_modules" ]]; then
    # Remove only the link, never the target's files: non-recursive `rm` handles a symlink;
    # a Windows junction needs cmd's `rmdir` (never `rm -r`, which would empty the target).
    rm "$p/node_modules" 2>/dev/null || cmd //c "rmdir $(cygpath -w "$ROOT/$p/node_modules")" >/dev/null
  fi
  echo "verify: installing deps in $p"
  if [[ -f "$p/pnpm-lock.yaml" ]]; then
    (cd "$p" && pnpm install --frozen-lockfile) >"$OUT/$p-install.log" 2>&1
  else
    (cd "$p" && npm ci) >"$OUT/$p-install.log" 2>&1
  fi || { echo "verify: install failed in $p — see .verify/$p-install.log" >&2; return 1; }
}

if [[ $bootstrap -eq 1 ]]; then
  mkdir -p "$OUT"; rc=0
  for p in "${ALL_PKGS[@]}"; do deps_ok "$p" || install_deps "$p" || rc=1; done
  [[ $rc -eq 0 ]] && echo "verify: every package has its deps installed"
  exit $rc
fi

# --- which packages -----------------------------------------------------------------
run_claude_tests=0
if [[ $full -eq 1 ]]; then
  pkgs=("${ALL_PKGS[@]}"); run_claude_tests=1; mode="full"
elif [[ ${#pkgs[@]} -gt 0 ]]; then
  mode="packages"
else
  mode="quick"
  if [[ -z "$base" ]]; then
    base="$(git merge-base HEAD origin/main 2>/dev/null || git merge-base HEAD main 2>/dev/null || echo HEAD)"
  fi
  changed="$( { git diff --name-only "$base"...HEAD 2>/dev/null; git status --porcelain | cut -c4-; } | sort -u)"
  for p in "${ALL_PKGS[@]}"; do
    grep -q "^$p/" <<<"$changed" && pkgs+=("$p")
  done
  grep -q '^\.claude/' <<<"$changed" && run_claude_tests=1
fi

for p in "${pkgs[@]}"; do
  [[ -f "$p/package.json" ]] || { echo "verify: unknown package '$p'" >&2; exit 2; }
done

# Packages whose deps the checks need: each checked package, reviewer-core for server (the
# server compiles reviewer-core source through a path alias), and the whole stack for e2e.
need=("${pkgs[@]}")
[[ " ${pkgs[*]} " == *" server "* ]] && need+=(reviewer-core)
[[ $e2e -eq 1 ]] && need+=(server client reviewer-core e2e)
missing=()
for p in $(printf '%s\n' "${need[@]}" | awk '!seen[$0]++'); do deps_ok "$p" || missing+=("$p"); done
if [[ ${#missing[@]} -gt 0 ]]; then
  echo "verify: no real node_modules in: ${missing[*]} (fresh worktree, or a link to another checkout)." >&2
  echo "verify: run scripts/verify.sh --bootstrap first, then re-run this command." >&2
  [[ $dry -eq 1 ]] || exit 2
fi

has_script() { node -e "process.exit(require('./$1/package.json').scripts?.['$2'] ? 0 : 1)"; }

# Checks as "pkg|script" (e2e: typecheck only; its flows run only with --e2e).
checks=()
for p in "${pkgs[@]}"; do
  for s in lint typecheck test; do
    [[ $p == e2e && $s != typecheck ]] && continue
    has_script "$p" "$s" && checks+=("$p|$s")
  done
done
# --full also builds the client: tsc/vitest/lint resolve imports differently from Next/webpack,
# so a module-resolution break only shows in a real build (client/INSIGHTS.md 2026-12-12).
[[ $full -eq 1 ]] && [[ " ${pkgs[*]} " == *" client "* ]] && has_script client build && checks+=("client|build")
[[ $e2e -eq 1 ]] && checks+=("e2e|e2e:hermetic")
[[ $run_claude_tests -eq 1 ]] && checks+=(".claude|node --test")

if [[ ${#checks[@]} -eq 0 ]]; then
  echo "verify ($mode${base:+, base ${base:0:12}}): nothing to check — no package changed."
  exit 0
fi

if [[ $dry -eq 1 ]]; then
  echo "verify ($mode${base:+, base ${base:0:12}}) would run:"
  for c in "${checks[@]}"; do echo "  ${c%%|*}: ${c#*|}"; done
  exit 0
fi

# --- run ------------------------------------------------------------------------------
mkdir -p "$OUT"
rm -f "$OUT"/*.log
summary="$OUT/summary.md"
failed=0
rows=(); details=()

for c in "${checks[@]}"; do
  pkg="${c%%|*}"; script="${c#*|}"
  log="$OUT/${pkg#.}-${script//[^a-z0-9]/-}.log"
  start=$SECONDS
  # `next build` writes .next/, the same directory `pnpm dev` serves from: building under a
  # running dev server breaks it. Skip (visibly, not as a pass) when :3000 answers.
  if [[ $pkg == client && $script == build ]] && curl -s -o /dev/null --max-time 2 http://localhost:3000; then
    result="SKIP (dev server on :3000 shares .next/; stop it and re-run, or run cd client && pnpm build later)"
    rows+=("| $pkg | \`$script\` | $result | 0s |")
    printf '%-14s %-16s %s\n' "$pkg" "$script" "$result"
    continue
  fi
  if [[ $pkg == .claude ]]; then
    node --test $(find .claude -name '*.test.mjs' -not -path '*/node_modules/*' | sort) >"$log" 2>&1
  elif [[ $pkg == e2e && $script == e2e:hermetic ]]; then
    # Call the script through bash, not `pnpm run`: on Windows pnpm hands the script path to
    # cmd.exe, which fails with "'..' is not recognized".
    bash scripts/e2e.sh >"$log" 2>&1
  else
    (cd "$pkg" && pnpm run --silent "$script") >"$log" 2>&1
  fi
  rc=$?
  secs=$((SECONDS - start))
  if [[ $rc -eq 0 ]]; then
    result="pass"
    count="$(grep -Eo 'Tests +[0-9]+ passed|# pass [0-9]+' "$log" | tail -1 | sed 's/^# //')"
    [[ -n "$count" ]] && result="pass ($count)"
  else
    failed=1; result="FAIL (exit $rc)"
    # Failing test names first, every one (up to 60), so a caller can pass exact names on
    # instead of a count: vitest "FAIL file > suite > test" and "× test", node:test "not ok".
    # Prefer "FAIL file > test" (has the path); fall back to "×"/"✗" lines (other reporters).
    names_re='^[[:space:]]*(FAIL |not ok [0-9])'
    grep -qE "$names_re" "$log" || names_re='^[[:space:]]*(×|✗)'
    tests="$(grep -E "$names_re" "$log" | sed -E 's/^[[:space:]]+//' | awk '!seen[$0]++')"
    ntests="$(grep -c . <<<"$tests")"
    tests="$(head -n 60 <<<"$tests")"
    # Then the first error lines that are not test-name lines: tsc, eslint, assertion, env.
    excerpt="$(grep -E '( error |error TS|AssertionError|Error:|ECONNREFUSED|Expected|Received)' "$log" | grep -vE '^[[:space:]]*(FAIL |×|✗|not ok [0-9])' | head -n 15)"
    [[ -z "$tests" && -z "$excerpt" ]] && excerpt="$(tail -n 15 "$log")"
    details+=("### $pkg · $script" "Log: \`.verify/$(basename "$log")\`")
    if [[ -n "$tests" ]]; then
      [[ $ntests -gt 60 ]] && tests+=$'\n'"… $((ntests - 60)) more in the log"
      details+=("Failing tests:" '```' "$tests" '```')
    fi
    [[ -n "$excerpt" ]] && details+=("First errors:" '```' "$excerpt" '```')
    details+=("")
  fi
  rows+=("| $pkg | \`$script\` | $result | ${secs}s |")
  printf '%-14s %-16s %s\n' "$pkg" "$script" "$result"
done

{
  echo "# Verify summary"
  echo
  echo "Mode: $mode${base:+ · base \`${base:0:12}\`} · $(date -u +%Y-%m-%dT%H:%M:%SZ) · HEAD \`$(git rev-parse --short HEAD)\`"
  echo "Verdict: $([[ $failed -eq 0 ]] && echo 'all pass' || echo 'FAILURES')"
  echo
  echo "| Package | Check | Result | Time |"
  echo "|---------|-------|--------|------|"
  printf '%s\n' "${rows[@]}"
  echo
  if [[ ${#details[@]} -gt 0 ]]; then
    echo "## Failures (failing test names, then first errors; full logs in .verify/)"
    echo
    printf '%s\n' "${details[@]}"
  fi
} >"$summary"

echo "summary: .verify/summary.md"
exit $failed
