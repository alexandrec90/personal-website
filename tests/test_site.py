"""Checks on the static site in `site/`, which Cloudflare Pages serves as-is.

They guard what the host will not tell you until a deploy or a visitor finds it:
a link to a file that is not there, a file over Pages' per-file limit, and a
stray reference to the code host that the site is meant not to show.
"""

import json
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser
from itertools import pairwise
from pathlib import Path
from urllib.parse import urlsplit

import pytest

SITE = Path(__file__).resolve().parent.parent / "site"

# Standalone documents (the resume) served as they are: not part of the toon
# scene, so the scene's own rules (portals only, psych.js loaded) skip them.
DOCS = SITE / "docs"
SCENE_PAGES = sorted(p for p in SITE.rglob("*.html") if DOCS not in p.parents)

# Cloudflare Pages rejects a deploy containing any single file larger than this.
PAGES_MAX_FILE_BYTES = 25 * 1024 * 1024


class _RefCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.refs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        for name, value in attrs:
            if name in ("href", "src") and value:
                self.refs.append(value)


def collect_refs(html: str) -> list[str]:
    """Every `href` and `src` value in the document, in order."""
    parser = _RefCollector()
    parser.feed(html)
    return parser.refs


def local_target(ref: str, page: Path, root: Path) -> Path | None:
    """The file a reference resolves to inside `root`, or None if it is not local.

    External URLs, `mailto:`-style schemes and same-page `#anchors` are not local.
    A root-relative path (`/style.css`) resolves against `root`; anything else
    against the page's directory. A path ending in `/` means its `index.html`.
    """
    parts = urlsplit(ref)
    if parts.scheme or parts.netloc or not parts.path:
        return None
    base = root if parts.path.startswith("/") else page.parent
    target = base / parts.path.lstrip("/")
    if parts.path.endswith("/"):
        target = target / "index.html"
    return target


def broken_refs(page: Path, root: Path) -> list[str]:
    """References on `page` whose local target does not exist as a file."""
    broken = []
    for ref in collect_refs(page.read_text(encoding="utf-8")):
        target = local_target(ref, page, root)
        if target is not None and not target.is_file():
            broken.append(ref)
    return broken


def oversized_files(root: Path, limit: int) -> list[Path]:
    """Files under `root` larger than `limit` bytes."""
    return [p for p in root.rglob("*") if p.is_file() and p.stat().st_size > limit]


# Every interactive thing on the site is a portal: an object that is closed until
# hovered or focused, then opens on the prize inside. Each kind needs these parts.
PORTAL_PARTS = {
    "mouth": ("mouth-throat", "prize", "lip-top", "lip-bottom"),
    # The lids sit in `eye-lids`, which clips them to the eye, under `eye-rim`.
    "eye": ("eye-white", "eye-iris", "prize", "eye-lids", "lid-top", "lid-bottom", "eye-rim"),
    "sun": ("sun-rays", "sun-disc", "prize", "sun-face"),
    "flower": ("seg", "flower-disc", "prize", "flower-face"),
    "smiley": ("smiley-face", "smiley-mouth", "prize", "smiley-smile"),
    "skull": ("skull-head", "skull-jaw", "skull-throat", "prize", "seg"),
    "door": ("door-inside", "prize", "door-leaf"),
}


@dataclass
class Found:
    """An `<a>` or a `.portal`: what names it, its own classes, and those inside it."""

    label: str
    classes: set[str]
    inner: set[str] = field(default_factory=set)


class _PortalCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.found: list[Found] = []
        self._open: Found | None = None
        self._tag = ""
        self._depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        found = dict(attrs)
        classes = set((found.get("class") or "").split())
        if self._open is not None:
            self._open.inner.update(classes)
            if tag == self._tag:
                self._depth += 1
        elif tag == "a" or "portal" in classes:
            label = found.get("href") or found.get("class") or tag
            self._open, self._tag, self._depth = Found(label, classes), tag, 1

    def handle_endtag(self, tag: str) -> None:
        if self._open is not None and tag == self._tag:
            self._depth -= 1
            if self._depth == 0:
                self.found.append(self._open)
                self._open = None


