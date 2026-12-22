# sdd-engineering

Spec-driven development (SDD) in Claude Code: a pipeline of agents that takes a
feature from "what exactly do we build" to a verified implementation, with the
user deciding between every step.

- `spec-creator` writes **what** and **why**: `spec.md` with EARS acceptance criteria.
- `implementation-planner` writes **how**: `plan.md` with phases or work streams,
  checkpoints and a requirement-coverage table.
- `implementer` **builds** it, phase by phase, keeping every checkpoint green.
- `plan-verifier` **audits** the result against every item of the spec and the plan
  and writes `verification.md`.
- `/sdd-engineering:run-plan` drives the build and verification stage.
- `/sdd-engineering:workflow-retro` looks back at a finished run: cost, timeline,
  friction, and proposed changes to the agents.

## Install

```text
/plugin install sdd-engineering@devdigest-ai
```

Claude Code installs the dependencies automatically:

| Plugin | Version range | What sdd-engineering uses from it |
|---|---|---|
| `engineering-paved-path` | `^1.0.0` | Stack skills the planner and implementer load (`engineering-paved-path:react-best-practices`, `:onion-architecture`, …) |
| `architecture-review` | `^1.0.0` | `architecture-review:architecture-reviewer`, run by `run-plan` in parallel with the verifier |
| `research-tools` | `^1.0.0` | `research-tools:researcher`, for factual questions at any step |

Machine requirements: `jq` (the write guard), `git`, Node.js 22+ (for
`workflow-retro`).

## How the pieces work together

```mermaid
flowchart LR
  U1{{user: Status approved}}
  U2{{user: Status approved}}
  S[spec-creator] -- spec.md --> U1 --> P[implementation-planner]
  P -- plan.md --> U2 --> RP[/run-plan/]
  RP --> I[implementer]
  I -- code + tests --> RP
  RP --> A[architecture-reviewer]
  RP --> V[plan-verifier]
  A -- findings --> V
  V -- verification.md --> R[/workflow-retro/]
  X[researcher] -. read only, when needed .-> S & P & I & V
```

1. **Spec.** Ask for a spec and pass the designs:
   `Use the spec-creator agent to spec "CSV export of reports", designs: docs/designs/export.png`.
   The agent analyses the designs for missing states and edge cases, asks you one
   round of numbered questions with recommended answers, then writes
   `specs/<feature>/spec.md` with `Status: draft`.
2. **Approve the spec.** Read it and change `Status: draft` to `Status: approved`
   yourself. No agent sets `approved`.
3. **Plan.** `Use the implementation-planner agent for specs/csv-export/spec.md`.
   It reviews the requirements, recommends improvements, always asks whether to run
   single-agent or multi-agent, and writes `plan.md` next to the spec.
4. **Approve the plan.** Set `Status: approved` in `plan.md`.
5. **Build and verify.** `/sdd-engineering:run-plan csv-export`. The skill runs
   `implementer` (one per work stream in multi-agent mode), then
   `architecture-reviewer` and `plan-verifier` in parallel, and reports the verdict
   (PASS, PASS WITH GAPS or FAIL) with open items.
6. **Look back** (optional): `/sdd-engineering:workflow-retro`.

When an agent runs as a subagent and cannot ask you directly, it returns a
`## Questions for the user` section and stops; the main session asks you and
resumes it with your answers.

## Files and layout

```text
specs/
  README.md                 index of specs (spec-creator adds rows)
  <feature>/
    spec.md                 spec-creator
    plan.md                 implementation-planner (implementer updates Status/Progress)
    verification.md         plan-verifier
<package>/specs/<feature>/…  the same, for a feature inside one package of a monorepo
docs/workflow-retros/       workflow-retro reports and runs.jsonl
```

`<feature>` is a slug `a-z0-9-`. Specs get sequential IDs `SPEC-01`, `SPEC-02`, …

Status lifecycle: spec `draft → approved → implemented` (or `superseded`); plan
`draft → approved → in progress → implemented (pending verification)`.

## Agents

