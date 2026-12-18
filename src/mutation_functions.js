// JavaScript counterpart of code_mutation/mutation_functions.py (CodeMutator).
// Method names are camelCase forms of the Python names, noted where they differ
// in more than case.
import * as t from '@babel/types';
import { ASTNodeHelper, parse, unparse, programPath, topLevelFunctions, functionsWithin, paramIdentifiers } from './ast_mutation.js';
import { CATEGORY, LexicalMutations, LogicalMutations, PORTED, Seed, SyntacticMutations } from './constants.js';
import {
  IdenticalMutationError, InvalidMutationTypeError, MutationCheckFailedError, MutationFailedError,
  NoBooleanOperationError, NoConstantUnfoldError, NoForLoopError, OutputMismatchError,
  ProgramTimeoutError, UnsafeMutationError,
} from './errors.js';
import { canon, runProgram } from './run_program.js';

const { FOR2WHILE } = SyntacticMutations;
const { RANDOM, SEQUENTIAL } = LexicalMutations;
const { DEMORGAN, CONSTANT_UNFOLD_ADD } = LogicalMutations;

// Python runs the identical check for every operator except the renames.
const IDENTICAL_CHECKED = new Set([FOR2WHILE, DEMORGAN, CONSTANT_UNFOLD_ADD]);

const RESERVED = new Set(('break case catch class const continue debugger default delete do else enum export extends '
  + 'false finally for function if import in instanceof new null return super switch this throw true try typeof var '
  + 'void while with yield let static implements interface package private protected public await arguments eval '
  + 'undefined NaN Infinity').split(' '));

