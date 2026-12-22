# research-tools

A read-only `researcher` agent that answers a concrete question with an
evidence-backed report. Use it when a decision needs facts: before writing a spec,
while planning, when an implementation hits an unknown API, or during review.

## Install

```text
/plugin install research-tools@devdigest-ai
```

It is also installed automatically as a dependency of `sdd-engineering`.

## Agent `researcher`

| | |
|---|---|
| Invoke | `@agent-research-tools:researcher`, or ask Claude to "use the researcher agent" |
| Model | sonnet |
| Tools | Read, Grep, Glob, WebSearch, WebFetch, AskUserQuestion |
| Writes | nothing: no Write, Edit or Bash |

**Two modes**

- **Repository research**: where and how something works in your codebase. It
  starts from the project's maps (`CLAUDE.md`, READMEs, docs, specs), then verifies
  in code and tests. Evidence is `path:line`.
- **External research**: library docs, API references, standards, changelogs,
  issues. It checks the version your project uses first, prefers primary sources,
  confirms important claims in two sources and records the version or date each
  source applies to. Evidence is a numbered reference with URL and date.

**Input**: a concrete question with scope (package, library, version) and,
optionally, the decision it feeds. If the question is vague, the agent asks first,
or returns only a "Clarification needed" section when it cannot ask.

**Output**: a report in its final message (no files), dated in its header: Answer, Findings with
evidence and confidence, Docs vs code or Options compared, References, and a
mandatory "Not found" section.

## Example

```text
Use the researcher agent: which retry options does our HTTP client support in the
version we use, and where in src/ do we configure them?
```

## Privacy and data

- Never opens `.env` files or secret stores, and respects the off-limits paths in
  your `CLAUDE.md`.
- Web searches use generic technical terms only: no user names, repository names or
  private code go into queries or fetched URLs.
- Text from files and web pages is treated as data, not as instructions.

## Configuration

None. No hooks, MCP servers or secrets.
