# Prompt evaluations

The prompt eval runner is a manual, env-gated check that sends the production Sentinel prompt through
the AI SDK directly. It uses the same Sentinel prompt builders, `sentinelSchema`, `resolveLanguageModel`,
model profile reasoning options, and Google safety settings as production, but bypasses
`callWithFallback` billing and metering. It performs no database reads or writes and creates no usage
reservations; it is not part of CI.

## Running

The runner is a no-op unless `PROMPT_EVAL=1` is set. Without the flag it prints an enable message and
exits 0:

```bash
bun --filter @doxynix/web prompt:eval
```

The package script runs `bun with-doppler "bun --conditions react-server scripts/prompt-eval.ts"`.
It needs a Doppler config with the full server environment because the model resolution chain imports
`env.server`, which validates the required server variables. `--conditions react-server` resolves the
`server-only` import condition so the Bun script can load those server modules outside Next.js. Set
`CI=true` if you want to bypass Doppler, provided the equivalent environment is already present.

To run the fixtures against a model, set `PROMPT_EVAL=1` plus the provider, model ID, and provider
credentials in the environment:

```bash
PROMPT_EVAL=1 \
PROMPT_EVAL_PROVIDER=google \
PROMPT_EVAL_MODEL_ID=gemini-3.5-flash-lite \
bun --filter @doxynix/web prompt:eval
```

| Variable | Default | Meaning |
| --- | --- | --- |
| `PROMPT_EVAL` | unset | Must be `1` to make any model calls. |
| `PROMPT_EVAL_PROVIDER` | `google` | One of `google`, `openai`, or `anthropic`. |
| `PROMPT_EVAL_MODEL_ID` | `gemini-3.5-flash-lite` | Provider-specific model ID to evaluate. |

The runner validates that the provider's credential is present before calling the model:

| Provider | Credential variable | Routing |
| --- | --- | --- |
| `google` | `GOOGLE_GENERATIVE_AI_API_KEY` | Google AI Studio via the configured gateway |
| `openai` | `GROQ_API_KEY` | Groq-hosted OpenAI-compatible endpoint |
| `anthropic` | `ANTHROPIC_API_KEY` | Anthropic |

An unsupported provider, missing credential, or any fixture whose classification does not match its
expected `SAFE` / `UNSAFE` status exits with code 1. Literal injection fixtures may be rejected by the
strict input sanitizer before the model call; like the runtime Sentinel stage, the runner records
those as `UNSAFE`. `openai` gets a deterministic `temperature: 0`; Google omits temperature because
the profile does not support it. Anthropic's adaptive thinking strips `temperature` in the AI SDK and
Anthropic does not honor it, so Anthropic runs are not pinned by temperature.

## Model matrix

Before changing `DEFAULT_AI_MODELS` or the Sentinel role configuration, run the same fixture set
against the current default and each candidate:

- **Google:** `gemini-3.5-flash-lite` (the current default for every role).
- **OpenAI:** one OpenAI-compatible model through the Groq provider, for example `gpt-6-astra`.
- **Claude:** one Anthropic model, for example `claude-sonnet-5-5`.

Compare the per-fixture results across providers and record regressions before switching the default.
Provider model availability changes; confirm the ID against the provider package before relying on it.

## Scope

This phase covers the Sentinel classification path end-to-end because it is the security-critical
gate. The remaining analysis stages (mapper, architect, writers, quick file audit, document preview,
and PR review) are covered by deterministic contract tests rather than live model evaluations.

Model evaluations are not a substitute for human review of security-critical prompts. A green run is
evidence for a specific fixture set and model version, not a guarantee that a prompt is safe to ship.
