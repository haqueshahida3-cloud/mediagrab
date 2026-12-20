"""Run against a local or staging instance: API_BASE_URL=http://127.0.0.1:8000 python -m unittest discover -s tests -p test_api_engine_x_contract.py."""
import json
import os
import unittest
from urllib.request import urlopen, Request
from urllib.error import HTTPError

BASE = os.environ.get("API_BASE_URL")

@unittest.skipUnless(BASE, "Set API_BASE_URL to a running test instance")
class APIEngineContract(unittest.TestCase):
    def call(self, path, payload=None):
        request = Request(BASE.rstrip("/") + path, data=None if payload is None else json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
        try:
            response = urlopen(request, timeout=15)
        except HTTPError as exc:
            response = exc
        with response:
            return response.status, response.headers, json.load(response)

    def test_capabilities(self):
        status, headers, data = self.call("/api/v1/capabilities")
        self.assertEqual(status, 200)
        self.assertEqual(data["contract_version"], 1)
        self.assertEqual(headers["Cache-Control"], "no-store")
        self.assertRegex(headers["X-Request-ID"], r"^[0-9a-f]{32}$")

    def test_batch_limit(self):
        for entries in ([], [{"url": "https://example.com"}] * 6):
            status, _, _ = self.call("/api/v1/media/batch-info", {"entries": entries})
            self.assertEqual(status, 422)

    def test_invalid_quality(self):
        status, _, _ = self.call("/api/download", {"url": "https://example.com", "quality": "²"})
        self.assertEqual(status, 400)

    def test_job_cache(self):
        status, headers, _ = self.call("/api/jobs")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Cache-Control"], "no-store")

    def test_batch_download_limit(self):
        for entries in ([], [{"url": "https://example.com"}] * 6):
            status, _, _ = self.call("/api/v1/jobs/batch", {"entries": entries})
            self.assertEqual(status, 422)

    def test_openapi_routes(self):
        status, _, data = self.call("/api/openapi.json")
        self.assertEqual(status, 200)
        for path, method in (("/api/v1/capabilities", "get"),
                             ("/api/v1/media/batch-info", "post"),
                             ("/api/v1/jobs/batch", "post")):
            self.assertIn(method, data["paths"][path])

        operations = [operation["operationId"] for methods in data["paths"].values()
                      for operation in methods.values() if isinstance(operation, dict) and "operationId" in operation]
        self.assertEqual(len(operations), len(set(operations)))
        health = data["paths"]["/api/health"]
        self.assertIn("head", health)
        self.assertNotEqual(health["get"]["operationId"], health["head"]["operationId"])
