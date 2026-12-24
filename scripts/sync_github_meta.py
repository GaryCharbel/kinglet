"""Syncs labels, milestones and tracking issues from .github/project-meta.yml to GitHub.

Usage:  python scripts/sync_github_meta.py [--dry-run] [owner/repo]
Needs:  the GitHub CLI (`gh`, authenticated) and PyYAML.

The repository is read from the `origin` remote unless given.

Idempotent: creates what is missing and updates what changed. It never deletes
or closes anything. With --dry-run it only reads from GitHub and prints what it
would do.

What the YAML owns (reset to the YAML value on every run):
  - a label's colour and description;
  - a milestone's title (through `renamed_from`) and description;
  - a tracking issue's title, its milestone, and the part of its body between
    the `<!-- sync:start -->` and `<!-- sync:end -->` markers.

What GitHub owns (never touched):
  - ticked boxes in a tracking issue: a tick is carried over as long as the
    scope item keeps the same text. Rewording an item in the YAML drops its
    tick, and the run says so;
  - anything written in a tracking issue outside the two markers;
  - extra labels on a tracking issue, its assignees and its open/closed state;
  - labels, milestones and issues that are not in the YAML.

A tracking issue is recognised by the `<!-- tracking:<id> -->` line in its
body (the milestone's `id` in the YAML), so renaming a milestone does not
create a second issue. Only issues carrying the `tracking` label are searched.
"""
import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote

import yaml

ROOT = Path(__file__).resolve().parents[1]
TRACKING_LABEL = "tracking"
TRACKING_PREFIX = "Tracking: "
SYNC_START = "<!-- sync:start -->"
SYNC_END = "<!-- sync:end -->"
FOOTER = "Pull requests for this phase link here with `Closes #N` or `Part of #N`."
ITEM_RE = re.compile(r"^\s*[-*]\s*\[( |x|X)\]\s+(.*?)\s*$")
RETRY_PAUSES = (5, 20, 60)  # seconds, on a secondary rate limit


# --- tracking issue body (pure functions, unit-tested) ---------------------


def tracking_marker(ms_id: str) -> str:
    return f"<!-- tracking:{ms_id} -->"


def _norm(text: str) -> str:
    return " ".join(text.split())


def _ticked(text: str) -> set[str]:
    """The scope items ticked in `text`, by normalised item text."""
    found = set()
    for line in text.splitlines():
        match = ITEM_RE.match(line)
        if match and match.group(1) in "xX":
            found.add(_norm(match.group(2)))
    return found


def _region(ms: dict, ticked: set[str]) -> str:
    lines = [SYNC_START]
    if ms.get("description"):
        lines += [ms["description"], ""]
    lines += ["## Scope", ""]
    for item in ms["tracking"]["scope"]:
        box = "x" if _norm(item) in ticked else " "
        lines.append(f"- [{box}] {item}")
    lines += ["", FOOTER, SYNC_END]
    return "\n".join(lines)


class MalformedMarkers(ValueError):
    """The sync markers in an issue body are damaged; the body must not be rewritten."""


