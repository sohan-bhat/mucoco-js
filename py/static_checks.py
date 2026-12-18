"""Static checks on the Python mutants in out/py_mutants.jsonl.

string_values_changed  literal_format mutant whose string constants differ
bool_to_int            constant unfold mutant that turned True or False into arithmetic
value_context_boolop   demorgan mutant from a program with and/or outside a condition
same_as_add            constant_unfold mutant equal to the constant_unfold_add mutant
same_as_mult           constant_unfold mutant equal to the constant_unfold_mult mutant
"""
import ast
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UNFOLD = ("constant_unfold", "constant_unfold_add", "constant_unfold_mult")


def strings(src):
    return Counter(n.value for n in ast.walk(ast.parse(src))
                   if isinstance(n, ast.Constant) and isinstance(n.value, str))


def _bools(src):
    nodes = list(ast.walk(ast.parse(src)))
    lits = sum(isinstance(n, ast.Constant) and isinstance(n.value, bool) for n in nodes)
    arith = sum(isinstance(n, ast.BinOp) and any(
        isinstance(o, ast.Constant) and isinstance(o.value, bool) for o in (n.left, n.right)) for n in nodes)
    return lits, arith


def bool_to_int(orig, mut):
    (lo, ao), (lm, am) = _bools(orig), _bools(mut)
    return lm < lo or am > ao


def value_context_boolop(src):
    tree = ast.parse(src)
    ok = set()

    def mark(e):
        if isinstance(e, ast.BoolOp):
            ok.add(id(e))
            for v in e.values:
                mark(v)
        elif isinstance(e, ast.UnaryOp) and isinstance(e.op, ast.Not):
            mark(e.operand)

    for n in ast.walk(tree):
        if isinstance(n, (ast.If, ast.While, ast.IfExp, ast.Assert)):
            mark(n.test)
        elif isinstance(n, ast.comprehension):
            for c in n.ifs:
                mark(c)
        elif isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.Not):
            mark(n.operand)
    return any(isinstance(n, ast.BoolOp) and id(n) not in ok for n in ast.walk(tree))


def main():
    by = defaultdict(dict)
    for line in open(ROOT / "out" / "py_mutants.jsonl"):
        d = json.loads(line)
        by[d["program"]][d["operator"]] = d
    counts = Counter()
    for prog, ops in by.items():
        bench = "CruxEval" if prog.startswith("CruxEval") else "HumanEval"
        for op, d in ops.items():
            counts[(bench, op, "mutants")] += 1
            if op == "literal_format" and strings(d["original"]) != strings(d["mutant"]):
                counts[(bench, op, "string_values_changed")] += 1
            if op in UNFOLD and bool_to_int(d["original"], d["mutant"]):
                counts[(bench, op, "bool_to_int")] += 1
            if op == "demorgan" and value_context_boolop(d["original"]):
                counts[(bench, op, "value_context_boolop")] += 1
        cu = ops.get("constant_unfold")
        if cu:
            for other, check in (("constant_unfold_add", "same_as_add"), ("constant_unfold_mult", "same_as_mult")):
                if other in ops and ops[other]["mutant"] == cu["mutant"]:
                    counts[(bench, "constant_unfold", check)] += 1
    with open(ROOT / "results" / "py_static_checks.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["benchmark", "operator", "check", "count"])
        for k in sorted(counts):
            w.writerow(list(k) + [counts[k]])


if __name__ == "__main__":
    main()
