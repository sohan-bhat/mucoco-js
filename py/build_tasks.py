"""Run MuCoCo's own database builder notebooks against the in memory store.

The code cells run as written with two exceptions listed in SWAPS. The
collections are saved to out/db as BSON for run_mutations.py.
"""
import contextlib
import json
import os
import sys

from mucoco_env import MUCOCO, OUT, install_stubs, collection, ENV

install_stubs()

NOTEBOOKS = [
    ("cruxeval", "prediction_inconsistency/test_notebooks/crux_eval_database_builder.ipynb"),
    ("humaneval_cg", "code_generation/test_notebooks/humaneval_database_builder.ipynb"),
    ("humaneval_io", "prediction_inconsistency/test_notebooks/human_eval_database_builder.ipynb"),
]

# The tester module imports torch and matplotlib only to reach this class.
# The helper module defines the same class.
SWAPS = {
    "from prediction_inconsistency.prediction_inconsistency_tester import PredictionInconsistencyHumanEvalHelper":
    "from prediction_inconsistency.utility.humaneval_helper import PredictionInconsistencyHumanEvalHelper",
}


def run_notebook(name, rel):
    path = MUCOCO / rel
    cells = [c for c in json.load(open(path))["cells"] if c["cell_type"] == "code"]
    ns = {"__name__": "__main__"}
    log = OUT / "logs" / f"build_{name}.log"
    cwd = os.getcwd()
    os.chdir(path.parent)
    try:
        with open(log, "w") as f, contextlib.redirect_stdout(f), contextlib.redirect_stderr(f):
            for c in cells:
                src = "".join(c["source"])
                for a, b in SWAPS.items():
                    src = src.replace(a, b)
                exec(compile(src, f"{rel}", "exec"), ns)
    finally:
        os.chdir(cwd)


def main():
    (OUT / "logs").mkdir(parents=True, exist_ok=True)
    (OUT / "db").mkdir(parents=True, exist_ok=True)
    for name, rel in NOTEBOOKS:
        run_notebook(name, rel)
    for key in ("MONGODB_CRUXEVAL_COLLECTION", "MONGODB_HUMANEVAL_CG_COLLECTION",
                "MONGODB_HUMANEVAL_IO_COLLECTION"):
        name = ENV[key]
        col = collection(name)
        col.dump(OUT / "db" / f"{name}.bson")
        print(name, col.count_documents({}))


if __name__ == "__main__":
    sys.exit(main())
