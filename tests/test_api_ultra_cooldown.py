"""Network-free tests of the actual cooldown functions in jobs.py."""
import ast
import pathlib
import threading
import types
import unittest


class CooldownTests(unittest.TestCase):
    def setUp(self):
        source = pathlib.Path(__file__).resolve().parents[1] / "jobs.py"
        if not source.exists():
            source = source.parent / "app" / source.name
        tree = ast.parse(source.read_text())
        names = {"_youtube_cooldown_lock", "_youtube_cooldown_until", "_youtube_last_throttle", "_youtube_throttle_streak"}
        funcs = {"_youtube_cooldown_remaining", "_record_youtube_throttle"}
        nodes = [n for n in tree.body if
                 (isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id in names for t in n.targets))
                 or (isinstance(n, ast.FunctionDef) and n.name in funcs)]
        self.now = 1000.0
        self.env = {"threading": threading, "time": types.SimpleNamespace(monotonic=lambda: self.now)}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "jobs.py", "exec"), self.env)

    def remaining(self):
        return self.env["_youtube_cooldown_remaining"]()

    def throttle(self):
        self.env["_record_youtube_throttle"]()

    def test_bounded_backoff(self):
        self.assertEqual(self.remaining(), 0)
        for delay in (60, 120, 240, 300, 300):
            self.throttle()
            self.assertEqual(self.remaining(), delay)
            self.now += delay
            self.assertEqual(self.remaining(), 0)

    def test_reset_after_quiet_period(self):
        self.throttle()
        self.now += 60
        self.throttle()
        self.now += 900
        self.throttle()
        self.assertEqual(self.remaining(), 60)

    def test_read_does_not_extend(self):
        self.throttle()
        self.now += 30
        self.assertEqual(self.remaining(), 30)
        self.now += 30
        self.assertEqual(self.remaining(), 0)
