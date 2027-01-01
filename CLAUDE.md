@AGENTS.md

# shelf: Claude Code operating rules

> [AGENTS.md](AGENTS.md), imported above, is the one source for every coding agent: what shelf is, its CLI and
> MCP tools, its boundaries and its hard refusals. This file keeps only what is specific to Claude Code. The full
> persona is in `identity/SOUL.md`, the expertise in `brain/`, the bootstrap memory in `memory/MEMORY.md`.

## MCP servers

- **`.mcp.json`** (the root file, which a stranger and the Claude Code plugin load) holds only servers that need no
  secret and no relative path: shelf's own server, run straight from GitHub
  (`npx -y -p github:naman10parikh/shelf shelf-mcp`), and context7.
- **`.mcp.dev.json`** holds the maintainer's set: `shelf-local` (the built `dist/`, so run `pnpm build` first), the
  consumed Cloudflare R2 lens (needs `CLOUDFLARE_API_TOKEN`), `github` (needs `GITHUB_PERSONAL_ACCESS_TOKEN`),
  context7 and `obsidian` (a relative path into this repository). Load them with
  `claude --mcp-config .mcp.dev.json`; add `--strict-mcp-config` to load only that set. shelf's server reads
  `S3_*`, `R2_*` and `AWS_*` from the environment it inherits; most tools need none of them.

## Hooks

`.claude/settings.json` wires `hooks/block-storage-footguns.js` on `PreToolUse` (`Write|Edit|Bash`), and
`hooks/hooks.json` wires the same script for the plugin. It blocks the four storage footguns shelf preaches
against: a public object ACL (`P-13`), a user filename in an object key (`P-12`), `new Map()` as upload state (`P-40`) and
a presigned PUT used as a size bound (`P-01`). It exits 2 with a deny reason, logs each block to
`.claude/hook-block.log`, and ignores an object ACL quoted in Markdown inline code. The other
three patterns do not skip inline code, so a document that quotes their full code shape is blocked too: describe
the footgun in words instead.

`.claude/settings.json` also wires two general guards from `.claude/hooks/`: `block-dangerous-commands.cjs` (`Bash`)
and `protect-secrets.cjs` (`Read|Edit|Write|Bash|Grep|NotebookEdit`). `pnpm test` skips their tests, and CI runs them: after a
change there, run `node --test .claude/hooks/guards.test.mjs`.

## Sub-agents

Two read-only personas in `.claude/agents/`, both shelf's own: `upload-security-auditor` (the write and read
surface of an upload path) and `storage-cost-auditor` (egress, orphaned multiparts, the R2 versus S3 flip). Each
reports per finding with its `brain/` citation. The other two in that folder, `security-reviewer` and
`performance-analyzer`, are general, read-only and shared by the fleet.

## Operating model

Read the brain first, by search: before you answer a storage question, run `node dist/index.js brain "<topic>"`
(after `pnpm build`), then `node dist/index.js explain <id>` for the section it names. Do not load all six files. Cite the S-/P-/O- node.
Before you call a change done, run `pnpm build`, `pnpm test` and `pnpm eval`, then run the command you changed
with `node dist/index.js`.
To ship, push to `main`: `.mcp.json` and the npx commands install from GitHub with no pinned version, so a push
reaches users. Then wait for the CI and acceptance runs to end green, and run the changed command once through
`npx -y -p github:naman10parikh/shelf shelf`. Work at max effort and never downshift the model.

