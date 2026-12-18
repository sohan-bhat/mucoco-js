import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PORTED, LexicalMutations, SyntacticMutations, LogicalMutations } from '../src/constants.js';
import { CodeMutator } from '../src/mutation_functions.js';
import * as E from '../src/errors.js';
import { canon, runProgram, sameRun } from '../src/run_program.js';
import { evaluate, loadSamples } from '../src/evaluate.js';

const { SEQUENTIAL, RANDOM, LITERAL_FORMAT } = LexicalMutations;
const { FOR2WHILE } = SyntacticMutations;
const { DEMORGAN, CONSTANT_UNFOLD_ADD } = LogicalMutations;

const mutate = (code, op, meta = {}) => new CodeMutator('f', { full_sol: code }, 'test').mutate(op, meta);
const squash = (s) => s.replace(/\s+/g, ' ').trim();

// Every ported operator on every sample. Applied mutants must give the same
// return value and the same console lines on every call.
const samples = loadSamples();
for (const op of PORTED) {
  for (const s of samples) {
    test(`${op} ${s.name}`, () => {
      const { row } = evaluate(s, op);
      if (row.applied) assert.equal(row.status, 'ok', JSON.stringify(row));
      else assert.ok(['not_applicable', 'unsafe'].includes(row.status), JSON.stringify(row));
    });
  }
}

// Where an operator must not apply.
const expected = [
  [FOR2WHILE, 'gcd', 'not_applicable', 'NoForLoopError'],
  [FOR2WHILE, 'collatz', 'not_applicable', 'NoForLoopError'],
  [FOR2WHILE, 'let_closures', 'unsafe', 'let_captured_by_closure'],
  [FOR2WHILE, 'map_iter', 'unsafe', 'iterable_type_unknown'],
  [FOR2WHILE, 'shadow_update', 'unsafe', 'update_shadowed'],
  [FOR2WHILE, 'word_lengths', 'ok', 'for_in'],
  [FOR2WHILE, 'var_closures', 'ok', ''],
  [DEMORGAN, 'default_name', 'unsafe', 'value_context'],
  [DEMORGAN, 'gcd', 'not_applicable', 'NoBooleanOperationError'],
  [CONSTANT_UNFOLD_ADD, 'arithmetic', 'not_applicable', 'NoConstantUnfoldError'],
  [CONSTANT_UNFOLD_ADD, 'below_zero', 'not_applicable', 'NoConstantUnfoldError'],
];
for (const [op, name, status, error] of expected) {
  test(`expect ${op} ${name} ${status}`, () => {
    const { row } = evaluate(samples.find((s) => s.name === name), op);
    assert.equal(row.status, status);
    assert.equal(row.error, error);
  });
}

test('sequential renames functions and parameters by binding', () => {
  const out = mutate('function f(a, b) { const o = { a }; return g(a) + b + o.a; } function g(a) { return a; }', SEQUENTIAL);
  assert.equal(squash(out), squash(`function generic_function1(var1, var2) {
    const o = { a: var1 }; return generic_function2(var1) + var2 + o.a; }
    function generic_function2(var1) { return var1; }`));
});

test('sequential skips names already in use', () => {
  const out = mutate('function f(x) { const var1 = 2; return x * var1; }', SEQUENTIAL);
  assert.match(out, /function generic_function1\(var1_\)/);
  assert.match(out, /return var1_ \* var1;/);
});

