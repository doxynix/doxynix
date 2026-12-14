export const PROMPT_VARIABLE_TOKEN = /\{\{\s*([a-z][a-zA-Z0-9]*)\s*\}\}/gu;

export function renderPromptTemplate(template: string, variables: Record<string, string>): string {
  return template.replaceAll(PROMPT_VARIABLE_TOKEN, (_match, name: string) => {
    const value = Object.hasOwn(variables, name) ? variables[name] : undefined;

    if (value == null) {
      throw new Error(`Missing prompt variable "${name}"`);
    }

    return value;
  });
}

export function listPromptVariables(template: string): string[] {
  return [...new Set([...template.matchAll(PROMPT_VARIABLE_TOKEN)].map((match) => match[1] ?? ""))];
}
