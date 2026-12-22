#!/usr/bin/env bash
# PreToolUse write guard for the sdd-engineering agents.
#
# Plugin agents cannot declare hooks in their frontmatter, so one plugin-level hook
# runs for every Write/Edit/MultiEdit/NotebookEdit/Bash call and picks the rule set
# from the "agent_type" field of the hook input. Calls from the main session and
# from other agents (no agent_type, or a type not listed below) pass through.
#
#   spec-creator            writes only [<pkg>/]specs/<feature>/spec.md and [<pkg>/]specs/README.md
#   implementation-planner  writes only [<pkg>/]specs/<feature>/plan.md
#   implementer             writes anything in the project except specs, spec indexes,
#                           .env*, lockfiles, .claude/{skills,agents,hooks}, .git
#   plan-verifier           writes only [<pkg>/]specs/<feature>/verification.md;
#                           Bash limited to checks and read-only git
#
# Exit 2 blocks the tool call and shows stderr to the agent.
set -euo pipefail

input=$(cat)

if ! command -v jq >/dev/null 2>&1; then
  # Fail closed only for our own agents; never break unrelated sessions.
  if printf '%s' "$input" | grep -Eq '"agent_type"[[:space:]]*:[[:space:]]*"sdd-engineering:(spec-creator|implementation-planner|implementer|plan-verifier)"'; then
    echo "sdd-engineering: jq is required for the write guard; install jq and retry." >&2
    exit 2
  fi
  exit 0
fi

# Plugin agents arrive namespaced ("sdd-engineering:implementer"). A project's own
# agent with the same bare name is not ours and is not guarded.
agent_type=$(printf '%s' "$input" | jq -r '.agent_type // empty')
case "$agent_type" in
  sdd-engineering:spec-creator|sdd-engineering:implementation-planner|sdd-engineering:implementer|sdd-engineering:plan-verifier) ;;
  *) exit 0 ;;
esac
agent="${agent_type#sdd-engineering:}"
tool=$(printf '%s' "$input" | jq -r '.tool_name // empty')

deny() {
  echo "$agent: $1 Report the needed change to the user instead of looking for another way." >&2
  exit 2
}

# --- Bash ---------------------------------------------------------------------

if [[ "$tool" == "Bash" ]]; then
  [[ "$agent" == "plan-verifier" ]] || exit 0
  cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty')
  [[ -n "$cmd" ]] || deny "bash refused, no command in the tool call."
  refuse() { deny "bash refused ($1). This agent only runs checks and reads state."; }

  # Output redirection to a file. Allowed: 2>&1, >&2, >/dev/null, 2>/dev/null.
  stripped=$(printf '%s' "$cmd" | sed -E 's/[0-9]*>&[0-9]+//g; s#[0-9]*>>?[[:space:]]*/dev/null##g')
  [[ "$stripped" == *">"* ]] && refuse "output redirection to a file"

  if printf '%s' "$cmd" | grep -Eq '(^|[;&|(`[:space:]])(rm|rmdir|mv|cp|touch|mkdir|chmod|chown|ln|truncate|dd|tee|install|patch|unlink)([[:space:]]|$)'; then
    refuse "file-changing command"
  fi
  printf '%s' "$cmd" | grep -Eq '(sed|perl|ruby)[[:space:]]+(-[a-zA-Z]*[[:space:]]+)*-[a-zA-Z]*i' && refuse "in-place edit"
  printf '%s' "$cmd" | grep -Eq '(python3?|node|ruby|perl)[[:space:]]+-(c|e)[[:space:]]' && refuse "inline interpreter script"

  if printf '%s' "$cmd" | grep -Eq '(^|[;&|(`[:space:]])git[[:space:]]+(-C[[:space:]]+[^[:space:]]+[[:space:]]+)?(add|commit|checkout|switch|restore|reset|rebase|merge|cherry-pick|revert|stash|push|pull|fetch|clean|rm|mv|apply|am|tag|branch[[:space:]]+-[dDmM]|worktree|config|update-ref|gc)([[:space:]]|$)'; then
    refuse "git command that changes state"
  fi
  if printf '%s' "$cmd" | grep -Eq '(pnpm|npm|yarn|npx|bun)[[:space:]]+(install|i|add|remove|rm|uninstall|update|up|link|ci|dedupe|prune|publish)([[:space:]]|$)'; then
    refuse "dependency change"
  fi
  printf '%s' "$cmd" | grep -Eq '(bundle|pip|gem|cargo|go)[[:space:]]+(install|add|update|get)([[:space:]]|$)' && refuse "dependency change"
  printf '%s' "$cmd" | grep -Eq 'db:(migrate|generate|push|seed|reset)|drizzle-kit[[:space:]]+(generate|migrate|push|drop)|prisma[[:space:]]+(migrate|db)' && refuse "schema or database change"
  printf '%s' "$cmd" | grep -Eq '(--write|--fix)([[:space:]=]|$)|vitest[^;&|]*[[:space:]]-u([[:space:]]|$)|--update(Snapshot)?([[:space:]]|$)' && refuse "auto-fix or snapshot update"
  printf '%s' "$cmd" | grep -Eq '(^|[;&|(`[:space:]])(docker|podman)([[:space:]]|$)' && refuse "container change"
  exit 0