def merge_tracking_body(existing: str | None, ms: dict) -> tuple[str, list[str]]:
    """Returns (body to store, ticked items whose tick cannot be carried over).

    Only the region between the sync markers is regenerated. Ticks survive
    when the item text is unchanged; everything outside the markers survives
    as written. A body with no markers at all (written before they existed)
    is migrated: ticks on scope items are carried over, and every other line,
    including checkbox lines that are not scope items, is kept below the
    region as a note.

    Raises MalformedMarkers when only one marker is present, a marker is
    repeated, or the end comes before the start: there is no safe way to tell
    the generated part from what a person wrote.
    """
    marker = tracking_marker(ms["id"])
    scope = {_norm(item) for item in ms["tracking"]["scope"]}
    if not existing or not existing.strip():
        return f"{marker}\n{_region(ms, set())}\n", []

    text = existing.replace("\r\n", "\n").replace("\r", "\n")
    starts, ends = text.count(SYNC_START), text.count(SYNC_END)
    start, end = text.find(SYNC_START), text.find(SYNC_END)
    if starts == 1 and ends == 1 and end > start:
        before, inside, after = text[:start], text[start:end], text[end + len(SYNC_END):]
        ticked = _ticked(inside)
    elif starts or ends:
        raise MalformedMarkers(
            f"expected one `{SYNC_START}` followed by one `{SYNC_END}`, "
            f"found {starts} start and {ends} end marker(s)"
            + (" in the wrong order" if starts == 1 and ends == 1 else "")
        )
    else:
        # Migration: no markers yet. Ticks on scope items move into the
        # region; every line that is not one of the old generated lines
        # stays as a note, including a person's own checkbox lines.
        ticked = _ticked(text) & scope
        generated = {_norm(ms.get("description", "")), "## Scope", _norm(FOOTER), ""}

        def is_scope_item(line: str) -> bool:
            match = ITEM_RE.match(line)
            return bool(match) and _norm(match.group(2)) in scope

        notes = [
            line
            for line in text.splitlines()
            if not is_scope_item(line)
            and _norm(line) not in generated
            and not re.fullmatch(r"\s*<!-- tracking:[^>]* -->\s*", line)
        ]
        before, after = "", ("\n\n" + "\n".join(notes).strip() if notes else "")

    before = re.sub(r"[ \t]*<!-- tracking:[^>]* -->[ \t]*\n?", "", before)
    body = f"{marker}\n{before.lstrip(chr(10))}{_region(ms, ticked)}{after.rstrip()}\n"
    return body, sorted(ticked - scope)


def _canonical(text: str) -> str:
    """Line endings and checkbox spelling (`* [X]` vs `- [x]`) evened out."""
    lines = []
    for line in text.replace("\r\n", "\n").replace("\r", "\n").strip().split("\n"):
        match = ITEM_RE.match(line)
        if match:
            line = f"- [{'x' if match.group(1) in 'xX' else ' '}] {match.group(2)}"
        lines.append(line.rstrip())
    return "\n".join(lines)


def same_body(have: str | None, want: str) -> bool:
    """True when storing `want` would change nothing that matters."""
    return _canonical(have or "") == _canonical(want)


def find_tracking_issue(issues: list[dict], ms: dict) -> dict | None:
    """By the id marker first; by title (current or former) for old issues."""
    marker = tracking_marker(ms["id"])
    for issue in issues:
        if marker in (issue.get("body") or ""):
            return issue
    titles = {TRACKING_PREFIX + title for title in [ms["title"], *former_titles(ms)]}
    for issue in issues:
        if issue["title"] in titles and "<!-- tracking:" not in (issue.get("body") or ""):
            return issue
    return None


def former_titles(ms: dict) -> list[str]:
    former = ms.get("renamed_from") or []
    return [former] if isinstance(former, str) else list(former)


# --- GitHub access ----------------------------------------------------------


def repo_from_remote() -> str:
    result = subprocess.run(
        ["git", "-C", str(ROOT), "remote", "get-url", "origin"], capture_output=True
    )
    url = result.stdout.decode("utf-8", "replace").strip()
    match = re.search(r"github\.com[:/]([^/]+/[^/]+?)(?:\.git)?/?$", url)
    if not match:
        sys.exit(
            f"Could not read owner/repo from the origin remote ({url or 'no origin remote'}).\n"
            "Pass it explicitly: python scripts/sync_github_meta.py owner/repo"
        )
    return match.group(1)


def explain(args: tuple[str, ...], stderr: str) -> str:
    """What failed and what to do about it."""
    call = f"gh api {' '.join(args)}"
    low = stderr.lower()
    if "rate limit" in low:
        advice = (
            "GitHub is rate-limiting these requests. Wait a few minutes and run the sync again: "
            "it continues from where it stopped."
        )
    elif "http 401" in low or "gh auth login" in low or "bad credentials" in low:
        advice = "You are not signed in. Run `gh auth login`, then run the sync again."
    elif "http 403" in low or "http 404" in low:
        advice = (
            "The repository was not found or your account cannot write to it. Check the "
            "owner/repo and `gh auth status` (the token needs the `repo` scope), then run again."
        )
    elif "http 422" in low:
        advice = (
            "GitHub rejected the values. Check this entry in .github/project-meta.yml: a label "
            "colour is 6 hex digits without '#', a label description is at most 100 characters, "
            "names and titles are not empty or duplicated."
        )
    else:
        advice = "Check your network and `gh auth status`, then run the sync again (it is safe to repeat)."
    return f"GitHub refused `{call}`:\n  {stderr.strip() or 'no error text'}\n{advice}"