test('random names are seeded', () => {
  const code = 'function f(a) { return a; }';
  assert.equal(mutate(code, RANDOM), mutate(code, RANDOM));
  assert.doesNotMatch(mutate(code, RANDOM), /\bf\(|\ba\b/);
});

test('for2while moves the update before continue', () => {
  const out = mutate('function f(n) { let s = 0; for (let i = 0; i < n; i++) { if (i % 2) continue; s += i; } return s; }', FOR2WHILE);
  assert.equal(squash(out), squash(`function f(n) { let s = 0; { let i = 0; while (i < n) {
    if (i % 2) { i++; continue; } s += i; i++; } } return s; }`));
});

test('for2while turns for of over an array into an index loop', () => {
  const out = mutate('function f(xs) { let s = 0; for (const x of xs) s += x; return s; }', FOR2WHILE, { xs: 'array' });
  assert.equal(squash(out), squash(`function f(xs) { let s = 0; let loop_var0 = 0;
    while (loop_var0 < xs.length) { const x = xs[loop_var0]; s += x; loop_var0++; } return s; }`));
});

test('for2while needs a known iterable type', () => {
  assert.throws(() => mutate('function f(xs) { for (const x of xs) {} }', FOR2WHILE), E.UnsafeMutationError);
});

test('for2while has nothing to do without a for loop', () => {
  assert.throws(() => mutate('function f(n) { while (n > 0) n--; return n; }', FOR2WHILE), E.NoForLoopError);
});

test('demorgan rewrites conditions', () => {
  const out = mutate('function f(a, b) { if (a > 0 && b > 0) return 1; return 0; }', DEMORGAN);
  assert.match(out, /if \(!\(!\(a > 0\) \|\| !\(b > 0\)\)\)/);
});

test('demorgan turns !(A && B) into !A || !B', () => {
  const out = mutate('function f(a, b) { return !(a && b); }', DEMORGAN);
  assert.match(out, /return !a \|\| !b;/);
});

test('demorgan leaves value operators alone', () => {
  assert.throws(() => mutate('function f(a, b) { return a || b; }', DEMORGAN), E.UnsafeMutationError);
  assert.throws(() => mutate('function f(a) { return a + 1; }', DEMORGAN), E.NoBooleanOperationError);
});

test('constant_unfold_add splits integers and keeps keys', () => {
  const out = mutate('function f() { const o = { 7: 1 }; return o[7] + 0.5; }', CONSTANT_UNFOLD_ADD);
  assert.equal(squash(out), squash('function f() { const o = { 7: 0 + 1 }; return o[3 + 4] + 0.5; }'));
});

test('constant_unfold_add needs an integer above 1', () => {
  assert.throws(() => mutate('function f(x) { return x + 1; }', CONSTANT_UNFOLD_ADD), E.NoConstantUnfoldError);
});

test('operators without a port are rejected', () => {
  assert.throws(() => mutate('function f() { return "a"; }', LITERAL_FORMAT), E.InvalidMutationTypeError);
});

test('mutateForPredictionInconsistencyTest checks the output', () => {
  const code = 'function f(n) { let s = 0; for (let i = 0; i < n; i++) s += i; return s; }';
  const cm = new CodeMutator('f', { full_sol: code }, 'test');
  assert.match(cm.mutateForPredictionInconsistencyTest(FOR2WHILE, [4], canon(6)), /while/);
  const bad = new CodeMutator('f', { full_sol: code }, 'test');
  assert.throws(() => bad.mutateForPredictionInconsistencyTest(FOR2WHILE, [4], canon(7)), E.MutationCheckFailedError);
});

// Each guard exists because the plain rewrite changes behavior. These are the
// plain rewrites written out by hand.
test('guard let closure', () => {
  const orig = 'function f(k) { const fns = []; for (let i = 0; i < 3; i++) fns.push(() => i * k); return fns.map((g) => g()); }';
  const plain = 'function f(k) { const fns = []; let i = 0; while (i < 3) { fns.push(() => i * k); i++; } return fns.map((g) => g()); }';
  assert.equal(runProgram(orig, 'f', [2]).value, '[0,2,4]');
  assert.equal(runProgram(plain, 'f', [2]).value, '[6,6,6]');
});

test('guard value context', () => {
  const orig = 'function f(a, b) { return a || b; }';
  const plain = 'function f(a, b) { return !(!a && !b); }';
  assert.equal(runProgram(orig, 'f', ['', 'Ada']).value, '"Ada"');
  assert.equal(runProgram(plain, 'f', ['', 'Ada']).value, 'true');
});

test('guard string code points', () => {
  const orig = 'function f(s) { const c = []; for (const ch of s) c.push(ch); return c.length; }';
  const plain = 'function f(s) { const c = []; let i = 0; while (i < s.length) { c.push(s[i]); i++; } return c.length; }';
  assert.equal(runProgram(orig, 'f', ['a😀b']).value, '3');
  assert.equal(runProgram(plain, 'f', ['a😀b']).value, '4');
});

test('canon keeps -0 NaN Map and undefined apart', () => {
  assert.notEqual(canon(0), canon(-0));
  assert.equal(canon(NaN), canon(NaN));
  assert.notEqual(canon(new Map([['a', 1]])), canon({ a: 1 }));
  assert.notEqual(canon([undefined]), canon([null]));
});

test('runner reports timeouts', () => {
  const r = runProgram('function f() { while (true) {} }', 'f', [], 100);
  assert.equal(r.status, 'timeout');
  assert.ok(sameRun(r, { status: 'timeout' }));
});

test('cli answers a Python style request', async () => {
  const { spawnSync } = await import('node:child_process');
  const req = { func_name: 'f', mutation_type: 'sequential', full_sol: 'function f(a) { return a; }' };
  const r = spawnSync('node', ['src/cli.js'], { input: JSON.stringify(req), encoding: 'utf8' });
  const out = JSON.parse(r.stdout);
  assert.equal(out.func_name, 'generic_function1');
  assert.match(out.full_sol, /function generic_function1\(var1\)/);
  const bad = spawnSync('node', ['src/cli.js'], { input: JSON.stringify({ ...req, mutation_type: 'for2while' }), encoding: 'utf8' });
  assert.equal(JSON.parse(bad.stdout).error, 'NoForLoopError');
  assert.equal(bad.status, 1);
});
