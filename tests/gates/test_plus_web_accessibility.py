"""Regression gates for the 2026-12 usability scan.

These are intentionally narrow source checks: they keep the structural
accessibility fixes from silently disappearing. Runtime behavior still needs
the keyboard/screen-reader manual pass described in the scan report.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "plus" / "apps" / "web" / "src"
SHELLS = [
    WEB / "components" / "shell" / "ConsoleShell.tsx",
    WEB / "components" / "shell" / "PortalShell.tsx",
    WEB / "components" / "shell" / "JudgeShell.tsx",
]
STYLES = WEB / "styles"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def test_shells_have_a_skip_link_and_main_target() -> None:
    for path in SHELLS:
        text = read(path)
        assert 'className="skip-link"' in text, f"{path.name}: missing skip link"
        assert 'href="#main"' in text, f"{path.name}: skip link target"
        assert 'id="main"' in text, f"{path.name}: main landmark id"
        assert "tabIndex={-1}" in text, f"{path.name}: main must be focusable"


def test_routes_set_a_descriptive_document_title() -> None:
    routes = WEB / "routes"
    missing: list[str] = []
    for path in sorted(routes.glob("*.tsx")):
        if path.name == "__root.tsx":
            continue
        text = read(path)
        if "<h1" not in text:
            continue
        if "useDocumentTitle" not in text and "document.title" not in text:
            missing.append(path.name)
    assert not missing, f"routes with an h1 but no page title: {missing}"


def test_route_change_moves_focus_to_main() -> None:
    root = read(WEB / "routes" / "__root.tsx")
    assert 'getElementById("main")' in root
    assert "focus(" in root


def test_legacy_inputs_have_visible_focus() -> None:
    portal = read(STYLES / "portal.css")
    assert ".code-field input:focus-visible" in portal
    studio = read(STYLES / "studio.css")
    assert ".field select:focus-visible" in studio


def test_required_fields_expose_aria_required() -> None:
    for name in ("QuestionField.tsx", "FileMetadataField.tsx"):
        text = read(WEB / "components" / "form" / name)
        assert "aria-required={question.required}" in text, f"{name}: aria-required"


def test_editor_tabs_follow_the_apg_pattern() -> None:
    text = read(WEB / "components" / "studio" / "DefinitionEditor.tsx")
    markers = (
        'aria-controls="definition-panel-',
        "tabIndex={tab === ",
        "onKeyDown",
        'role="tabpanel"',
    )
    for marker in markers:
        assert marker in text, f"DefinitionEditor tabs missing {marker}"


def test_console_navigation_uses_plain_language() -> None:
    text = read(SHELLS[0])
    for old in ('label: "Workspace"', 'label: "Ops"', 'label: "Studio"', 'label: "Live"'):
        assert old not in text, f"console nav still exposes the internal label {old}"


def test_toasts_are_dismissible() -> None:
    text = read(WEB / "components" / "ui" / "Toast.tsx")
    assert "toast__close" in text
    assert 'aria-label="关闭提示"' in text


def test_workspace_onboarding_is_wired() -> None:
    assert (WEB / "components" / "workspace" / "WorkspaceOnboarding.tsx").is_file()
    workspace = read(WEB / "routes" / "workspace.tsx")
    assert "<WorkspaceOnboarding activities={activities} />" in workspace


def test_no_route_uses_a_raw_english_nav_label() -> None:
    portal = read(SHELLS[1])
    assert re.search(r">\s*Ops\s*<", portal) is None
    assert re.search(r">\s*Studio\s*<", portal) is None
    assert re.search(r">\s*Live\s*<", portal) is None