def portals(html: str) -> list[Found]:
    """Every link and every `.portal` element in the document, in order."""
    parser = _PortalCollector()
    parser.feed(html)
    return parser.found


def portal_kind(found: Found) -> str | None:
    """The one portal kind `found` is declared as, or None if it is none or several."""
    kinds = [kind for kind in PORTAL_PARTS if kind in found.classes]
    return kinds[0] if "portal" in found.classes and len(kinds) == 1 else None


def unhidden_items(html: str) -> list[str]:
    """Labels of links and portals that are not a complete portal of one kind."""
    bad = []
    for found in portals(html):
        kind = portal_kind(found)
        if kind is None or not set(PORTAL_PARTS[kind]) <= found.inner:
            bad.append(found.label)
    return bad


def _strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)


def keyframe_offsets(css: str) -> dict[str, list[float]]:
    """Each `@keyframes` block's offsets as fractions of a cycle, sorted, ends included."""
    found = {}
    pattern = r"@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}"
    for name, body in re.findall(pattern, _strip_comments(css)):
        offsets = {0.0, 1.0}
        for selector in re.findall(r"([^{}]+)\{", body):
            for part in (p.strip() for p in selector.split(",")):
                named = {"from": 0.0, "to": 1.0}
                offsets.add(named[part] if part in named else float(part.rstrip("%")) / 100)
        found[name] = sorted(offsets)
    return found


_NOT_A_NAME = re.compile(
    r"[\d.]+m?s|infinite|linear|ease[\w-]*|alternate[\w-]*|normal|forwards|backwards|both"
)


def background_animations(css: str) -> list[tuple[str, str, float, int]]:
    """(selector, keyframes, duration in s, steps or 0) of each `#psych-bg` animation."""
    found = []
    for selector, body in re.findall(r"([^{}]+)\{([^{}]*)\}", _strip_comments(css)):
        selector = selector.strip()
        declared = re.search(r"(?<![\w-])animation\s*:\s*([^;]+)", body)
        if not selector.startswith("#psych-bg") or not declared:
            continue
        value = declared.group(1)
        duration = re.search(r"(?<![\w.])(\d*\.?\d+)s\b", value)
        steps = re.search(r"steps\(\s*(\d+)", value)
        tokens = re.sub(r"steps\([^)]*\)", " ", value).split()
        name = next(t for t in tokens if not _NOT_A_NAME.fullmatch(t))
        found.append(
            (
                selector,
                name,
                float(duration.group(1)) if duration else 0.0,
                int(steps.group(1)) if steps else 0,
            )
        )
    return found


def pose_change_times(duration: float, steps: int, offsets: list[float]) -> list[float]:
    """Seconds into a cycle at which a stepped animation jumps to a new pose."""
    times: list[float] = []
    for start, end in pairwise(offsets):
        times.extend(duration * (start + (end - start) * j / steps) for j in range(steps))
    return times


def slot_settings(css: str) -> dict[str, dict[str, str]]:
    """Custom properties of each top-level `.slot-N` rule, outside any `@media`."""
    css = _strip_comments(css)
    css = re.sub(r"@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}", "", css)
    found: dict[str, dict[str, str]] = {}
    for name, body in re.findall(r"\.(slot-\d+)\s*\{([^{}]*)\}", css):
        found[name] = dict(re.findall(r"(--[\w-]+)\s*:\s*([^;]+?)\s*(?:;|$)", body))
    return found


def portal_slots(html: str) -> dict[str, str]:
    """Each portal kind on the page and the `slot-N` class it sits in."""
    found = {}
    for portal in portals(html):
        kind = portal_kind(portal)
        slot = next((c for c in portal.classes if re.fullmatch(r"slot-\d+", c)), None)
        if kind and slot:
            found[kind] = slot
    return found


