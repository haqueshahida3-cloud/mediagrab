"""Resource boundaries and crash recovery with real manager/SQLite and offline workers."""
import json
import threading
from types import SimpleNamespace

import pytest

from app import jobs, titan_resources
from app.config import settings

URL = "https://www.youtube.com/watch?v=abcdefghijk"
DOWNLOAD = dict(url=URL, platform="youtube", kind="video", quality="best", options={}, client_ip="offline")


@pytest.fixture
def managers(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    monkeypatch.setattr(settings, "download_dir", tmp_path / "jobs")
    settings.download_dir.mkdir()
    monkeypatch.setattr(settings, "titan_persistent_jobs", True)
    monkeypatch.setattr(settings, "titan_dynamic_concurrency", True)
    monkeypatch.setattr(settings, "max_concurrent_downloads", 2)
    opened = []

    def make():
        manager = jobs.JobManager()
        manager.start()
        opened.append(manager)
        return manager

    yield make
    for manager in reversed(opened):
        manager.shutdown()


@pytest.mark.parametrize(("limit", "used", "expected"), [
    ("100", "94", 94), ("100", "95", 95), ("100", "1000", 100),
    ("max", "100", None), ("0", "100", None), ("100", "-1", None), (None, None, None),
])
def test_cgroup_boundaries(tmp_path, monkeypatch, limit, used, expected):
    monkeypatch.setattr(titan_resources, "CGROUP", tmp_path)
    if limit is not None:
        (tmp_path / "memory.max").write_text(limit)
        (tmp_path / "memory.current").write_text(used)
    assert titan_resources.memory_percent() == expected


def test_concurrency_hysteresis():
    capacity = titan_resources.DownloadCapacity(4, True)
    for sample, expected in [(None, 1), (70, 4), (79, 4), (80, 1), (71, 1), (95, 0), (94, 1), (69, 4)]:
        capacity.update(sample)
        assert capacity.limit == expected
    fixed = titan_resources.DownloadCapacity(4, False)
    fixed.update(99)
    assert fixed.limit == 4


@pytest.mark.parametrize(("enabled", "memory", "disk_error", "expected"), [
    ("0", 99, False, "offline_stop"), ("1", 94, False, "offline_stop"),
    ("1", 95, False, "resource_busy"), ("1", None, False, "offline_stop"),
    ("1", 95, True, "disk_full"),
])
def test_resource_guard_in_worker(managers, monkeypatch, enabled, memory, disk_error, expected):
    monkeypatch.setattr(settings, "titan_dynamic_concurrency", False)
    monkeypatch.setenv("TITAN_MEMORY_GUARD", enabled)
    monkeypatch.setattr(jobs, "memory_percent", lambda: memory)
    m = managers()

    def download(*args):
        raise jobs.MediaError("offline", "offline_stop")

    if disk_error:
        monkeypatch.setattr(jobs.shutil, "disk_usage", lambda path: SimpleNamespace(free=0))
    monkeypatch.setattr(m, "_download", download)
    job = jobs.Job(id="1234567890abcdef", **DOWNLOAD)
    m._run(job, job.run_token)
    assert job.error_code == expected


def test_dispatch_fifo_and_saturation(managers, monkeypatch):
    monkeypatch.setattr(settings, "titan_max_pending_jobs", 3)
    monkeypatch.setattr(jobs, "memory_percent", lambda: 96)
    m = managers()
    submitted = []
    monkeypatch.setattr(m.executor, "submit", lambda fn, job, token: submitted.append(job.id))
    first, second, third = [m.create(**DOWNLOAD) for _ in range(3)]
    assert m.queue_position(third) == 3
    with pytest.raises(jobs.MediaError, match="queue is full") as error:
        m.create(**DOWNLOAD)
    assert error.value.status == 429
    assert submitted == []
    monkeypatch.setattr(jobs, "memory_percent", lambda: 82)
    m.refresh_capacity()
    assert submitted == [first.id]
    monkeypatch.setattr(jobs, "memory_percent", lambda: 60)
    m.refresh_capacity()
    assert submitted == [first.id, second.id]
    assert m.queue_position(third) == 1
    m.running.clear()  # Submissions above were recorded without starting worker threads.


def test_restart_restores_same_ids_without_replaying(managers, monkeypatch):
    monkeypatch.setattr(jobs, "memory_percent", lambda: 99)
    m = managers()
    interrupted = m.create(**DOWNLOAD)
    paused = m.create(**DOWNLOAD)
    m.pause(paused.id)
    finished = m.create(**DOWNLOAD)
    output = settings.download_dir / finished.id / "result.mp4"
    output.parent.mkdir()
    output.write_bytes(b"offline fixture")
    m._checkpoint(finished, status="finished", stage="finished", finished=jobs.time.time(),
                  filepath=str(output), filename=output.name, filesize=output.stat().st_size)
    m.shutdown()
    restored = managers()
    assert restored.titan_status()["recovery"]["restored"] == 3
    assert restored.get(interrupted.id).public()["error_code"] == "interrupted"
    assert restored.get(paused.id).status == "paused"
    assert restored.get(finished.id).public()["file_url"].endswith("/file")
    assert restored.pending == {}
    assert restored.running == {}
    restored.retry(interrupted.id)
    assert restored.get(interrupted.id).status == "queued"
    restored.cancel(interrupted.id)
    restored.remove(paused.id)
    restored.shutdown()
    again = managers()
    assert again.get(interrupted.id).status == "cancelled"
    assert again.get(paused.id) is None


def test_running_download_is_checkpointed_on_success(managers, monkeypatch):
    monkeypatch.setattr(jobs, "memory_percent", lambda: 40)
    m = managers()
    done = threading.Event()
    monkeypatch.setattr(m, "_verify_output", lambda *a: None)
    original = m._run_reserved

    def finish(job, directory):
        path = directory / "result.mp4"
        path.write_bytes(b"offline fixture")
        return path

    def run(job, token):
        original(job, token)
        done.set()

    monkeypatch.setattr(m, "_download", finish)
    monkeypatch.setattr(m, "_run_reserved", run)
    job = m.create(**DOWNLOAD)
    assert done.wait(3)
    assert job.status == "finished"
    _, data = m.journal.load(1)[0]
    assert json.loads(data)["status"] == "finished"


def test_restore_rejects_external_output_and_second_worker(managers, tmp_path, monkeypatch):
    monkeypatch.setattr(jobs, "memory_percent", lambda: 99)
    m = managers()
    with pytest.raises(RuntimeError, match="single worker"):
        managers()
    job = m.create(**DOWNLOAD)
    outside = tmp_path / "private-file"
    outside.write_text("private")
    assert not m._valid_output(outside, settings.download_dir / job.id)
    m._checkpoint(job, status="finished", stage="finished", filepath=str(outside), finished=jobs.time.time())
    m.shutdown()
    restored = managers()
    assert restored.get(job.id) is None
    assert outside.read_text() == "private"


def test_admin_overview_requires_session_and_hides_journal_details(monkeypatch):
    from fastapi.testclient import TestClient
    from app import admin
    from app.main import app

    client = TestClient(app)
    monkeypatch.setattr(settings, "admin_token", "")
    assert client.get("/api/admin/overview").status_code == 404
    monkeypatch.setattr(settings, "admin_token", "test-admin-fixture-token")
    assert client.get("/api/admin/overview").status_code == 401
    monkeypatch.setattr(admin, "youtube_diagnostics", lambda: {
        "cookies_present": True, "cooldown_seconds": 12, "challenge_dependencies_present": True,
    })
    monkeypatch.setattr(admin.monitor, "versions", lambda: {"ffmpeg": "offline"})
    client.cookies.set(admin.COOKIE, admin._new_session())
    response = client.get("/api/admin/overview")
    assert response.status_code == 200
    assert response.headers["Cache-Control"] == "no-store"
    youtube = response.json()["youtube"]
    assert youtube["health_status"] == "cooldown"
    assert youtube["cookie_status"] in {"unverified", "rotation_warning"}
    assert youtube["workers"] == response.json()["titan"]["concurrency"]
    titan = response.json()["titan"]
    assert set(titan["recovery"]) == {"enabled", "restored", "journal_errors"}
    assert 0 <= titan["concurrency"]["effective"] <= titan["concurrency"]["maximum"]
    assert "filepath" not in response.text and "test-admin-fixture-token" not in response.text
