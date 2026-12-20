"""Durable mode must use a single process even when the platform sets WEB_CONCURRENCY."""
from pathlib import Path
import os
import subprocess

import pytest


@pytest.mark.parametrize(("value", "durable"), [
    ("1", True), ("TRUE", True), (" yes ", True), ("on", True),
    ("0", False), ("off", False), ("t rue", False), ("", False),
])
def test_container_worker_count(tmp_path, value, durable):
    root = Path(__file__).resolve().parents[1]
    entry = root / "scripts" / "start.sh"
    if not entry.exists():
        entry = root / "start.sh"
    python = tmp_path / "python"
    python.write_text("#!/bin/sh\nprintf '%s\\n' \"$@\"\n")
    python.chmod(0o700)
    env = {**os.environ, "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}",
           "YTDLP_AUTO_UPDATE": "false", "TITAN_PERSISTENT_JOBS": value, "WEB_CONCURRENCY": "4"}
    args = subprocess.check_output(["sh", str(entry)], env=env, text=True).splitlines()
    assert args[:3] == ["-m", "uvicorn", "app.main:app"]
    assert ("--workers" in args) is durable
    if durable:
        assert args[args.index("--workers") + 1] == "1"
