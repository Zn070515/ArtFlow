"""Gate for web route registration.

Every page component under `plus/apps/web/src/routes/` must be reachable from
the TanStack Router tree in `router.tsx`. A page file that exists but is never
imported is a dead feature: the UI links to it, but the SPA falls through to
the not-found route. `__root.tsx` is the shell, not a page, and `*.test.tsx`
files are not routes.

Run this after adding or removing a page. It is intentionally a file-level
check: it proves reachability, not that a page is linked from navigation.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ROUTE_DIR = ROOT / "plus" / "apps" / "web" / "src" / "routes"
ROUTER = ROOT / "plus" / "apps" / "web" / "src" / "router.tsx"

LAZY_IMPORT = re.compile(r'import\("\./routes/([A-Za-z0-9_$.-]+)\.js"\)')


def _route_files() -> set[str]:
    return {
        path.stem
        for path in sorted(ROUTE_DIR.glob("*.tsx"))
        if not path.stem.endswith(".test") and path.stem != "__root"
    }


def test_every_web_route_file_is_mounted() -> None:
    router = ROUTER.read_text(encoding="utf-8")
    mounted = set(LAZY_IMPORT.findall(router))
    missing = sorted(_route_files() - mounted)
    assert not missing, (
        "web route files exist but are not mounted in router.tsx: "
        + ", ".join(f"routes/{name}.tsx" for name in missing)
    )


def test_router_does_not_reference_missing_pages() -> None:
    mounted = set(LAZY_IMPORT.findall(ROUTER.read_text(encoding="utf-8")))
    existing = _route_files()
    dangling = sorted(mounted - existing)
    assert not dangling, (
        "router.tsx imports route files that do not exist: "
        + ", ".join(f"routes/{name}.tsx" for name in dangling)
    )