def gh(*args: str, body: dict | None = None, sleep=time.sleep) -> object:
    cmd = ["gh", "api", *args]
    if body is not None:
        cmd += ["--input", "-"]
    payload = json.dumps(body).encode() if body is not None else None
    for pause in (*RETRY_PAUSES, None):
        try:
            result = subprocess.run(cmd, input=payload, capture_output=True)
        except FileNotFoundError:
            sys.exit("The GitHub CLI (`gh`) is not installed or not on PATH. Install it from https://cli.github.com and run again.")
        if result.returncode == 0:
            out = result.stdout.decode("utf-8").strip()
            return json.loads(out) if out else None
        stderr = result.stderr.decode("utf-8", "replace")
        if pause is not None and "secondary rate limit" in stderr.lower():
            print(f"  GitHub asked to slow down; waiting {pause} s before trying again")
            sleep(pause)
            continue
        sys.exit(explain(args, stderr))
    return None


def gh_list(path: str) -> list:
    """All pages of a list endpoint as one list."""
    pages = gh(path, "--paginate", "--slurp")
    return [item for page in pages for item in page]


# --- the sync ---------------------------------------------------------------


def validate_meta(meta: dict) -> list[str]:
    """Problems in the YAML that would make the sync lose or mix up data."""
    problems = []
    ids = [ms.get("id") for ms in meta["milestones"]]
    if not all(ids) or len(set(ids)) != len(ids):
        problems.append(
            "Every milestone needs its own `id:` (it ties the milestone to its tracking issue). "
            "Add the missing or duplicated ids."
        )
    for ms in meta["milestones"]:
        seen = set()
        for item in (ms.get("tracking") or {}).get("scope", []):
            where = f"Milestone \"{ms.get('title')}\", scope item \"{_norm(str(item))[:60]}\""
            if "\n" in str(item).strip():
                problems.append(
                    f"{where}: spans several lines. A scope item is one checkbox line; "
                    "write it on one line or split it into several items."
                )
            if _norm(str(item)) in seen:
                problems.append(
                    f"{where}: appears twice. Ticks are matched by item text, so each item "
                    "in a milestone must be different. Reword or remove one."
                )
            seen.add(_norm(str(item)))
    return problems


def load_meta() -> dict:
    meta = yaml.safe_load((ROOT / ".github" / "project-meta.yml").read_text("utf-8"))
    problems = validate_meta(meta)
    if problems:
        sys.exit(
            "Fix .github/project-meta.yml and run again:\n" + "\n".join(f"  - {p}" for p in problems)
        )
    return meta


