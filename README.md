# Personal Website

personal website to distribute products

Generated from [devkit](https://github.com/alexandrec90/devkit)'s project
template. The agent harness in `scripts/hooks/` is vendored from there — see
`CLAUDE.md`, "Vendored agent harness".

## Quick start

```bash
cp .env.example .env          # then fill in the placeholders
uv sync --all-extras          # creates .venv from the committed uv.lock
# no uv? pip install -e ".[dev]" works, but resolves fresh instead of from the lock
pytest
```

In VS Code, `Ctrl+Shift+B` runs the default build task and the task quick-pick
(`Ctrl+Shift+P` → "Run Task") lists everything else, each with a one-line `detail`
explaining what it costs and what it touches.


## The website

`site/` is the whole website: plain HTML, CSS and one script that a Cloudflare Worker
serves as static assets. There is no build step. Open `site/index.html` in a browser to
preview it.

**The look:** one screen of psychedelic 90s cartoon, with no scrolling and no menus.
`site/psych.js` draws the wallpaper in three parallax layers (drifting stars and dots,
eyes that follow the pointer, no two alike: sleepy, twitchy, bloodshot, lashed,
spiral-pupilled..., and now and then a flyer crossing the screen: a pop-tart cat on a
rainbow, a snake, a UFO, a smiling cloud, a winged eyeball) and the jittery cartoon
cursor. Drifting things are drawn on canvases; the fixed eyes are one SVG changed only
12 times a second, which is what keeps it fast. Nothing on the page can be selected or
dragged. Everything a
visitor can use is a *portal* (a sun, a mouth, an eye, a doorway, a wobbly-stemmed
flower, a smiley and a skull sprouting dancing mushrooms, scattered and in different
sizes) that stays shut until hovered or focused and then opens on what is inside: the
resume (`site/docs/`, a standalone page), LinkedIn, GitHub, and slots for what is
coming. The comment at the top
of `site/index.html` explains them. `tests/test_site.py` fails on a link outside a
portal, or a portal missing one of its parts.

**Deploying:** the site is live at <https://personal-website.alexandrec89.workers.dev/>.
The Cloudflare Worker `personal-website` is connected to this repo and runs
`npx wrangler deploy` on every push to `main`. `wrangler.jsonc` holds the settings: it
serves `site/` and answers unknown paths with `site/404.html`. Every other branch is
built with `npx wrangler preview`, which needs the file's empty `previews` block. Keep it free of comments,
because `tests/test_site.py` reads it as plain JSON.

**Adding an installer:** copy it to `site/downloads/` (each file must be under 25 MB,
Cloudflare's per-file limit for static assets) and turn its "coming soon" portal in
`site/index.html` into a download link, as the comment at the top of that file says.
`tests/test_site.py` fails the PR gate on a broken link, a file over the limit, or any
mention of GitHub on the site.

## Layout

```text
site/                 the static website Cloudflare Pages serves
personal_website/                  application code
tests/                tests
scripts/                 project scripts (Python, each with tests)
scripts/hooks/           vendored agent harness — edit upstream in devkit
.devkit.toml      the per-project harness seam (NOT vendored)
```

## CI

`.github/workflows/pr-gate.yml` runs lint, tests, and the harness drift check on
every PR. The drift check is only meaningful when it can see devkit — if it prints
"nothing to do (skipping)", the gate is inert and the wiring needs fixing. Locally,
where `DEVKIT_DIR` is usually unset, `pre-commit run devkit-drift --all-files` is the
same check against the devkit rev pinned in `.pre-commit-config.yaml`.

`.github/dependabot.yml` opens weekly dependency PRs, and
`.github/workflows/dependabot-automerge.yml` merges every one of them once the gate
passes, majors included: the gate is the review, so keep it covering what you care
about. To hold one bump back, close it or comment `@dependabot ignore this major
version`: a removed `automerge` label comes back on Dependabot's next rebase.

That auto-merge workflow is **vendored** from devkit, so `sync-devkit.py --check`
compares it byte-for-byte and editing it here shows up as drift. Keep the gate's title
`PR Gate`: the auto-merge workflow waits on it by name, and a rename makes the merge job
inert without turning anything red.

`.github/actions/setup-python-env/` is **yours**, by contrast. devkit shipped it through
that same channel for one release and pulled it back out when two projects turned out to
install in ways `uv sync` cannot express, so it now arrives from `templates/` as a
one-shot copy: nothing compares it, and rewriting its steps to match how this project
installs is the supported move rather than drift. What owning it costs is the other
direction — later devkit fixes to that file never reach here.
