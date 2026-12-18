// Counterpart of run_llm_answer in mutation_functions.py. Each run gets a new
// vm context, so programs share no state. Inputs are built inside the context
// so Array and Object come from the program's own realm.
import vm from 'node:vm';

export const TIMEOUT_MS = 2000;

// Stable text form of a value from any realm. Keeps NaN, -0, undefined, key
// order, Map and Set apart.
export function canon(v, seen = new Set()) {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  switch (typeof v) {
    case 'number':
      return Object.is(v, -0) ? '-0' : String(v);
    case 'bigint':
      return `${v}n`;
    case 'string':
      return JSON.stringify(v);
    case 'boolean':
      return String(v);
    case 'function':
      return 'function';
    case 'symbol':
      return v.toString();
  }
  if (seen.has(v)) return 'cycle';
  seen.add(v);
  const tag = Object.prototype.toString.call(v);
  let out;
  if (Array.isArray(v)) out = `[${Array.from(v, (x) => canon(x, seen)).join(',')}]`;
  else if (tag === '[object Map]') out = `Map{${[...v].map(([k, x]) => `${canon(k, seen)}=>${canon(x, seen)}`).join(',')}}`;
  else if (tag === '[object Set]') out = `Set{${[...v].map((x) => canon(x, seen)).join(',')}}`;
  else out = `{${Object.keys(v).map((k) => `${JSON.stringify(k)}:${canon(v[k], seen)}`).join(',')}}`;
  seen.delete(v);
  return out;
}

// Returns { status: 'ok', value, logs } or { status: 'error', error } or
// { status: 'timeout' }. value and logs are canon strings.
export function runProgram(code, funcName, args = [], timeout = TIMEOUT_MS) {
  const logs = [];
  const context = vm.createContext({
    console: { log: (...a) => logs.push(a.map((x) => (typeof x === 'string' ? x : canon(x))).join(' ')) },
  });
  try {
    vm.runInContext(code, context, { timeout });
    context.__args = vm.runInContext(`(${JSON.stringify(args)})`, context);
    const value = vm.runInContext(`${funcName}(...__args)`, context, { timeout });
    return { status: 'ok', value: canon(value), logs };
  } catch (e) {
    if (e?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') return { status: 'timeout' };
    return { status: 'error', error: e?.name ?? String(e) };
  }
}

export function sameRun(a, b) {
  if (a.status !== b.status) return false;
  if (a.status === 'ok') return a.value === b.value && a.logs.join('\n') === b.logs.join('\n');
  if (a.status === 'error') return a.error === b.error;
  return true;
}
