#!/usr/bin/env node
// Applies the deterministic graders (type: regex | file_exists) of every case to
// a Skill Creator iteration directory, without a model. LLM graders are listed as
// "llm (not run)". Usage: node run-code-graders.mjs <iteration-dir> [--write]
// A config dir may hold run-1/, run-2/, ... (each with outputs/). Per run: target "files" = the *.ts files in outputs/, target "trace" and
// "last_message" = outputs/vitest-output.txt (the run's test output).
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const evalsDir = path.dirname(new URL(import.meta.url).pathname);
const [iterDir, flag] = process.argv.slice(2);
if (!iterDir) { console.error('usage: node run-code-graders.mjs <iteration-dir> [--write]'); process.exit(2); }

function parseGrader(file) {
  const text = readFileSync(file, 'utf8');
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2];
    if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1).replace(/''/g, "'");
    meta[kv[1]] = v;
  }
  return { name: path.basename(file, '.md'), ...meta, text: m[2].trim() };
}

function grade(g, outDir) {
  if (g.type === 'file_exists') {
    const ok = existsSync(path.join(outDir, g.path));
    return { passed: ok, evidence: `${g.path} ${ok ? 'found' : 'missing'}` };
  }
  if (g.type !== 'regex') return null;
  const src = g.target === 'files'
    ? readdirSync(outDir).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(path.join(outDir, f), 'utf8')).join('\n')
    : existsSync(path.join(outDir, 'vitest-output.txt')) ? readFileSync(path.join(outDir, 'vitest-output.txt'), 'utf8') : '';
  const re = new RegExp(g.pattern, (g.flags ?? '') + 'g');
  const hits = [...src.matchAll(re)];
  const match = g.match ?? 'contains';
  let passed;
  if (match === 'contains') passed = hits.length > 0;
  else if (match === 'not_contains') passed = hits.length === 0;
  else passed = hits.length === Number(match.split(':')[1]);
  const first = hits[0]?.[0].replace(/\s+/g, ' ').slice(0, 80);
  return { passed, evidence: `regex ${match} on ${g.target}: ${hits.length} match(es)${first ? ` - first: "${first}"` : ''}` };
}

for (const c of readdirSync(evalsDir).filter((d) => existsSync(path.join(evalsDir, d, 'graders')))) {
  const graders = readdirSync(path.join(evalsDir, c, 'graders')).sort().map((f) => parseGrader(path.join(evalsDir, c, 'graders', f)));
  for (const cfg of ['with_skill', 'without_skill', 'old_skill']) {
    const cfgDir = path.join(iterDir, c, cfg);
    if (!existsSync(cfgDir)) continue;
    const runs = readdirSync(cfgDir).filter((d) => /^run-\d+$/.test(d)).sort();
    for (const runDir of runs.length ? runs.map((r) => path.join(cfgDir, r)) : [cfgDir]) {
    const outDir = path.join(runDir, 'outputs');
    if (!existsSync(outDir)) continue;
    console.log(`\n${c} / ${path.relative(path.join(iterDir, c), runDir)}`);
    const results = [];
    for (const g of graders) {
      const r = grade(g, outDir);
      if (!r) { console.log(`  [ llm ] ${g.name}`); continue; }
      console.log(`  [${r.passed ? 'PASS' : 'FAIL'}] ${g.name} - ${r.evidence}`);
      results.push({ text: g.text, passed: r.passed, evidence: r.evidence, grader: 'code' });
    }
    if (flag === '--write') writeFileSync(path.join(runDir, 'code-grading.json'), JSON.stringify({ expectations: results }, null, 2));
    }
  }
}
