"""Cancellation lifecycle regression; no network, media tools or background workers."""
import threading
from types import SimpleNamespace

import pytest

from app.jobs import JobManager, Job
from app.config import settings


@pytest.fixture
def manager(monkeypatch, tmp_path):
    m = JobManager.__new__(JobManager)
    m.jobs = {}
    m.lock = threading.Lock()
    m.stats = {'completed': 0, 'bytes': 0, 'failed': 0}
    m.submissions = []
    m.executor = SimpleNamespace(submit=lambda *args: m.submissions.append(args))
    monkeypatch.setattr(settings, 'download_dir', tmp_path)
    monkeypatch.setattr(m, '_check_disk', lambda: None)
    return m


def job(manager, status='queued', kind='video'):
    j = Job(id='0123456789abcdef', url='https://www.youtube.com/watch?v=abcdefghijk', platform='youtube', kind=kind, quality='best', options={}, client_ip='test', status=status)
    manager.jobs[j.id] = j
    return j


@pytest.mark.parametrize('status', ['queued', 'paused'])
def test_cancel_pending_stops_stale_worker_and_retry_is_explicit(manager, monkeypatch, status):
    j = job(manager, status)
    monkeypatch.setattr(manager, '_download', lambda *a: pytest.fail('Cancelled job must not download'))
    manager.cancel(j.id)
    assert j.status == 'cancelled' and j.cancel_requested
    manager._run(j, j.run_token)
    assert j.status == 'cancelled' and not manager.submissions
    manager.retry(j.id)
    assert j.status == 'queued' and not j.cancel_requested
    assert len(manager.submissions) == 1


def test_pause_resume_invalidates_old_queued_run(manager, monkeypatch):
    j = job(manager)
    old_token = j.run_token
    manager.pause(j.id)
    manager.resume(j.id)
    monkeypatch.setattr(manager, '_download', lambda *a: pytest.fail('Stale run must exit'))
    manager._run(j, old_token)
    assert j.status == 'queued'
    assert len(manager.submissions) == 1


def test_gallery_cancel_at_final_output_does_not_publish_finished_file(manager, monkeypatch):
    j = job(manager, kind='gallery')
    def finish_then_cancel(j, directory):
        output = directory / 'result.zip'
        output.write_bytes(b'fake local output')
        manager.cancel(j.id)
        return output
    monkeypatch.setattr(manager, '_run_gallery', finish_then_cancel)
    manager._run(j, j.run_token)
    assert j.status == 'cancelled'
    assert manager.stats['completed'] == 0
    assert not j.filepath
    assert not (settings.download_dir / j.id).exists()


def test_cancelling_finished_job_does_not_rewrite_it(manager):
    j = job(manager, status='finished')
    manager.cancel(j.id)
    assert j.status == 'finished' and not j.cancel_requested
