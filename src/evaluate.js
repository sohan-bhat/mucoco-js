// Runs one operator on one sample program and compares every call with the
// original. Shared by run.js and the tests.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Benchmarks, CATEGORY } from './constants.js';
import { CodeMutator, extractInputMetadata } from './mutation_functions.js';
import * as E from './errors.js';
import { runProgram, sameRun } from './run_program.js';

export const SAMPLES = join(dirname(fileURLToPath(import.meta.url)), '..', 'samples');
const FUNC = 'f';

export function loadSamples(dir = SAMPLES) {
  const inputs = JSON.parse(readFileSync(join(dir, 'inputs.json'), 'utf8'));
  return readdirSync(dir).filter((f) => f.endsWith('.js')).sort().map((f) => {
    const name = f.slice(0, -3);
    return { name, code: readFileSync(join(dir, f), 'utf8'), calls: inputs[name] };
  });
}

const NOT_APPLICABLE = [E.NoForLoopError, E.NoBooleanOperationError, E.NoConstantUnfoldError];

export function evaluate(sample, op) {
  const row = {
    operator: op, category: CATEGORY[op], language: 'javascript', benchmark: Benchmarks.Samples.NAME,
    program: sample.name, calls: sample.calls.length, applied: 0, runs: 0, same_output: 0,
    sites: 0, skipped_sites: 0, status: '', error: '',
  };
  const meta = extractInputMetadata(sample.code, FUNC, sample.calls);
  const cm = new CodeMutator(FUNC, { full_sol: sample.code }, Benchmarks.Samples.NAME);
  let mutant;
  try {
    mutant = cm.mutate(op, meta);
  } catch (e) {
    if (NOT_APPLICABLE.some((c) => e instanceof c)) row.status = 'not_applicable';
    else if (e instanceof E.UnsafeMutationError) row.status = 'unsafe';
    else if (e instanceof E.IdenticalMutationError) row.status = 'identical';
    else row.status = 'mutation_failed';
    row.error = e instanceof E.UnsafeMutationError ? e.reasons.join('|') : e.name;
    return { row, mutant: null };
  }
  row.applied = 1;
  row.sites = cm.sites;
  row.skipped_sites = cm.skipped.length;
  if (cm.skipped.length) row.error = [...new Set(cm.skipped)].join('|');
  let status = 'ok';
  for (const args of sample.calls) {
    const a = runProgram(sample.code, FUNC, args);
    const b = runProgram(mutant, cm.funcName, args);
    if (sameRun(a, b)) continue;
    if (b.status === 'timeout') status = 'timeout';
    else if (b.status === 'error' && a.status !== 'error') status = 'runtime_error';
    else status = 'wrong_output';
    break;
  }
  row.runs = Number(status === 'ok' || status === 'wrong_output');
  row.same_output = Number(status === 'ok');
  row.status = status;
  return { row, mutant, funcName: cm.funcName };
}
