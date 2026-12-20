"""Promote a CI-checked Render commit and roll back a confirmed unhealthy live deploy."""
from __future__ import annotations

import json
import os
import re
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

IN_PROGRESS = {"created", "queued", "build_in_progress", "update_in_progress", "pre_deploy_in_progress"}
FAILED = {"build_failed", "update_failed", "pre_deploy_failed", "canceled"}
HEX_SHA = re.compile(r"[a-f0-9]{40}")
DEPLOY_ID = re.compile(r"dep-[a-z0-9]+")
SERVICE_ID = re.compile(r"srv-[a-z0-9]+")


class ReleaseError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request_json(url, *, token=None, body=None):
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = Request(url, data=json.dumps(body).encode() if body is not None else None, headers=headers)
    with build_opener(NoRedirect()).open(request, timeout=10) as response:
        return json.loads(response.read(1024 * 1024))


class Render:
    def __init__(self, service_id, key):
        if not SERVICE_ID.fullmatch(service_id) or not key:
            raise ReleaseError("RENDER_SERVICE_ID and RENDER_API_KEY are required")
        self.url = f"https://api.render.com/v1/services/{service_id}"
        self.key = key

    def request(self, path="", body=None):
        try:
            return request_json(self.url + path, token=self.key, body=body)
        except (OSError, ValueError):
            raise ReleaseError("Render API request failed; verify deployment state in Render.") from None

    def current(self):
        entries = [item["deploy"] for item in self.request("/deploys?limit=20")]
        if any(item["status"] in IN_PROGRESS for item in entries):
            raise ReleaseError("Render reports another deployment in progress")
        live = [item for item in entries if item["status"] == "live"]
        if len(live) != 1:
            raise ReleaseError("A unique live deployment could not be verified")
        return live[0]

    def wait(self, deployment):
        deployment_id = deploy_id(deployment)
        deadline = time.monotonic() + 720
        while time.monotonic() < deadline:
            status = self.request(f"/deploys/{deployment_id}")["status"]
            if status == "live" or status in FAILED:
                return status
            if status not in IN_PROGRESS:
                raise ReleaseError(f"Unexpected Render deployment state: {status}")
            time.sleep(10)
        raise ReleaseError("Timed out waiting for Render; verify deployment state before retrying")


def deploy_id(deployment):
    identifier = deployment.get("id", "")
    if not DEPLOY_ID.fullmatch(identifier):
        raise ReleaseError("Render did not return a valid deployment ID")
    return identifier


def health_url(service):
    url = urlsplit(service["serviceDetails"]["url"])
    if (url.scheme != "https" or not re.fullmatch(r"[a-z0-9-]+\.onrender\.com", url.netloc)
            or url.path not in {"", "/"} or url.query or url.fragment):
        raise ReleaseError("A Render-hosted HTTPS service URL is required")
    return f"https://{url.netloc}/api/health"


def probe(url, revision=None):
    try:
        data = request_json(url)
    except HTTPError as error:
        # 429 means the health signal was rate limited. Other HTTP failures are
        # observed responses from the selected service and count as unhealthy.
        return None if error.code == 429 else False
    except URLError:
        return None
    except (OSError, TimeoutError):
        return None
    except ValueError:
        return False
    return (isinstance(data, dict) and data.get("status") == "ok" and data.get("ffmpeg") is True
            and (revision is None or data.get("revision") == revision))


def samples(url, revision, expected, attempts=5):
    consecutive = 0
    for index in range(attempts):
        consecutive = consecutive + 1 if probe(url, revision) is expected else 0
        if consecutive >= 3:
            return True
        if index + 1 < attempts:
            time.sleep(8)
    return False


def promote(render, commit):
    service = render.request()
    if service.get("autoDeploy") != "no":
        raise ReleaseError("Disable Render autodeploy before using managed promotion")
    url = health_url(service)
    baseline = render.current()
    baseline_id = deploy_id(baseline)
    baseline_commit = (baseline.get("commit") or {}).get("id")
    if not isinstance(baseline_commit, str) or not HEX_SHA.fullmatch(baseline_commit):
        raise ReleaseError("The live baseline is not a known Git-backed deploy")
    if not samples(url, None, True, attempts=3):
        raise ReleaseError("The live baseline health could not be verified")
    if baseline_commit == commit:
        print("The verified commit is already serving.")
        return

    if deploy_id(render.current()) != baseline_id:
        raise ReleaseError("The live baseline changed during preflight")

    candidate = render.request("/deploys", {"commitId": commit})
    candidate_id = deploy_id(candidate)
    if render.wait(candidate) != "live":
        if deploy_id(render.current()) != baseline_id or not samples(url, None, True, attempts=3):
            raise ReleaseError("Candidate failed and the original baseline could not be verified")
        raise ReleaseError("Candidate failed before becoming live; the healthy baseline is still serving")

    if samples(url, commit, True):
        print(f"Verified live Render deployment {candidate_id}.")
        return
    if not samples(url, commit, False):
        raise ReleaseError("Live candidate health is inconclusive; verify service in Render")
    current = render.current()
    if deploy_id(current) != candidate_id or (current.get("commit") or {}).get("id") != commit:
        raise ReleaseError("Live deployment changed before rollback; verify service in Render")

    rollback = render.request("/rollback", {"deployId": baseline_id})
    if render.wait(rollback) != "live":
        raise ReleaseError("Render did not mark the rollback live")
    restored = render.current()
    if (deploy_id(restored) != deploy_id(rollback)
            or (restored.get("commit") or {}).get("id") != baseline_commit
            or not samples(url, None, True)):
        raise ReleaseError("Rollback was requested but the restored deployment could not be verified")
    raise ReleaseError(f"Candidate failed health checks; restored verified baseline {baseline_id}")


def main():
    commit = os.getenv("GITHUB_SHA", "")
    if os.getenv("GITHUB_REF") != "refs/heads/main" or not HEX_SHA.fullmatch(commit):
        raise ReleaseError("Promotion requires a verified main commit")
    promote(Render(os.getenv("RENDER_SERVICE_ID", ""), os.getenv("RENDER_API_KEY", "")), commit)


if __name__ == "__main__":
    try:
        main()
    except ReleaseError as error:
        raise SystemExit(str(error)) from None
