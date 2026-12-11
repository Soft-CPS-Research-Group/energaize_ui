#!/usr/bin/env python3
"""Export the Training config editor catalogue from an Algorithms Git revision."""

import argparse
import subprocess
import sys
import tempfile
from pathlib import Path


EXPORT = r"""
import json
import sys
from pathlib import Path

import yaml

from pydantic.json_schema import models_json_schema

from algorithms.catalogue import AGENT_SPECS
from algorithms.registry import import_symbol

models = {spec.configuration: import_symbol(spec.configuration) for spec in AGENT_SPECS.values()}
schemas, shared = models_json_schema([(model, "validation") for model in models.values()])
entries = {}
for name, spec in sorted(AGENT_SPECS.items()):
    cap = spec.capabilities
    entries[name] = {
        "schema": schemas[(models[spec.configuration], "validation")],
        "learning": cap.learning,
        "status": cap.status,
        "interfaces": cap.interfaces,
        "dynamicTopology": cap.dynamic_topology,
        "finalStageOnly": cap.final_stage_only,
        "standaloneOnly": cap.standalone_only,
        "singleController": cap.single_controller,
    }

template = yaml.safe_load(Path("configs/templates/maddpg/maddpg_local.yaml").read_text())
maddpg = models[AGENT_SPECS["MADDPG"].configuration].model_validate(template["pipeline"][0])
data = {
    "sourceRevision": sys.argv[1],
    "agents": entries,
    "$defs": shared["$defs"],
    "defaultStage": maddpg.model_dump(by_alias=True, exclude_unset=True),
}
print(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True))
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("algorithms", type=Path, help="Local Algorithms Git checkout")
    parser.add_argument("--revision", default="origin/main")
    args = parser.parse_args()
    repo = args.algorithms.resolve()
    revision = subprocess.check_output(
        ["git", "-C", str(repo), "rev-parse", "--verify", args.revision + "^{commit}"],
        text=True,
    ).strip()
    with tempfile.TemporaryDirectory(prefix="algorithm-catalogue-") as directory:
        archive = subprocess.check_output(
            ["git", "-C", str(repo), "archive", revision, "algorithms", "utils",
             "configs/__init__.py", "configs/templates/maddpg/maddpg_local.yaml", "reward_function"]
        )
        subprocess.run(["tar", "-xf", "-", "-C", directory], input=archive, check=True)
        catalogue = subprocess.check_output(
            [sys.executable, "-B", "-c", EXPORT, revision], cwd=directory, text=True
        )
    target = Path(__file__).resolve().parents[1] / "src/data/algorithmCatalogue.json"
    target.write_text(catalogue, encoding="utf-8")


if __name__ == "__main__":
    main()
