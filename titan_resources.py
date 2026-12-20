"""Container-aware download admission policy."""
from pathlib import Path

HARD_MEMORY_PERCENT = 95
SLOW_MEMORY_PERCENT = 80
RECOVER_MEMORY_PERCENT = 70
CGROUP = Path("/sys/fs/cgroup")


def memory_percent() -> int | None:
    """Return cgroup v2 memory usage as an integer percent, if measurable."""
    try:
        limit = int((CGROUP / "memory.max").read_text().strip())
        used = int((CGROUP / "memory.current").read_text().strip())
    except (OSError, ValueError):
        return None
    if limit <= 0 or used < 0:
        return None
    return min(100, used * 100 // limit)


class DownloadCapacity:
    def __init__(self, maximum: int, adaptive: bool):
        self.maximum = maximum
        self.adaptive = adaptive
        self.limit = maximum
        self.memory = None

    def update(self, memory: int | None) -> None:
        self.memory = memory
        if not self.adaptive:
            return
        if memory is None:
            self.limit = 1
        elif memory >= HARD_MEMORY_PERCENT:
            self.limit = 0
        elif memory >= SLOW_MEMORY_PERCENT:
            self.limit = 1
        elif memory <= RECOVER_MEMORY_PERCENT:
            self.limit = self.maximum
        else:
            self.limit = max(1, self.limit)
