---
name: design-review
description: Review, audit, polish or tighten an existing screen in apps/web while respecting the project design system instead of imposing outside taste. Covers preserve/expand/replace classification, P0-P3 audit findings with an explicit "not assessed", the four drift classes, bounded fix loops, and a visual-evidence receipt. Use when asked to polish, audit, critique or "make it look better", and before claiming any UI change is visually verified. For worst-case data use break-ui; for motion depth use emil-design-eng; for a new brand direction use frontend-design.
---

# Design Review

## Precedence

`docs/DESIGN.md` and the tokens in `apps/web/src/app/globals.css` outrank every aesthetic opinion in
this skill, including your own. A request to redesign the identity is the only reason to question
them, and that needs explicit approval before a line of code.

Gates that decide the outcome, not the vibes: `bun --filter @doxynix/web check:styles`,
`lint:i18n`, `lint:locales`, `steiger ./src`, `bun --filter @doxynix/web arch:check`.

## Classify before touching

- **preserve** — small fix inside the existing system. Default for bug reports and "it looks off".
- **expand** — new surface that must inherit the current language. Read two neighbours first.
- **replace** — a deliberate change of visual direction. Needs the user's approval, in writing.
- **create** — no system exists yet. Not this repo; use `frontend-design`.

When you cannot tell preserve from replace, it is preserve.

## Audit scale

Report findings, not a score:

- **P0** broken behaviour or contradiction with `DESIGN.md`: unreadable contrast, missing state,
  focus lost, overflow at 320px.
- **P1** visible quality: hierarchy, spacing rhythm, alignment, truncation.
- **P2** inconsistency: a component bypassing a token or a shared primitive.
- **P3** polish: one-pixel drift, uneven motion, copy nits.

Anything you did not open gets `not assessed`. Never report a zero for a surface you did not render.

## Drift classes

Every inconsistency is one of four. Fix in this order, because later ones hide behind earlier ones:

1. **Missing token** — the value exists in the scale but nobody used it.
2. **One-off** — a value that exists only here; move it onto the scale or delete it.
3. **Conceptual mismatch** — the component models the wrong thing; fixing styles will not help.
4. **Local defect** — genuine bug in one place; contains it, no refactor.

## Bound the loop

One inspection, one batch of fixes, one confirming pass. Then stop and report what is unresolved.
A second round is allowed only for a regression the first round introduced.

## Evidence

Render the real screen and save captures to `/tmp/opencode/ui-evidence/<date>/<screen>/` together
with `receipt.json`:

```json
{ "sources": [{ "path": "apps/web/src/...", "sha256": "..." }],
  "checks": [{ "id": "states", "state": "pass|fail|not-assessed", "env": "1440x900" }],
  "unresolved": [] }
```

Never commit captures: screenshots in `docs/` or `src/` fail review. Hash the sources you actually
changed so a stale receipt is detectable; regenerate it after the confirming pass.

## Never

`tracking-*`; `active:scale-*`; shadows outside `widgets/landing` and `shared/ui/visuals`; arbitrary
font sizes, radii or palette values; literal copy instead of `messages/*.json` in all 12 locales; a
new shared component used on one surface; rewording `DESIGN.md` to match what you built.

## Handoff

Three lines: what changed, which widths were actually rendered (1440 / 768 / 390), what stayed
`not assessed`. If rendering was unavailable, say so instead of implying a visual pass.
