import { agentGithubSystem, agentSystem, renderAgentTitle } from "./prompts/generated";

export const AGENT_SYSTEM_PROMPT = agentSystem.template;
export const GITHUB_AGENT_SYSTEM_PROMPT = agentGithubSystem.template;
export const GENERATE_CHAT_TITLE_PROMPT = (userPromptText: string) =>
  renderAgentTitle({ userMessage: userPromptText });
