"""Mutation step of MuCoCo prediction inconsistency on CruxEval and HumanEval.

The per task setup copies LLMConsistencyTester.run_code_consistency_test in
prediction_inconsistency/prediction_inconsistency_tester.py up to the mutation
call. Everything after it builds a prompt and calls a model, so it is left out.
Each operator runs alone on a fresh CodeMutator, as in the paper's atomic runs.
"""
import argparse
import ast
import copy
import contextlib
import csv
import json
import multiprocessing
import random
import re
import sys
import time

from mucoco_env import OUT, ROOT, install_stubs, FakeCollection

install_stubs()

from code_mutation import mutation_functions as mf  # noqa: E402
from code_mutation.mutation_functions import CodeMutator  # noqa: E402
from prediction_inconsistency.utility.humaneval_helper import (  # noqa: E402
    PredictionInconsistencyHumanEvalHelper,
)
from utility.constants import (  # noqa: E402
    CruxEval, HumanEval, LexicalMutations, LogicalMutations, Seed, SyntacticMutations,
)

CATEGORY = {}
for cat, cls in (("lexical", LexicalMutations), ("syntactic", SyntacticMutations),
                 ("logical", LogicalMutations)):
    for k, v in vars(cls).items():
        if not k.startswith("__"):
            CATEGORY[v] = cat
OPERATORS = list(CATEGORY)

NOT_APPLICABLE = (mf.NoForLoopError, mf.InvalidIteratorError, mf.NoBooleanOperationError,
                  mf.NoBooleanLiteralError, mf.NoCommutativeOperationError,
                  mf.NoConstantUnfoldError)

BENCH = {
    CruxEval.NAME: "CruxEval_Input_Output",
    HumanEval.NAME: "HumanEval_Input_Output",
}

FIELDS = ["operator", "category", "language", "benchmark", "program", "original_id",
          "applied", "runs", "same_output", "same_repr", "status", "error"]


def _repr_child(prog, func_name, func_input, q):
    # Same call rules as mutation_functions.run_llm_answer, but returns repr and type.
    import inspect
    import numpy as np
    random.seed(Seed.value)
    try:
        ns = {}
        exec(prog, ns)
        sig = inspect.signature(ns[func_name])
        star = any(x.kind == inspect.Parameter.VAR_POSITIONAL for x in sig.parameters.values())
        if not isinstance(func_input, np.matrix) and func_input == "no_inputs":
            out = ns[func_name]()
        elif (len(sig.parameters) > 1 or star) and isinstance(func_input, (list, tuple)):
            out = ns[func_name](*func_input)
        else:
            out = ns[func_name](func_input)
        q.put((type(out).__name__, repr(out)))
    except Exception as e:
        q.put(("error", type(e).__name__))


def run_repr(prog, func_name, func_input, timeout=20):
    q = multiprocessing.Queue()
    pr = multiprocessing.Process(target=_repr_child, args=(prog, func_name, func_input, q))
    pr.start()
    pr.join(timeout)
    if pr.is_alive():
        pr.kill()
        pr.join()
        return ("timeout", "")
    return q.get() if not q.empty() else ("none", "")


def same_repr(p, cm):
    """Stricter than MuCoCo's == check. True == 1 passes == but fails here."""
    args = "no_inputs" if p["input_metadata"] == type(None).__name__ else p["input_args"]
    a = run_repr(p["full_sol"], p["func_name"], copy.deepcopy(args))
    b = run_repr(cm.mutated_dict["full_sol"], cm.func_name, copy.deepcopy(args))
    return int(a == b)


def inner_error(e):
    m = re.search(r"<class '([^']+)'> > (.*)", str(e), re.S)
    return (m.group(1).split(".")[-1], m.group(2).strip()) if m else (type(e).__name__, str(e))


def classify(op, run):
    """Return status, error class name."""
    try:
        run()
        return "ok", ""
    except NOT_APPLICABLE as e:
        return "not_applicable", type(e).__name__
    except mf.IdenticalMutationError as e:
        return "identical", type(e).__name__
    except mf.MutationCheckFailedError as e:
        cls, msg = inner_error(e)
        if cls == "AssertionError":
            return "wrong_output", cls
        if cls == "RuntimeError" and msg == "":
            return "timeout", cls
        return "runtime_error", cls
    except Exception as e:
        return "mutation_failed", type(e).__name__


