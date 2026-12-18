"""Load MuCoCo without LLM SDKs or a MongoDB server.

MuCoCo imports its LLM clients through utility.constants. These stubs stand in
for llm_models so no model SDK is imported and no model can be called.
database.MongoDBHelper is replaced by an in memory store that round trips each
document through BSON, so tuples turn into lists as they do in MongoDB.
"""
import os
import sys
import types
from pathlib import Path

import bson

ROOT = Path(__file__).resolve().parent.parent
MUCOCO = ROOT / "vendor" / "mucoco"
OUT = ROOT / "out"

os.environ.setdefault("OMP_NUM_THREADS", "1")
os.environ.setdefault("VECLIB_MAXIMUM_THREADS", "1")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

ENV = {
    "MONGODB_BENCHMARK_DATABASE": "Base_Questions_DB",
    "MONGODB_CRUXEVAL_COLLECTION": "CruxEval_Input_Output",
    "MONGODB_HUMANEVAL_CG_COLLECTION": "HumanEval_Open_Ended",
    "MONGODB_HUMANEVAL_IO_COLLECTION": "HumanEval_Input_Output",
}
os.environ.update(ENV)


class _NoModel:
    def __init__(self, *a, **k):
        raise RuntimeError("model calls are disabled")


def _stub(name, **attrs):
    mod = types.ModuleType(name)
    mod.__dict__.update(attrs)
    sys.modules[name] = mod
    return mod


def install_stubs():
    _stub("llm_models")
    _stub("llm_models.code_llms", CodeLLM=_NoModel, OpenAILLM=_NoModel,
          Codestral=_NoModel, DeepSeekLLM=_NoModel)
    _stub("llm_models.code_reasoning_llms", OpenAIReasoningLLM=_NoModel)
    _stub("llm_models.gpu_code_llms", TransformersCodeLLM=_NoModel)
    _stub("dotenv", load_dotenv=lambda *a, **k: True)
    _stub("database", MongoDBHelper=FakeMongoHelper)
    if str(MUCOCO) not in sys.path:
        sys.path.insert(0, str(MUCOCO))


def _roundtrip(doc):
    return bson.decode(bson.encode(doc))


class FakeCollection:
    def __init__(self):
        self.docs = {}

    def find_one(self, flt):
        d = self.docs.get(flt["_id"])
        return None if d is None else _roundtrip(d)

    def insert_one(self, doc):
        self.docs[doc["_id"]] = _roundtrip(doc)

    def update_one(self, filter, update, upsert=False):
        _id = filter["_id"]
        cur = self.docs.get(_id)
        if cur is None and not upsert:
            return
        new = dict(cur or {"_id": _id})
        new.update(update["$set"])
        self.docs[_id] = _roundtrip(new)

    def find_one_and_delete(self, flt):
        return self.docs.pop(flt["_id"], None)

    def count_documents(self, flt):
        return len(self.docs)

    def find(self, flt=None, proj=None):
        for d in self.docs.values():
            d = _roundtrip(d)
            if proj:
                keep = [k for k, v in proj.items() if v]
                d = {k: d[k] for k in keep if k in d}
            yield d

    def dump(self, path):
        with open(path, "wb") as f:
            for d in self.docs.values():
                f.write(bson.encode(d))

    def load(self, path):
        for d in bson.decode_file_iter(open(path, "rb")):
            self.docs[d["_id"]] = d
        return self


class _FakeDB(dict):
    def __missing__(self, key):
        self[key] = FakeCollection()
        return self[key]


class _FakeClient(dict):
    def __missing__(self, key):
        self[key] = _FakeDB()
        return self[key]


_CLIENT = _FakeClient()


class FakeMongoHelper:
    def __init__(self, *a, **k):
        self.client = _CLIENT

    def check_database_connectivity(self):
        return True


def collection(name):
    return _CLIENT[ENV["MONGODB_BENCHMARK_DATABASE"]][name]