// mulberry32. Python uses random.choice with random.seed(Seed.value).
export function seededRandom(seed = Seed.value) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export class CodeMutator {
  // mutatedDict holds full_sol as in Python. The other keys (question,
  // qn_desc, examples, choices, check_function) are not used for JS yet.
  constructor(funcName, mutatedDict, benchmarkSet) {
    this.funcName = funcName;
    this.mutatedDict = mutatedDict;
    this.benchmarkSet = benchmarkSet;
  }

  // standardize_program
  static standardizeProgram(prog) {
    return prog.split('\n').filter((l) => l !== '').map((l) => l.replaceAll(' ', '')).join('\n');
  }

  // parse_through_ast. Prints the program once so the identical check
  // compares printer output with printer output.
  static parseThroughAst(code) {
    return unparse(parse(code));
  }

  // check_mutation_validity
  checkMutationValidity(tree, mutationType) {
    if (mutationType === FOR2WHILE && !ASTNodeHelper.forLoopExists(tree)) throw new NoForLoopError();
    if (mutationType === DEMORGAN && !ASTNodeHelper.booleanOperationExists(tree)) throw new NoBooleanOperationError();
    if (mutationType === CONSTANT_UNFOLD_ADD && !ASTNodeHelper.constantUnfoldExists(tree)) throw new NoConstantUnfoldError();
  }

  // handle_mutation
  handleMutation(mutationType, tree, inputMetadata = {}) {
    if (!PORTED.includes(mutationType)) throw new InvalidMutationTypeError(mutationType, PORTED);
    let result;
    if (mutationType === SEQUENTIAL || mutationType === RANDOM) {
      const { funcNames, varNames } = CodeMutator.obtainKeyInfoFromCode(tree);
      this.mutatedDict.full_sol = this.mutateVariableNames(funcNames, mutationType, varNames);
      return;
    }
    if (mutationType === FOR2WHILE) result = ASTNodeHelper.forToWhile(tree, inputMetadata, this.funcName);
    else if (mutationType === DEMORGAN) result = ASTNodeHelper.deMorgan(tree);
    else if (mutationType === CONSTANT_UNFOLD_ADD) result = ASTNodeHelper.constantUnfoldAdd(tree);
    if (result.converted === 0) throw new UnsafeMutationError(mutationType, [...new Set(result.skipped)]);
    this.sites = result.converted;
    this.skipped = result.skipped;
    this.mutatedDict.full_sol = unparse(tree);
  }

  // The mutation half of mutate_for_prediction_inconsistency_test.
  mutate(mutationType, inputMetadata = {}) {
    const sanitised = CodeMutator.parseThroughAst(this.mutatedDict.full_sol);
    const tree = parse(sanitised);
    this.checkMutationValidity(tree, mutationType);
    try {
      this.handleMutation(mutationType, tree, inputMetadata);
    } catch (e) {
      if (e instanceof UnsafeMutationError || e instanceof InvalidMutationTypeError) throw e;
      throw new MutationFailedError(e);
    }
    const mutated = this.mutatedDict.full_sol;
    if (IDENTICAL_CHECKED.has(mutationType)
        && CodeMutator.standardizeProgram(mutated) === CodeMutator.standardizeProgram(sanitised)) {
      throw new IdenticalMutationError(mutationType);
    }
    this.mutatedDict.question = mutated;
    return mutated;
  }

  // mutate_for_prediction_inconsistency_test. outputArgs is the canon form of
  // what the original program returns for inputArgs.
  mutateForPredictionInconsistencyTest(mutationType, inputArgs, outputArgs, inputMetadata = {}) {
    const mutated = this.mutate(mutationType, inputMetadata);
    try {
      this.checkSolutionValidity(mutated, outputArgs, inputArgs);
    } catch (e) {
      throw new MutationCheckFailedError(e);
    }
    return mutated;
  }

  // check_solution_validity
  checkSolutionValidity(program, outputArgs, inputArgs = []) {
    const r = runProgram(program, this.funcName, inputArgs);
    if (r.status === 'timeout') throw new ProgramTimeoutError();
    if (r.status === 'error') {
      const e = new Error(r.error);
      e.name = r.error;
      throw e;
    }
    if (r.value !== outputArgs) throw new OutputMismatchError(outputArgs, r.value);
  }

  // obtain_key_info_from_code. Function names and parameter names in the
  // top level functions, in source order.
  static obtainKeyInfoFromCode(tree) {
    const funcNames = [];
    const varNames = [];
    for (const fn of topLevelFunctions(programPath(tree))) {
      for (const p of functionsWithin(fn)) {
        if (p.isFunctionDeclaration() && p.node.id) funcNames.push(p.node.id.name);
        for (const id of paramIdentifiers(p)) varNames.push(id.name);
      }
    }
    return { funcNames: [...new Set(funcNames)], varNames: [...new Set(varNames)] };
  }

  // generate_random_name. Length 5 to 14, ASCII letters, as in Python.
  static generateRandomName(rand) {
    const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const length = 5 + Math.floor(rand() * 10);
    let s = '';
    for (let i = 0; i < length; i++) s += letters[Math.floor(rand() * letters.length)];
    return s;
  }

  // mutate_variable_names. Only full_sol is renamed here.
  mutateVariableNames(funcNames, mutationType, varNames = null) {
    const tree = parse(this.mutatedDict.full_sol);
    const taken = new Set(RESERVED);
    t.traverseFast(tree, (n) => {
      if (t.isIdentifier(n)) taken.add(n.name);
    });
    const renameMap = {};
    const claim = (name) => {
      let n = name;
      while (taken.has(n)) n += '_';
      taken.add(n);
      return n;
    };
    if (mutationType === SEQUENTIAL) {
      funcNames.forEach((name, i) => (renameMap[name] = claim(`generic_function${i + 1}`)));
      (varNames ?? []).forEach((name, i) => (renameMap[name] = claim(`var${i + 1}`)));
    } else if (mutationType === RANDOM) {
      const rand = seededRandom(Seed.value);
      for (const name of [...funcNames, ...(varNames ?? [])]) {
        let n;
        do n = CodeMutator.generateRandomName(rand);
        while (taken.has(n));
        taken.add(n);
        renameMap[name] = n;
      }
    } else {
      throw new Error('Invalid type of mutation used');
    }
    ASTNodeHelper.renameBindings(tree, renameMap);
    this.sites = Object.keys(renameMap).length;
    this.skipped = [];
    if (renameMap[this.funcName]) this.funcName = renameMap[this.funcName];
    this.mutatedDict.full_sol = unparse(tree);
    return this.mutatedDict.full_sol;
  }

  static category(mutationType) {
    return CATEGORY[mutationType];
  }
}

// extract_input_metadata. Maps each parameter of funcName to the type of the
// matching argument. A type that differs between calls becomes 'mixed'.
export function extractInputMetadata(code, funcName, calls) {
  const fn = topLevelFunctions(programPath(parse(code))).find((p) => p.node.id?.name === funcName);
  const meta = {};
  if (!fn) return meta;
  const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
  fn.node.params.forEach((p, i) => {
    const id = t.isIdentifier(p) ? p : t.isAssignmentPattern(p) && t.isIdentifier(p.left) ? p.left : null;
    if (!id) return;
    const types = new Set(calls.map((args) => typeOf(args[i])));
    meta[id.name] = types.size === 1 ? [...types][0] : 'mixed';
  });
  return meta;
}

export { canon };
