"""Static checks on the Python mutants in out/py_mutants.jsonl.

string_values_changed  literal_format mutant whose string constants differ
bool_to_int            constant unfold mutant that turned True or False into arithmetic
boolop_outside_condition  demorgan mutant from a program with and or or outside a condition
same_as_add            constant_unfold mutant equal to the constant_unfold_add mutant
same_as_mult           constant_unfold mutant equal to the constant_unfold_mult mutant
add_branch_used        constant_unfold mutant with more additions than the original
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


def adds(src):
    return sum(isinstance(n, ast.BinOp) and isinstance(n.op, ast.Add) for n in ast.walk(ast.parse(src)))


def boolop_outside_condition(src):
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
            if op == "demorgan" and boolop_outside_condition(d["original"]):
                counts[(bench, op, "boolop_outside_condition")] += 1
        cu = ops.get("constant_unfold")
        if cu and adds(cu["mutant"]) > adds(cu["original"]):
            counts[(bench, "constant_unfold", "add_branch_used")] += 1
        if cu:
            for other, check in (("constant_unfold_add", "same_as_add"), ("constant_unfold_mult", "same_as_mult")):
                if other in ops and ops[other]["mutant"] == cu["mutant"]:
                    counts[(bench, "constant_unfold", check)] += 1
    checks = {"literal_format": ["string_values_changed"], "demorgan": ["boolop_outside_condition"],
              "constant_unfold": ["same_as_add", "same_as_mult", "add_branch_used"],
              "constant_unfold_add": ["bool_to_int"], "constant_unfold_mult": ["bool_to_int"]}
    with open(ROOT / "results" / "py_static_checks.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["benchmark", "operator", "check", "mutants", "count"])
        for bench in ("CruxEval", "HumanEval"):
            for op, names in checks.items():
                for c in names:
                    w.writerow([bench, op, c, counts[(bench, op, "mutants")], counts[(bench, op, c)]])


if __name__ == "__main__":
    main()
