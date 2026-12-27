"""The Python pin is written in several files; these hold them to one version.

`.devkit.toml` is what a local `.venv` is built from, and the workflows are what CI
installs. A pin left behind in one of them tests the project on a runtime it does not
use, and nothing else goes red for it.
"""

# run-tests: reads .devkit.toml
# run-tests: reads .github/

import re
import sys
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PIN = tomllib.loads((ROOT / ".devkit.toml").read_text(encoding="utf-8"))["python"]["version"]
SETUP_ACTION = ROOT / ".github" / "actions" / "setup-python-env" / "action.yml"


@pytest.mark.parametrize("name", ["pr-gate.yml", "nightly.yml"])
def test_every_workflow_installs_the_pinned_python(name):
    text = (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")
    versions = re.findall(r"^\s*python-version:\s*[\"']?([^\"'\s]+)", text, re.M)
    assert versions, f"{name} names no python-version"
    assert set(versions) == {PIN}


def test_the_setup_action_defaults_to_the_pinned_python():
    text = SETUP_ACTION.read_text(encoding="utf-8")
    assert re.findall(r"^\s*default:\s*[\"']([^\"']+)", text, re.M) == [PIN]


def test_the_suite_runs_on_the_pinned_python():
    parts = PIN.split(".")
    assert [str(part) for part in sys.version_info[: len(parts)]] == parts