def prepare(qn_sample, task_set):
    """Same steps as the tester, lines 112 to 158."""
    full_sol = qn_sample["full_sol"]
    qn_desc = qn_sample.get("qn_desc", "")
    examples = qn_sample.get("examples", {})
    test_inputs = qn_sample["input"]
    input_args = test_inputs["args"]
    input_metadata = test_inputs["metadata"]
    test_outputs = qn_sample["output"]
    output_args = test_outputs["args"]
    output_metadata = test_outputs["metadata"]
    func_name = qn_sample.get("func_name") if task_set == HumanEval.NAME else "f"
    if output_metadata == type(None).__name__:
        output_metadata = "type(None)"
    if not isinstance(output_args, str) and not isinstance(eval(str(output_args)), eval(output_metadata)):
        if eval(output_metadata) == tuple:
            output_args = tuple(output_args)
    input_args = eval(input_args) if isinstance(input_args, str) and input_metadata != str.__name__ else input_args
    output_args = ast.literal_eval(output_args) if output_metadata != str.__name__ else output_args
    valid = PredictionInconsistencyHumanEvalHelper.check_input_output(
        full_sol=full_sol, test_input=copy.deepcopy(input_args), expected_output=output_args,
        func_name=func_name, input_metadata=input_metadata)
    return dict(full_sol=full_sol, qn_desc=qn_desc, examples=examples, input_args=input_args,
                input_metadata=input_metadata, output_args=output_args, func_name=func_name,
                valid=valid is True)


def task_ids(col, task_set):
    return sorted(col.docs, key=lambda k: int(k.split("TF")[-1]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bench", nargs="+", default=[CruxEval.NAME, HumanEval.NAME])
    ap.add_argument("--ops", nargs="+", default=OPERATORS)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--out", default=str(ROOT / "results" / "py_mutations.csv"))
    a = ap.parse_args()

    # fork keeps the stubs in the child that runs each mutant. MuCoCo's own
    # timeout of 20 s per run still applies.
    multiprocessing.set_start_method("fork")
    (OUT / "logs").mkdir(parents=True, exist_ok=True)
    mutants = open(OUT / "py_mutants.jsonl", "w")
    log = open(OUT / "logs" / "run_mutations.log", "w")
    rows = []
    t0 = time.time()
    for task_set in a.bench:
        col = FakeCollection().load(OUT / "db" / f"{BENCH[task_set]}.bson")
        ids = task_ids(col, task_set)
        if a.limit:
            ids = ids[: a.limit]
        for n, tid in enumerate(ids):
            qn = col.docs[tid]
            with contextlib.redirect_stdout(log):
                p = prepare(qn, task_set)
            for op in a.ops:
                row = dict(operator=op, category=CATEGORY[op], language="python",
                           benchmark=task_set, program=tid, original_id=qn.get("original_id", ""))
                if not p["valid"]:
                    row.update(applied=0, runs=0, same_output=0, same_repr=0,
                               status="original_invalid", error="")
                    rows.append(row)
                    continue
                random.seed(Seed.value)
                cm = CodeMutator(
                    func_name=p["func_name"],
                    mutated_dict={"question": p["full_sol"], "full_sol": p["full_sol"],
                                  "qn_desc": p["qn_desc"], "examples": p["examples"]},
                    benchmark_set=task_set)

                def run():
                    cm.mutate_for_prediction_inconsistency_test(
                        mutation_type=op, input_args=copy.deepcopy(p["input_args"]),
                        output_args=p["output_args"], input_metadata=p["input_metadata"],
                        task_set=task_set)

                with contextlib.redirect_stdout(log), contextlib.redirect_stderr(log):
                    status, err = classify(op, run)
                applied = int(status in ("ok", "wrong_output", "runtime_error", "timeout"))
                runs = int(status in ("ok", "wrong_output"))
                with contextlib.redirect_stdout(log), contextlib.redirect_stderr(log):
                    strict = same_repr(p, cm) if runs else 0
                row.update(applied=applied, runs=runs, same_output=int(status == "ok"),
                           same_repr=strict, status=status, error=err)
                rows.append(row)
                if applied:
                    mutants.write(json.dumps({"program": tid, "operator": op, "status": status,
                                              "original": p["full_sol"],
                                              "mutant": cm.mutated_dict.get("full_sol")}) + "\n")
            if n % 100 == 0:
                print(task_set, n, len(ids), f"{time.time() - t0:.0f}s", file=sys.stderr, flush=True)
    with open(a.out, "w", newline="") as f:
        w = csv.DictWriter(f, FIELDS)
        w.writeheader()
        w.writerows(rows)
    print(len(rows), f"{time.time() - t0:.0f}s", file=sys.stderr)


if __name__ == "__main__":
    main()
