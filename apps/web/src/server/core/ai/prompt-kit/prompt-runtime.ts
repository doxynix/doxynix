import { renderPromptTemplate } from "./prompt-render";

export type PromptVariables = Record<string, string>;

export type PromptDefinitionInput<TVars extends PromptVariables> = {
  hash: string;
  id: string;
  template: string;
  variables: readonly (keyof TVars & string)[];
  version: string;
};

export type PromptDefinition<TVars extends PromptVariables> = PromptDefinitionInput<TVars> & {
  render: (variables: TVars) => string;
};

export function definePrompt<TVars extends PromptVariables = PromptVariables>(
  input: PromptDefinitionInput<TVars>,
): PromptDefinition<TVars> {
  return {
    ...input,
    render: (variables) => renderPromptTemplate(input.template, variables),
  };
}
