# mucoco-js

MuCoCo mutation step run offline on CruxEval and HumanEval, with a JavaScript port of 5 MuCoCo operators.

## Install

```sh
git clone https://github.com/mucoco-tester/mucoco-tester.github.io vendor/mucoco
git -C vendor/mucoco checkout d0d77fca568cb7cdecfd9ec85c86ee25a7078cfa
uv venv -p 3.10 .venv
uv pip install -p .venv/bin/python numpy==2.2.6 pandas==2.3.3 pymongo==4.18.3 tqdm==4.70.2
npm install
```

## Commands

```sh
.venv/bin/python py/build_tasks.py
.venv/bin/python py/run_mutations.py
.venv/bin/python py/static_checks.py
node src/run.js
.venv/bin/python py/summarize.py
npm test
```

Built by [Sohan Bhat](https://sohanbhat.me/).