| Agent | Model | Tools | May write |
|---|---|---|---|
| `sdd-engineering:spec-creator` | opus | Read, Grep, Glob, Write, Edit, AskUserQuestion | `[<pkg>/]specs/<feature>/spec.md`, `[<pkg>/]specs/README.md` |
| `sdd-engineering:implementation-planner` | opus | Read, Grep, Glob, Write, Edit, AskUserQuestion, Skill | `[<pkg>/]specs/<feature>/plan.md` |
| `sdd-engineering:implementer` | opus | Read, Grep, Glob, Write, Edit, Bash, AskUserQuestion, Skill | the project, except specs, spec indexes, `.env*`, lockfiles, `.claude/{skills,agents,hooks}`, `.git` |
| `sdd-engineering:plan-verifier` | opus | Read, Grep, Glob, Write, Bash | `[<pkg>/]specs/<feature>/verification.md`; Bash only for checks and read-only git |

**spec-creator.** Input: feature description and designs (images, HTML, markdown).
Output: `spec.md` (Problem and user, Goals / Non-goals, User stories, Acceptance
criteria (EARS), Edge cases, Non-functional requirements, Module interaction, Inputs
and provenance, Untrusted inputs, Open questions) and an index row. Writes in the
language you agree on; section headings stay in English.

**implementation-planner.** Input: an approved `spec.md`. Output: `plan.md`
(Decisions, Not in this plan, Phases or Work streams with Checkpoints, Requirement
coverage, Risks, Finish). Stops if there is no approved spec. Never edits the spec.

**implementer.** Input: an approved `plan.md`. Runs a baseline check, then each
phase with its checkpoint; never weakens a test to get green; stops on a blocker
with the smallest proposed fix. Does not commit unless asked.

**plan-verifier.** Input: `spec.md`, `plan.md`, the diff against the base branch.
Output: `verification.md` with a verdict, a coverage line and one row per spec and
plan item, each with `path:line` evidence in code and in a test assertion. Never
fixes code and never gives general advice instead of a verdict.

## Skills

| Skill | What it does |
|---|---|
| `/sdd-engineering:run-plan [plan.md or slug] [--base <branch>]` | Finds an approved plan, runs `implementer` (single agent, or one per work stream), then `architecture-reviewer` and `plan-verifier` in parallel; relays agent questions to you; reports the verdict and open items. Never commits. |
| `/sdd-engineering:workflow-retro [session-id]` | Retrospective of a finished multi-agent session. A Node script reads the session transcripts and computes the numbers (tokens, USD cost, cache share, timeline, critical path, user-wait time, tool errors and denials, duplicate reads, bounces, rework); the model writes the qualitative part per agent and proposes diffs to agent definitions. Writes `docs/workflow-retros/<date>-<slug>.md` and one line in `runs.jsonl`. Applies a diff only after you approve it by number. |

## Hooks: the write guard

Plugin agents cannot carry hooks in their frontmatter, so the plugin ships one
`PreToolUse` hook (`hooks/hooks.json` → `scripts/sdd-guard.sh`) on
`Write|Edit|MultiEdit|NotebookEdit|Bash`. It reads `agent_type` from the hook input
and applies the write boundary of the table above to the four agents only. Calls
from your main session and from any other agent pass through untouched. A refused
call exits with code 2, and the agent sees why.

The guard cannot know your project's own "do not touch" paths (generated
migrations, vendored code). The agents read those from your `CLAUDE.md` and follow
them.

## Project conventions the agents pick up

The agents read, when present: root and package `CLAUDE.md` (rules, commands,
off-limits paths), `LEARNINGS.md`, code maps in `docs/`, existing specs and plans
(for house style). The better these describe your check commands and invariants,
the better the plans and verification.

## Evals

`evals/` holds behaviour cases for the guard rails (no spec → no plan, no plan → no
code, spec-creator asks before writing, and so on). Run them with:

```bash
claude plugin eval plugins/sdd-engineering
```

## Data and privacy

- `workflow-retro` reads session transcripts under `~/.claude/projects/` (read only),
  redacts secret-shaped strings, never includes output of calls that touched `.env`
  or secret files, and caps excerpts at 200 characters. It makes no network calls;
  prices come from the `pricing.json` shipped with the skill.
- No agent commits, pushes or opens a PR unless you ask.

## Versions and compatibility

See [CHANGELOG.md](CHANGELOG.md). The plugin follows SemVer: renaming an agent or a
skill, changing the spec/plan file layout or tightening the write guard is a major
change. Dependencies are declared as `^1.0.0` ranges and resolved from the
marketplace tags `<plugin>--v<version>`; a major release of a dependency needs a
new `sdd-engineering` release that widens the range.

## Origin

The pipeline was first built inside one product repository and generalized for any
project: product paths, package names and product rules were replaced by explicit
inputs and by the rules each project writes in its own `CLAUDE.md`.
