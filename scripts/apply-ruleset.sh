#!/usr/bin/env bash
# Applies .github/rulesets/protected-branches.json to the GitHub repository:
# creates the ruleset, or updates the existing one with the same name.
# Safe to run again.
#
# Usage: scripts/apply-ruleset.sh [--dry-run] [--force] [owner/repo]
#   --dry-run  print what it would do (guard result, create or update); change nothing
#   --force    apply even though no "CI passed" check exists yet
# The repository is read from the origin remote unless given.
#
# The ruleset requires a check named "CI passed" on main and develop. Until a
# workflow reports that check nothing can be merged into either branch, so the
# script refuses to apply unless the latest commit on develop has a check run
# with that name from GitHub Actions. This expects the CI workflow to run on
# pushes to develop (it does), so the commit at the tip of develop has it.
#
# The ruleset is strict on both branches: a pull request must be up to date
# with its target. After a release, main is ahead of develop by the release
# merge, so the next release first brings main back into develop: branch from
# develop, merge main into that branch, and land it through a pull request.
set -euo pipefail
cd "$(dirname "$0")/.."
file=.github/rulesets/protected-branches.json
check="CI passed"
actions_app=15368  # GitHub Actions; the same id the ruleset pins for the check

dry=0 force=0 repo=""
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry=1 ;;
    --force) force=1 ;;
    -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "✖ Unknown option '$arg'. Usage: scripts/apply-ruleset.sh [--dry-run] [--force] [owner/repo]" >&2; exit 2 ;;
    *) repo="$arg" ;;
  esac
done

# python3 on Windows can be a store stub that does nothing: use whichever runs.
py=""
for candidate in python3 python; do
  if "$candidate" -c "" >/dev/null 2>&1; then py="$candidate"; break; fi
done
if [[ -z "$py" ]]; then
  echo "✖ Python was not found (tried python3 and python). Install Python 3 and run again." >&2
  exit 1
fi

if [[ -z "$repo" ]]; then
  url=$(git remote get-url origin 2>/dev/null || true)
  repo=$(printf '%s' "$url" | sed -E 's#^.*github\.com[:/]##; s#\.git$##; s#/$##')
fi
if [[ ! "$repo" =~ ^[^/[:space:]]+/[^/[:space:]]+$ ]]; then
  echo "✖ Could not read owner/repo from the origin remote. Pass it: scripts/apply-ruleset.sh owner/repo" >&2
  exit 1
fi

err=$(mktemp)
trap 'rm -f "$err"' EXIT

# One request: check runs named "CI passed", from GitHub Actions, on the
# commit at the tip of the develop branch.
if ! runs=$(gh api "repos/$repo/commits/heads/develop/check-runs?check_name=${check// /%20}&app_id=$actions_app&per_page=1" --jq '.total_count' 2>"$err"); then
  echo "✖ GitHub refused to read the checks on the develop branch of $repo: $(cat "$err")" >&2
  echo "  Check 'gh auth status', the owner/repo, and that a develop branch exists." >&2
  exit 1
fi
blocked=0
if [[ "$runs" == "0" ]]; then
  missing="Looked for a check run named '$check' from GitHub Actions on the latest commit of the develop branch of $repo: none found."
  if [[ "$dry" == 1 ]]; then
    blocked=1
  elif [[ "$force" == 1 ]]; then
    echo "! $missing Applying anyway (--force)."
  else
    echo "✖ Not applying. $missing" >&2
    echo "  The ruleset requires that check, so nothing could be merged into main or develop." >&2
    echo "  Land the CI workflow on develop and let it finish there, then run this again (or pass --force)." >&2
    exit 1
  fi
fi

name=$("$py" -c "import json,sys;print(json.load(open(sys.argv[1]))['name'])" "$file")
if ! list=$(gh api "repos/$repo/rulesets" 2>"$err"); then
  echo "✖ GitHub refused to list rulesets on $repo: $(cat "$err")" >&2
  echo "  Check 'gh auth status' and that you administer the repository. Rulesets need a public repository or a paid plan." >&2
  exit 1
fi
existing=$(printf '%s' "$list" | "$py" -c "import json,sys;print(next((str(r['id']) for r in json.load(sys.stdin) if r['name']==sys.argv[1]),''))" "$name")

if [[ "$dry" == 1 ]]; then
  if [[ "$blocked" == 1 && "$force" == 1 ]]; then
    echo "Guard: $missing --force would apply anyway."
  elif [[ "$blocked" == 1 ]]; then
    echo "Guard: would refuse. $missing"
    echo "       A real run stops here until the CI workflow has run on develop (or --force is passed)."
  else
    echo "Guard: passes, the latest commit on develop has a '$check' check from GitHub Actions."
  fi
  if [[ -n "$existing" ]]; then
    echo "Would update ruleset '$name' (#$existing) on $repo. Nothing was changed."
  else
    echo "Would create ruleset '$name' on $repo. Nothing was changed."
  fi
  exit 0
fi

if [[ -n "$existing" ]]; then
  if ! gh api -X PUT "repos/$repo/rulesets/$existing" --input "$file" >/dev/null 2>"$err"; then
    echo "✖ GitHub refused to update ruleset '$name' on $repo: $(cat "$err")" >&2
    echo "  Check that $file is valid and that you administer the repository, then run again." >&2
    exit 1
  fi
  echo "✔ Updated ruleset '$name' (#$existing) on $repo"
else
  if ! gh api -X POST "repos/$repo/rulesets" --input "$file" >/dev/null 2>"$err"; then
    echo "✖ GitHub refused to create ruleset '$name' on $repo: $(cat "$err")" >&2
    echo "  Check that $file is valid and that you administer the repository, then run again." >&2
    exit 1
  fi
  echo "✔ Created ruleset '$name' on $repo"
fi
for branch in main develop; do
  gh api "repos/$repo/rules/branches/$branch" --jq '.[].type' | sed "s/^/  $branch rule: /"
done