def cursor_hiding_selectors(css: str) -> list[str]:
    """Selectors of every rule that sets `cursor: none`."""
    css = _strip_comments(css)
    selectors: list[str] = []
    for selector, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        if re.search(r"cursor\s*:\s*none", body):
            selectors.extend(s.strip() for s in selector.split(","))
    return selectors


# --- helper behaviour -------------------------------------------------------


def test_collect_refs_finds_href_and_src():
    html = '<a href="a.html">x</a><img src="b.png"><link rel="x" href="c.css">'
    assert collect_refs(html) == ["a.html", "b.png", "c.css"]


def test_collect_refs_skips_empty_and_valueless_attributes():
    assert collect_refs('<a href="">x</a><a href>y</a><p>z</p>') == []


@pytest.mark.parametrize(
    "ref",
    ["https://example.com/x", "//cdn.example.com/x.js", "mailto:me@example.com", "#games"],
)
def test_local_target_ignores_non_local_refs(tmp_path: Path, ref: str):
    assert local_target(ref, tmp_path / "index.html", tmp_path) is None


def test_local_target_resolves_relative_to_page(tmp_path: Path):
    page = tmp_path / "games" / "index.html"
    assert local_target("play.js", page, tmp_path) == tmp_path / "games" / "play.js"


def test_local_target_resolves_root_relative_to_root(tmp_path: Path):
    page = tmp_path / "games" / "index.html"
    assert local_target("/style.css", page, tmp_path) == tmp_path / "style.css"


def test_local_target_drops_query_and_fragment(tmp_path: Path):
    page = tmp_path / "index.html"
    assert local_target("style.css?v=2#x", page, tmp_path) == tmp_path / "style.css"


def test_local_target_directory_means_index(tmp_path: Path):
    page = tmp_path / "index.html"
    assert local_target("/", page, tmp_path) == tmp_path / "index.html"
    assert local_target("games/", page, tmp_path) == tmp_path / "games" / "index.html"


def test_broken_refs_reports_only_missing_files(tmp_path: Path):
    (tmp_path / "style.css").write_text("", encoding="utf-8")
    page = tmp_path / "index.html"
    page.write_text(
        '<link href="style.css"><a href="missing.exe">d</a><a href="https://x.test">e</a>',
        encoding="utf-8",
    )
    assert broken_refs(page, tmp_path) == ["missing.exe"]


def test_oversized_files_uses_strict_limit(tmp_path: Path):
    (tmp_path / "at.bin").write_bytes(b"x" * 10)
    (tmp_path / "over.bin").write_bytes(b"x" * 11)
    assert oversized_files(tmp_path, 10) == [tmp_path / "over.bin"]


def portal_html(kind: str, href: str | None = "a.html", drop: str = "") -> str:
    """A complete portal of `kind` (a link, or a span when `href` is None), minus `drop`."""
    parts = "".join(f'<span class="{p}"></span>' for p in PORTAL_PARTS[kind] if p != drop)
    if href is None:
        return f'<span class="portal {kind}" tabindex="0">{parts}</span>'
    return f'<a class="portal {kind}" href="{href}">{parts}</a>'


@pytest.mark.parametrize("kind", sorted(PORTAL_PARTS))
def test_unhidden_items_accepts_a_complete_portal_of_each_kind(kind: str):
    assert unhidden_items(portal_html(kind)) == []
    assert unhidden_items(portal_html(kind, href=None)) == []


def test_unhidden_items_reports_a_plain_link():
    html = portal_html("mouth") + '<a href="b.html">b</a>'
    assert unhidden_items(html) == ["b.html"]


@pytest.mark.parametrize("kind", sorted(PORTAL_PARTS))
def test_unhidden_items_reports_a_portal_missing_a_part(kind: str):
    assert unhidden_items(portal_html(kind, drop="prize")) == ["a.html"]


def test_unhidden_items_reports_a_portal_of_no_kind_or_two():
    html = '<span class="portal">x</span><a class="portal eye mouth" href="m">m</a>'
    assert unhidden_items(html) == ["portal", "m"]


