"""Exercise promotion decisions without making GitHub or Render API calls."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from unittest.mock import Mock

import pytest

spec = spec_from_file_location("titan_release", Path(__file__).resolve().parents[1] / "scripts/titan_release.py")
release = module_from_spec(spec)
spec.loader.exec_module(release)

OLD = "a" * 40
NEW = "b" * 40
BASE = {"id": "dep-baseline", "commit": {"id": OLD}}
CANDIDATE = {"id": "dep-candidate", "commit": {"id": NEW}}
ROLLBACK = {"id": "dep-rollback", "commit": {"id": OLD}}
SERVICE = {"autoDeploy": "no", "serviceDetails": {"url": "https://test.onrender.com"}}


def test_healthy_candidate_does_not_rollback(monkeypatch):
    render = Mock()
    render.request.side_effect = [SERVICE, CANDIDATE]
    render.current.return_value = BASE
    render.wait.return_value = "live"
    monkeypatch.setattr(release, "samples", Mock(return_value=True))
    release.promote(render, NEW)
    render.request.assert_called_with("/deploys", {"commitId": NEW})


def test_confirmed_unhealthy_live_candidate_rolls_back(monkeypatch):
    render = Mock()
    render.request.side_effect = [SERVICE, CANDIDATE, ROLLBACK]
    render.current.side_effect = [BASE, BASE, CANDIDATE, ROLLBACK]
    render.wait.return_value = "live"
    monkeypatch.setattr(release, "samples", Mock(side_effect=[True, False, True, True]))
    with pytest.raises(release.ReleaseError, match="restored verified baseline"):
        release.promote(render, NEW)
    render.request.assert_called_with("/rollback", {"deployId": BASE["id"]})


@pytest.mark.parametrize(("status", "samples", "message"), [
    ("live", [True, False, False], "inconclusive"),
    ("build_failed", [True, True], "healthy baseline is still serving"),
])
def test_uncertain_or_never_live_candidate_sends_no_rollback(monkeypatch, status, samples, message):
    render = Mock()
    render.request.side_effect = [SERVICE, CANDIDATE]
    render.current.return_value = BASE
    render.wait.return_value = status
    monkeypatch.setattr(release, "samples", Mock(side_effect=samples))
    with pytest.raises(release.ReleaseError, match=message):
        release.promote(render, NEW)
    assert render.request.call_count == 2


def test_competing_deployment_blocks_rollback(monkeypatch):
    render = Mock()
    render.request.side_effect = [SERVICE, CANDIDATE]
    render.current.return_value = BASE
    render.wait.return_value = "live"
    monkeypatch.setattr(release, "samples", Mock(side_effect=[True, False, True]))
    with pytest.raises(release.ReleaseError, match="changed before rollback"):
        release.promote(render, NEW)
    assert render.request.call_count == 2


def test_transport_failure_breaks_health_failure_streak(monkeypatch):
    monkeypatch.setattr(release.time, "sleep", lambda _: None)
    monkeypatch.setattr(release, "probe", Mock(side_effect=[False, False, None, False, False]))
    assert not release.samples("unused", NEW, False)
