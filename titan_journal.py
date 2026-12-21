"""Private, single-process SQLite checkpoints for visible download jobs."""
from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path


class JobJournal:
    def __init__(self, directory: Path):
        import fcntl  # Durable mode uses a single Linux worker, including on Render.

        private = directory / "titan"
        private.mkdir(mode=0o700, exist_ok=True)
        if private.is_symlink():
            raise RuntimeError("The Titan job journal directory must be a real directory")
        os.chmod(private, 0o700)
        self.lock_file = (private / "worker.lock").open("a")
        try:
            fcntl.flock(self.lock_file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.lock_file.close()
            raise RuntimeError("The Titan job journal requires a single worker per DATA_DIR") from None

        try:
            self.db = sqlite3.connect(private / "jobs.sqlite3", timeout=2, check_same_thread=False)
            self.db.execute("PRAGMA secure_delete = ON")
            self.db.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, payload TEXT NOT NULL)")
        except BaseException:
            self.close()
            raise

    def save(self, record: dict) -> None:
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO jobs VALUES (?, ?)",
                            (record["id"], json.dumps(record, allow_nan=False)))

    def load(self, maximum: int):
        return self.db.execute("SELECT id, payload FROM jobs LIMIT ?", (maximum,)).fetchall()

    def delete(self, job_id: str) -> None:
        with self.db:
            self.db.execute("DELETE FROM jobs WHERE id = ?", (job_id,))

    def close(self) -> None:
        try:
            if hasattr(self, "db"):
                self.db.close()
        finally:
            self.lock_file.close()