fi

# --- File writes ------------------------------------------------------------------

file=$(printf '%s' "$input" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')
[[ -n "$file" ]] || deny "write refused, no file path in the tool call."

root="${CLAUDE_PROJECT_DIR:-$(printf '%s' "$input" | jq -r '.cwd // empty')}"
root="${root:-$(pwd)}"
root="$(realpath -m -- "$root")"
abs=$(realpath -m -- "$file")
rel="${abs#"$root"/}"
[[ "$rel" != "$abs" ]] || deny "write refused, $file is outside the project."

# Optional package prefix: one or more path segments that are not "specs" itself.
pkg='([A-Za-z0-9._-]+/)*'
feature='[a-z0-9][a-z0-9-]*'

case "$agent" in
  spec-creator)
    if [[ "$rel" =~ ^${pkg}specs/${feature}/spec\.md$ ]] || [[ "$rel" =~ ^${pkg}specs/README\.md$ ]]; then
      exit 0
    fi
    deny "write refused for $rel. This agent writes only [<package>/]specs/<feature>/spec.md and [<package>/]specs/README.md."
    ;;
  implementation-planner)
    [[ "$rel" =~ ^${pkg}specs/${feature}/plan\.md$ ]] && exit 0
    deny "write refused for $rel. This agent writes only [<package>/]specs/<feature>/plan.md; it never edits specs, indexes or code."
    ;;
  plan-verifier)
    [[ "$rel" =~ ^${pkg}specs/${feature}/verification\.md$ ]] && exit 0
    deny "write refused for $rel. This agent writes only [<package>/]specs/<feature>/verification.md."
    ;;
  implementer)
    [[ "$rel" =~ (^|/)specs/([^/]+/)?spec\.md$ ]] && deny "write refused for $rel (specs are owned by spec-creator)."
    [[ "$rel" =~ (^|/)specs/README\.md$ ]] && deny "write refused for $rel (spec indexes are owned by spec-creator)."
    [[ "$rel" =~ (^|/)\.env ]] && deny "write refused for $rel (env files)."
    [[ "$rel" =~ (^|/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Gemfile\.lock|poetry\.lock|Cargo\.lock|go\.sum)$ ]] && deny "write refused for $rel (lockfiles change only via the package manager)."
    [[ "$rel" =~ ^\.claude/(skills|agents|hooks)/ ]] && deny "write refused for $rel (agent tooling)."
    [[ "$rel" =~ ^\.git/ ]] && deny "write refused for $rel (git internals)."
    exit 0
    ;;
esac
