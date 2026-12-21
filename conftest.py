import os
import socket
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

import pytest

# Isolate runtime data and make the app package importable
os.environ.setdefault("DATA_DIR", tempfile.mkdtemp(prefix="mediagrab-test-"))
os.environ.setdefault("SECRET_KEY", "test-secret")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


@pytest.fixture(autouse=True)
def offline_platform_dns(request, monkeypatch):
    """These HTTP contract tests stub platform requests and need deterministic DNS too."""
    if Path(request.node.path).name not in {
        "test_comment_viewer.py", "test_comments.py", "test_content_types.py",
        "test_regressions.py", "test_url_resolver.py",
    }:
        return
    from app import utils

    def public_dns(host, port, *, type):
        if utils.detect_platform(f"https://{host}") != "other":
            return [(socket.AF_INET, type, 0, "", ("93.184.216.34", port))]
        return socket.getaddrinfo(host, port, type=type)

    # Scope the DNS stub to URL validation. Keep the security tests' real resolver controls.
    monkeypatch.setattr(utils, "socket", SimpleNamespace(getaddrinfo=public_dns, SOCK_STREAM=socket.SOCK_STREAM))
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        monkeypatch.delenv(name, raising=False)