def sync(repo: str, meta: dict, dry: bool, pause=time.sleep) -> int:
    changes = 0

    def write(note: str, *call: str, body: dict) -> object:
        nonlocal changes
        changes += 1
        print(("would " if dry else "") + note)
        return None if dry else gh(*call, body=body)

    print(f"Repository: {repo}" + ("  (dry run: nothing is written)" if dry else ""))

    # Labels. GitHub treats label names case-insensitively.
    existing = {l["name"].lower(): l for l in gh_list(f"repos/{repo}/labels?per_page=100")}
    for label in meta["labels"]:
        name = label["name"]
        want = {"color": label["color"].lower(), "description": label.get("description", "")}
        have = existing.get(name.lower())
        if have is None:
            write(f"+ label  {name}", f"repos/{repo}/labels", "-X", "POST", body={"name": name, **want})
        elif (have["name"], have["color"].lower(), have.get("description") or "") != (
            name, want["color"], want["description"],
        ):
            write(
                f"~ label  {name}",
                f"repos/{repo}/labels/{quote(have['name'], safe='')}", "-X", "PATCH",
                body={"new_name": name, **want},
            )

    # Milestones.
    milestones = {m["title"]: m for m in gh_list(f"repos/{repo}/milestones?state=all&per_page=100")}
    for ms in meta["milestones"]:
        title, desc = ms["title"], ms.get("description", "")
        have = milestones.get(title)
        if have is None:
            old = next((t for t in former_titles(ms) if t in milestones), None)
            if old is not None:
                have = milestones.pop(old)
                write(
                    f"~ milestone  {old} -> {title}",
                    f"repos/{repo}/milestones/{have['number']}", "-X", "PATCH",
                    body={"title": title, "description": desc},
                )
                milestones[title] = {**have, "title": title, "description": desc}
            else:
                made = write(
                    f"+ milestone  {title}",
                    f"repos/{repo}/milestones", "-X", "POST",
                    body={"title": title, "description": desc},
                )
                if made:
                    milestones[title] = made
        elif (have.get("description") or "") != desc:
            write(
                f"~ milestone  {title}",
                f"repos/{repo}/milestones/{have['number']}", "-X", "PATCH",
                body={"description": desc},
            )

    # Tracking issues.
    issues = [
        i
        for i in gh_list(f"repos/{repo}/issues?state=all&labels={quote(TRACKING_LABEL)}&per_page=100")
        if "pull_request" not in i
    ]
    owner = repo.split("/")[0]
    for ms in meta["milestones"]:
        if "tracking" not in ms:
            continue
        title = TRACKING_PREFIX + ms["title"]
        labels = sorted({TRACKING_LABEL, *ms["tracking"].get("areas", [])})
        number = (milestones.get(ms["title"]) or {}).get("number")
        have = find_tracking_issue(issues, ms)
        if have is None:
            body, _ = merge_tracking_body(None, ms)
            payload = {"title": title, "body": body, "labels": labels, "assignees": [owner]}
            if number is not None:
                payload["milestone"] = number
            made = write(f"+ issue  {title}", f"repos/{repo}/issues", "-X", "POST", body=payload)
            if made:
                pause(1)  # GitHub asks for a gap between content-creating requests
            continue
        try:
            body, dropped = merge_tracking_body(have.get("body"), ms)
        except MalformedMarkers as problem:
            body, dropped = have.get("body") or "", []
            print(
                f"  ! #{have['number']} {title}: its text was left untouched because the sync "
                f"markers are damaged ({problem}). Edit the issue so the generated part sits "
                f"between one `{SYNC_START}` line and one `{SYNC_END}` line, then run again."
            )
        patch: dict = {}
        if have["title"] != title:
            patch["title"] = title
        if not same_body(have.get("body"), body):
            patch["body"] = body
            for item in dropped:
                print(
                    f"  ! #{have['number']}: the tick on \"{item}\" "
                    + ("would be" if dry else "is")
                    + " dropped: that scope item is no longer in the YAML (reworded or removed). "
                    "Tick the new item on GitHub if it is done."
                )
        have_labels = {l["name"] for l in have.get("labels", [])}
        if not set(labels) <= have_labels:
            patch["labels"] = sorted(have_labels | set(labels))
        if number is not None and (have.get("milestone") or {}).get("number") != number:
            patch["milestone"] = number
        if patch:
            write(
                f"~ issue  #{have['number']} {title} ({', '.join(patch)})",
                f"repos/{repo}/issues/{have['number']}", "-X", "PATCH",
                body=patch,
            )

    if changes == 0:
        print("Labels, milestones and tracking issues are in sync.")
    elif dry:
        print(f"{changes} change(s) would be made. Run without --dry-run to apply them.")
    else:
        print(f"Done: {changes} change(s) applied.")
    return changes


def main(argv: list[str] | None = None) -> None:
    # Titles contain non-ASCII characters; Windows consoles default to a legacy code page.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(
        description="Sync labels, milestones and tracking issues from .github/project-meta.yml to GitHub."
    )
    parser.add_argument("repo", nargs="?", help="owner/repo (default: read from the origin remote)")
    parser.add_argument("--dry-run", action="store_true", help="only read from GitHub and print what would change")
    args = parser.parse_args(argv)
    if args.repo and not re.fullmatch(r"[^/\s]+/[^/\s]+", args.repo):
        parser.error(f"'{args.repo}' is not in owner/repo form")
    sync(args.repo or repo_from_remote(), load_meta(), args.dry_run)


if __name__ == "__main__":
    main()