def test_unhidden_items_ignores_parts_outside_the_portal():
    html = '<span class="mouth-throat prize lip-top lip-bottom"></span><a class="portal mouth" href="c">c</a>'
    assert unhidden_items(html) == ["c"]


def test_unhidden_items_ignores_commented_out_links():
    assert unhidden_items('<!-- <a href="x.exe">x</a> -->') == []


def test_portals_keeps_nested_spans_inside_their_portal():
    html = (
        '<span class="portal door"><span class="door-inside"><span class="prize">'
        '<span>x</span></span></span><span class="door-leaf"></span></span>'
        '<span class="door-leaf"></span>'
    )
    [found] = portals(html)
    assert found.inner == {"door-inside", "prize", "door-leaf"}
    assert portal_kind(found) == "door"


def test_cursor_hiding_selectors_splits_selector_lists_and_skips_others():
    css = "a, b { cursor: none; }\nc { cursor: pointer; }\nd{cursor:none}"
    assert cursor_hiding_selectors(css) == ["a", "b", "d"]


def test_keyframe_offsets_reads_percent_lists_from_and_to():
    css = "@keyframes a { 0%, 50% { x: 1 } 75% { x: 2 } } @keyframes b { to { x: 3 } } /* @keyframes c { 10% {} } */"
    assert keyframe_offsets(css) == {"a": [0.0, 0.5, 0.75, 1.0], "b": [0.0, 1.0]}


def test_background_animations_reads_only_wallpaper_rules():
    css = (
        "#psych-bg .a { animation: jit 0.5s steps(1) infinite; }\n"
        "#psych-bg .b { transform: none; }\n"
        ".mouth { animation: chomp 2s steps(3) infinite; }\n"
        "#psych-bg .c { animation: spin 7s linear infinite; }"
    )
    assert background_animations(css) == [
        ("#psych-bg .a", "jit", 0.5, 1),
        ("#psych-bg .c", "spin", 7.0, 0),
    ]


def test_pose_change_times_splits_each_segment_into_its_steps():
    assert pose_change_times(2.0, 1, [0.0, 0.25, 1.0]) == [0.0, 0.5]
    assert pose_change_times(1.0, 4, [0.0, 1.0]) == [0.0, 0.25, 0.5, 0.75]


def test_slot_settings_reads_top_level_slots_and_skips_media():
    css = (
        ".slot-1 { --x: 10%; --k: 1.2; }\n"
        "/* .slot-9 { --x: 1%; } */\n"
        "@media (orientation: portrait) { :root { --u0: 1px; } .slot-1 { --x: 99%; } }\n"
        ".slot-2 { --x: 50%; --y: 5% }\n"
        ".other { --x: 0; }"
    )
    assert slot_settings(css) == {
        "slot-1": {"--x": "10%", "--k": "1.2"},
        "slot-2": {"--x": "50%", "--y": "5%"},
    }


def test_portal_slots_maps_each_kind_to_its_slot():
    html = (
        '<span class="portal sun slot-1" tabindex="0"></span>'
        '<a class="portal door slot-4" href="d"></a>'
        '<span class="portal eye" tabindex="0"></span>'
    )
    assert portal_slots(html) == {"sun": "slot-1", "door": "slot-4"}


def test_cursor_hiding_selectors_reads_inside_media_and_ignores_comments():
    css = "/* x { cursor: none } */ @media (hover: hover) { e { color: red; cursor: none } }"
    assert cursor_hiding_selectors(css) == ["e"]


# --- the real site ----------------------------------------------------------


@pytest.mark.parametrize("page", SCENE_PAGES, ids=lambda p: p.name)
def test_site_hides_every_link_in_a_portal(page: Path):
    # The design puts every interactive thing inside an object that opens on
    # hover/focus: a sun, a mouth, an eye, a doorway, a flower, a smiley or a skull.
    assert unhidden_items(page.read_text(encoding="utf-8")) == []


def test_home_page_has_one_portal_of_each_kind():
    found = portals((SITE / "index.html").read_text(encoding="utf-8"))
    assert sorted(portal_kind(f) or "" for f in found) == sorted(PORTAL_PARTS)


