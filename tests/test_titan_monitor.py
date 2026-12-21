import ast
import threading
import time
import unittest
from collections import Counter, deque
from pathlib import Path

source = Path(__file__).resolve().parents[1] / "monitor.py"
if not source.exists():
    source = source.parent / "app" / source.name
tree = ast.parse(source.read_text())
cls = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "Monitor")
ns = dict(threading=threading, time=time, Counter=Counter, deque=deque)
exec(compile(ast.Module(body=[cls], type_ignores=[]), str(source), "exec"), ns)

class TitanMonitorTests(unittest.TestCase):
    def test_download_rates(self):
        m = ns["Monitor"]()
        m.result("download", "youtube", True)
        m.result("download", "youtube", False)
        m.result("info", "facebook", True)
        rates = m.snapshot()["titan"]["platform_downloads"]
        self.assertEqual(rates["youtube"]["success_percent"], 50)
        self.assertIsNone(rates["facebook"]["success_percent"])

    def test_empty_and_timing(self):
        m = ns["Monitor"]()
        self.assertEqual(m.snapshot()["titan"]["platform_downloads"], {})
        m.spend("download", 2)
        m.spend("download", -1)
        self.assertEqual(m.snapshot()["titan"]["timing_seconds"]["download"], 2)
