GET /api/admin/overview returns authenticated admin analytics. Fields: titan.platform_downloads, titan.recent_error_codes, titan.timing_seconds, titan.scope.

TITAN_MEMORY_GUARD=1 enables rejection of new worker attempts at 95% cgroup memory use. Default off. Manual retry after pressure subsides. For rollback use a known-good Render deployment if available, or revert the offending commit and redeploy. Never automatically replay uncertain jobs. Durable recovery is not implemented.