def test_home_page_puts_the_sun_top_left():
    html = (SITE / "index.html").read_text(encoding="utf-8")
    slot = slot_settings((SITE / "style.css").read_text(encoding="utf-8"))[
        portal_slots(html)["sun"]
    ]
    assert float(slot["--x"].rstrip("%")) < 30
    assert float(slot["--y"].rstrip("%")) < 35


def test_home_page_portals_come_in_different_sizes():
    # Four portals of one size read as a tidy grid; the design wants them scattered.
    html = (SITE / "index.html").read_text(encoding="utf-8")
    slots = slot_settings((SITE / "style.css").read_text(encoding="utf-8"))
    scales = [slots[slot]["--k"] for slot in portal_slots(html).values()]
    assert len(scales) == len(PORTAL_PARTS)
    assert len(set(scales)) == len(scales)


def test_site_cannot_be_selected_or_dragged():
    # Holding the button and moving would otherwise select text or start a native
    # drag, which freezes the cartoon cursor and shows the browser's no-drop sign.
    css = _strip_comments((SITE / "style.css").read_text(encoding="utf-8"))
    assert re.search(r"(?<![\w-])user-select\s*:\s*none", css)
    assert re.search(r"-webkit-user-drag\s*:\s*none", css)
    js = (SITE / "psych.js").read_text(encoding="utf-8")
    for event in ("dragstart", "selectstart"):
        assert f'"{event}"' in js, event


@pytest.mark.parametrize("page", sorted(SITE.rglob("*.html")), ids=lambda p: p.name)
def test_site_has_no_menus(page: Path):
    assert "<nav" not in page.read_text(encoding="utf-8").lower()


def test_site_is_one_screen_that_never_scrolls():
    css = (SITE / "style.css").read_text(encoding="utf-8")
    assert re.search(r"html,\s*body\s*\{[^}]*overflow:\s*hidden", css)


@pytest.mark.parametrize("page", SCENE_PAGES, ids=lambda p: p.name)
def test_site_page_loads_the_toon_layer(page: Path):
    html = page.read_text(encoding="utf-8")
    assert re.search(r'<script src="/?psych\.js" defer></script>', html)


def test_native_cursor_is_hidden_only_after_script_draws_its_own():
    # psych.js adds `toon-cursor` to <html> once its cursor exists. A rule that hid
    # the native cursor without it would leave a visitor with no cursor at all
    # whenever the script failed, was blocked, or the device has no fine pointer.
    selectors = cursor_hiding_selectors((SITE / "style.css").read_text(encoding="utf-8"))
    assert selectors
    assert all(s.startswith("html.toon-cursor") for s in selectors)


def test_wallpaper_animations_step_on_the_twos():
    # The fixed motifs share one SVG that repaints whenever anything in it moves.
    # Stepping every animation on psych.js's 1/12 s grid keeps that to 12 repaints a
    # second; one off the grid repaints it on every display frame and the page crawls.
    css = (SITE / "style.css").read_text(encoding="utf-8")
    frames = keyframe_offsets(css)
    animations = background_animations(css)
    assert animations
    for selector, name, duration, steps in animations:
        assert steps, f"{selector} is not stepped"
        for t in pose_change_times(duration, steps, frames[name]):
            assert abs(t * 12 - round(t * 12)) < 0.01, f"{selector} changes pose at {t:.4f}s"


def test_site_honours_reduced_motion():
    for name in ("style.css", "psych.js"):
        assert "prefers-reduced-motion" in (SITE / name).read_text(encoding="utf-8"), name


@pytest.mark.parametrize("page", sorted(SITE.rglob("*.html")), ids=lambda p: p.name)
def test_site_page_links_the_svg_tab_icon(page: Path):
    # The 404 page can be served at any depth, and the resume sits in `docs/`,
    # so a page outside the root needs the root-relative path.
    html = page.read_text(encoding="utf-8")
    assert re.search(r'<link rel="icon" href="/?favicon\.svg" type="image/svg\+xml">', html)


