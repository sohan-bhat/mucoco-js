// JSON over stdin and stdout, so Python MuCoCo can call the port with
// subprocess.run(["node", "src/cli.js"], input=json.dumps(request)).
// Request keys match CodeMutator and handle_mutation arguments in Python.
//   in   {"func_name", "mutation_type", "full_sol", "input_metadata"}
//   out  {"full_sol", "func_name", "sites"} or {"error", "message"}
import { readFileSync } from 'node:fs';
import { CodeMutator } from './mutation_functions.js';

const req = JSON.parse(readFileSync(0, 'utf8'));
const cm = new CodeMutator(req.func_name, { full_sol: req.full_sol }, req.benchmark_set ?? 'cli');
try {
  const fullSol = cm.mutate(req.mutation_type, req.input_metadata ?? {});
  process.stdout.write(JSON.stringify({ full_sol: fullSol, func_name: cm.funcName, sites: cm.sites }));
} catch (e) {
  process.stdout.write(JSON.stringify({ error: e.name, message: e.message }));
  process.exitCode = 1;
}
