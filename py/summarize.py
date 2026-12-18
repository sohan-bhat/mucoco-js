"""Counts per language, benchmark and operator from the two row level CSVs."""
import csv
from collections import Counter, defaultdict
from pathlib import Path

RES = Path(__file__).resolve().parent.parent / "results"
STATUSES = ["ok", "wrong_output", "runtime_error", "timeout", "identical", "not_applicable",
            "unsafe", "mutation_failed", "original_invalid"]
FIELDS = ["language", "benchmark", "operator", "category", "programs", "applied", "runs",
          "same_output", "same_repr"] + STATUSES


def main():
    groups = defaultdict(list)
    order = []
    for name in ("py_mutations.csv", "js_mutations.csv"):
        for r in csv.DictReader(open(RES / name)):
            key = (r["language"], r["benchmark"], r["operator"], r["category"])
            if key not in groups:
                order.append(key)
            groups[key].append(r)
    with open(RES / "summary.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(FIELDS)
        for key in order:
            rows = groups[key]
            st = Counter(r["status"] for r in rows)
            total = lambda k: sum(int(r[k]) for r in rows)  # noqa: E731
            strict = total("same_repr") if "same_repr" in rows[0] else ""
            w.writerow(list(key) + [len(rows), total("applied"), total("runs"), total("same_output"),
                                    strict] + [st.get(s, 0) for s in STATUSES])


if __name__ == "__main__":
    main()
