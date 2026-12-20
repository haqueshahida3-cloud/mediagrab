import ast
import unittest
from pathlib import Path
from unittest.mock import Mock

source = Path(__file__).resolve().parents[1] / "jobs.py"
tree = ast.parse(source.read_text())
guard = next(n for n in ast.walk(tree) if isinstance(n, ast.If) and "TITAN_MEMORY_GUARD" in ast.unparse(n.test))
code = compile(ast.Module(body=[guard], type_ignores=[]), str(source), "exec")

class MediaError(Exception):
    pass

class MemoryGuardTests(unittest.TestCase):
    def run_guard(self, enabled, limit, used):
        path = Mock()
        path.return_value.read_text.side_effect = [limit, used]
        exec(code, {"os": Mock(environ={"TITAN_MEMORY_GUARD": enabled}), "Path": path, "MediaError": MediaError})
        return path

    def test_disabled(self):
        self.run_guard("0", "100", "100").assert_not_called()

    def test_below_threshold(self):
        self.run_guard("1", "100", "94")

    def test_threshold(self):
        with self.assertRaises(MediaError):
            self.run_guard("1", "100", "95")

    def test_unlimited(self):
        self.run_guard("1", "max", "100")

    def test_missing(self):
        self.run_guard("1", OSError("missing"), "100")
