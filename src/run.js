// node src/run.js [out.csv]
// Every ported operator on every sample. Writes one CSV row per pair and the
// mutants to out/js_mutants.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PORTED } from './constants.js';
import { evaluate, loadSamples, SAMPLES } from './evaluate.js';

const root = join(SAMPLES, '..');
const outCsv = process.argv[2] ?? join(root, 'results', 'js_mutations.csv');
const mutDir = join(root, 'out', 'js_mutants');
mkdirSync(mutDir, { recursive: true });

const FIELDS = ['operator', 'category', 'language', 'benchmark', 'program', 'calls', 'applied', 'runs',
  'same_output', 'sites', 'skipped_sites', 'status', 'error'];
const rows = [];
for (const op of PORTED) {
  for (const s of loadSamples()) {
    const { row, mutant } = evaluate(s, op);
    rows.push(row);
    if (mutant) writeFileSync(join(mutDir, `${s.name}.${op}.js`), `${mutant}\n`);
  }
}
const csv = [FIELDS.join(','), ...rows.map((r) => FIELDS.map((f) => r[f]).join(','))].join('\n');
writeFileSync(outCsv, `${csv}\n`);
const n = (k) => rows.filter((r) => r[k] === 1).length;
console.log(`rows ${rows.length} applied ${n('applied')} runs ${n('runs')} same_output ${n('same_output')}`);
