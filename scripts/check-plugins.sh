#!/usr/bin/env bash
# Policy checks for the devdigest-ai marketplace that `claude plugin validate` does not do.
# Runs the same way locally and in CI.
#
# Usage:
#   scripts/check-plugins.sh                  # all checks except the version bump
#   BASE_REF=origin/main scripts/check-plugins.sh
#                                             # also require a version bump for every
#                                             # plugin changed since BASE_REF
#
# Requires: bash, git, jq. Uses shellcheck when it is installed.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

CATALOG=".claude-plugin/marketplace.json"
SEMVER_RE='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$'
errors=0

fail() {
  echo "ERROR: $*" >&2
  errors=$((errors + 1))
}

command -v jq >/dev/null || { echo "jq is required" >&2; exit 2; }

# --- Catalog ----------------------------------------------------------------

[[ -f "$CATALOG" ]] || { echo "ERROR: $CATALOG not found" >&2; exit 1; }
jq empty "$CATALOG" 2>/dev/null || { echo "ERROR: $CATALOG is not valid JSON" >&2; exit 1; }

mapfile -t names < <(jq -r '.plugins[].name' "$CATALOG")

dupes="$(printf '%s\n' "${names[@]}" | sort | uniq -d)"
[[ -z "$dupes" ]] || fail "duplicate plugin names in $CATALOG: $dupes"

if [[ "$(printf '%s\n' "${names[@]}")" != "$(printf '%s\n' "${names[@]}" | LC_ALL=C sort)" ]]; then
  fail "plugins in $CATALOG must be sorted by name"
fi

# Every directory under plugins/ must be listed in the catalog.
for dir in plugins/*/; do
  [[ -d "$dir" ]] || continue
  dir_name="$(basename "$dir")"
  if ! grep -qxF "$dir_name" < <(printf '%s\n' "${names[@]}"); then
    fail "plugins/$dir_name is not listed in $CATALOG"
  fi
done

# --- Each plugin --------------------------------------------------------------

for name in "${names[@]}"; do
  entry="$(jq -c --arg n "$name" '.plugins[] | select(.name == $n)' "$CATALOG")"
  source="$(jq -r '.source | if type == "string" then . else "" end' <<<"$entry")"

  if [[ "$source" != "./plugins/$name" ]]; then
    fail "$name: source must be \"./plugins/$name\" (got \"$(jq -c '.source' <<<"$entry")\")"
    continue
  fi

  dir="plugins/$name"
  manifest="$dir/.claude-plugin/plugin.json"

  [[ -d "$dir" ]] || { fail "$name: directory $dir does not exist"; continue; }
  [[ -f "$manifest" ]] || { fail "$name: $manifest is missing"; continue; }
  jq empty "$manifest" 2>/dev/null || { fail "$name: $manifest is not valid JSON"; continue; }

  manifest_name="$(jq -r '.name // empty' "$manifest")"
  [[ "$manifest_name" == "$name" ]] || fail "$name: name in $manifest is \"$manifest_name\", must match the catalog entry"

  if jq -e 'has("version")' <<<"$entry" >/dev/null; then
    fail "$name: remove \"version\" from the catalog entry; it lives only in $manifest"
  fi

  version="$(jq -r '.version // empty' "$manifest")"
  if [[ ! "$version" =~ $SEMVER_RE ]]; then
    fail "$name: $manifest needs a SemVer \"version\" (got \"$version\")"
  fi

  description="$(jq -r '.description // empty' <<<"$entry")"
  (( ${#description} >= 10 )) || fail "$name: catalog entry needs a description of at least 10 characters"

  [[ -f "$dir/README.md" ]] || fail "$name: $dir/README.md is missing"
  if [[ ! -f "$dir/CHANGELOG.md" ]]; then
    fail "$name: $dir/CHANGELOG.md is missing"
  elif [[ -n "$version" ]] && ! grep -qE "^## \[?v?${version//./\\.}\]?([[:space:]]|$)" "$dir/CHANGELOG.md"; then
    fail "$name: $dir/CHANGELOG.md has no \"## $version\" section"
  fi

  [[ ! -f "$dir/CLAUDE.md" ]] || fail "$name: CLAUDE.md in a plugin root is not loaded; move the instructions into a skill"
done

# --- Files inside plugins -------------------------------------------------------

# Every JSON file must parse.
while IFS= read -r -d '' file; do
  jq empty "$file" 2>/dev/null || fail "$file is not valid JSON"
done < <(find plugins -type f -name '*.json' -print0)

# Hook, MCP and LSP configs: no absolute or parent paths, use ${CLAUDE_PLUGIN_ROOT}.
while IFS= read -r -d '' file; do
  if grep -nE '(^|[" =])(/home/|/Users/|/root/|~/|[A-Za-z]:\\\\)' "$file" >/dev/null; then
    fail "$file contains an absolute path; use \${CLAUDE_PLUGIN_ROOT} or \${CLAUDE_PLUGIN_DATA}"
  fi
  if grep -nE '\.\./' "$file" >/dev/null; then
    fail "$file references a parent directory (../); installed plugins cannot see files outside their directory"
  fi
done < <(find plugins \( -path '*/hooks/hooks.json' -o -name '.mcp.json' -o -name '.lsp.json' \) -type f -print0)

# Symlinks must not leave the plugin directory.
while IFS= read -r -d '' link; do
  plugin_dir="$(cut -d/ -f1-2 <<<"$link")"
  target="$(realpath -m "$link")"
  [[ "$target" == "$ROOT/$plugin_dir/"* ]] || fail "$link points outside $plugin_dir"
done < <(find plugins -type l -print0)

# Git LFS files arrive as pointers in a plugin install.
if [[ -f .gitattributes ]] && grep -q 'filter=lfs' .gitattributes; then
  fail ".gitattributes uses Git LFS; plugin installs only get LFS pointer files"
fi

# Shell scripts must be executable and pass shellcheck.
mapfile -d '' scripts < <(find plugins scripts -type f -name '*.sh' -print0)
for script in "${scripts[@]}"; do
  [[ -x "$script" ]] || fail "$script is not executable (chmod +x)"
done
if (( ${#scripts[@]} > 0 )); then
  if command -v shellcheck >/dev/null; then
    shellcheck "${scripts[@]}" || fail "shellcheck reported problems"
  else
    echo "WARN: shellcheck not installed, skipping (CI runs it)" >&2
  fi
fi

# --- Version bump -----------------------------------------------------------------

if [[ -n "${BASE_REF:-}" ]]; then
  base="$(git merge-base "$BASE_REF" HEAD)"
  for name in "${names[@]}"; do
    dir="plugins/$name"
    [[ -n "$(git diff --name-only "$base" -- "$dir"; git ls-files --others --exclude-standard -- "$dir")" ]] || continue

    old_version="$(git show "$base:$dir/.claude-plugin/plugin.json" 2>/dev/null | jq -r '.version // empty' || true)"
    [[ -n "$old_version" ]] || continue  # a new plugin, nothing to compare with

    new_version="$(jq -r '.version // empty' "$dir/.claude-plugin/plugin.json")"
    highest="$(printf '%s\n%s\n' "$old_version" "$new_version" | sort -V | tail -n1)"
    if [[ "$new_version" == "$old_version" || "$highest" != "$new_version" ]]; then
      fail "$name changed but its version was not bumped ($old_version -> $new_version). Users only get updates when the version changes; see docs/RELEASES.md"
    fi
  done
fi

# ---------------------------------------------------------------------------------

if (( errors > 0 )); then
  echo "$errors problem(s) found" >&2
  exit 1
fi
echo "All marketplace policy checks passed"