def test_tab_icon_is_an_svg_document():
    svg = (SITE / "favicon.svg").read_text(encoding="utf-8")
    assert svg.lstrip().startswith("<svg") and 'xmlns="http://www.w3.org/2000/svg"' in svg
    assert "viewBox=" in svg


def test_home_page_shows_no_placeholder_credit():
    # A "(c) 2026 Your Name" footer once sat in the corner of the scene.
    html = (SITE / "index.html").read_text(encoding="utf-8")
    assert "<footer" not in html.lower()
    assert "&copy;" not in html and "\N{COPYRIGHT SIGN}" not in html


def test_home_page_title():
    html = (SITE / "index.html").read_text(encoding="utf-8")
    assert re.search(r"<title>Alexanadu</title>", html)


def test_site_has_home_and_404_pages():
    assert (SITE / "index.html").is_file()
    assert (SITE / "404.html").is_file()


@pytest.mark.parametrize("page", sorted(SITE.rglob("*.html")), ids=lambda p: p.name)
def test_site_page_has_no_broken_local_links(page: Path):
    assert broken_refs(page, SITE) == []


def test_site_files_fit_cloudflare_pages_limit():
    assert oversized_files(SITE, PAGES_MAX_FILE_BYTES) == []


def test_wrangler_config_serves_site_with_custom_404():
    # Kept free of comments so it parses as plain JSON. Without this file the
    # Cloudflare build generates one that serves a blank 404 instead of 404.html.
    config = json.loads((SITE.parent / "wrangler.jsonc").read_text(encoding="utf-8"))
    assert config["name"] == "personal-website"
    assert config["assets"]["directory"] == "site"
    assert config["assets"]["not_found_handling"] == "404-page"


def test_wrangler_config_allows_branch_previews():
    # Cloudflare builds a non-main branch with `npx wrangler preview`, which
    # refuses to run without a `previews` block, failing every PR's Workers Build.
    config = json.loads((SITE.parent / "wrangler.jsonc").read_text(encoding="utf-8"))
    assert config["previews"] == {}


def test_site_does_not_reveal_where_it_is_built_or_hosted():
    # The site is meant to be indistinguishable from a self-run one. Linking to
    # the owner's GitHub profile is deliberate; pointing at this site's own
    # repository, or loading anything GitHub hosts, is not.
    giveaways = ("alexandrec90/personal-website", "github.io", "githubusercontent")
    offenders = [
        f"{p.name}: {g}"
        for p in SITE.rglob("*")
        if p.is_file() and p.suffix in {".html", ".css", ".js"}
        for g in giveaways
        if g in p.read_text(encoding="utf-8").lower()
    ]
    assert offenders == []


def anchor_attrs(html: str) -> dict[str, dict[str, str | None]]:
    """Each `<a href>` in the document: its href mapped to all its attributes."""

    class _Anchors(HTMLParser):
        def __init__(self) -> None:
            super().__init__()
            self.found: dict[str, dict[str, str | None]] = {}

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            found = dict(attrs)
            if tag == "a" and found.get("href"):
                self.found[str(found["href"])] = found

    parser = _Anchors()
    parser.feed(html)
    return parser.found


def test_anchor_attrs_maps_href_to_attributes_and_skips_bare_anchors():
    html = '<a href="x" target="_blank">x</a><a name="y">y</a><p href="z"></p>'
    assert anchor_attrs(html) == {"x": {"href": "x", "target": "_blank"}}


def test_home_page_links_to_resume_linkedin_and_github_in_new_tabs():
    links = anchor_attrs((SITE / "index.html").read_text(encoding="utf-8"))
    wanted = {
        "docs/alex-charbonneau-resume.html",
        "https://www.linkedin.com/in/alexandre-c-297ba349/",
        "https://github.com/alexandrec90",
    }
    assert wanted <= set(links)
    for href in wanted:
        assert links[href].get("target") == "_blank", href
        assert "noopener" in (links[href].get("rel") or ""), href
