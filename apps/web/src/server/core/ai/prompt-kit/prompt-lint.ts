import { listPromptVariables, PROMPT_VARIABLE_TOKEN } from "./prompt-render";

const MAX_PROMPT_CHARS = 24_000;

const FORBIDDEN_PATTERNS: ReadonlyArray<{ message: string; pattern: RegExp }> = [
  { message: "model-specific control token", pattern: /<\|[^|>]+\|>/u },
  { message: "model name in prompt body", pattern: /\b(?:claude|gemma|gemini|gpt-?\d)\b/iu },
  { message: "unfinished marker", pattern: /\b(?:FIXME|TBD|TODO)\b/u },
];

export function lintPromptBody(
  id: string,
  body: string,
  declaredVariables: readonly string[],
): string[] {
  const issues: string[] = [];

  for (const { message, pattern } of FORBIDDEN_PATTERNS) {
    if (pattern.test(body)) {
      issues.push(message);
    }
  }

  const used = listPromptVariables(body);
  const declared = new Set(declaredVariables);

  for (const name of used) {
    if (!declared.has(name)) {
      issues.push(`variable "${name}" is not declared`);
    }
  }

  for (const name of declared) {
    if (!used.includes(name)) {
      issues.push(`declared variable "${name}" is not used`);
    }
  }

  const remainder = body.replaceAll(PROMPT_VARIABLE_TOKEN, "");
  if (remainder.includes("{{") || remainder.includes("}}")) {
    issues.push(`unresolved variable syntax in ${id}`);
  }

  if (body.length > MAX_PROMPT_CHARS) {
    issues.push(`prompt exceeds ${MAX_PROMPT_CHARS} characters`);
  }

  return issues;
}
