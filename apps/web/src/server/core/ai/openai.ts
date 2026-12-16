import { createOpenAI } from "@ai-sdk/openai";

import { GROQ_API_KEY } from "@/shared/config/env.server";

export const groq = createOpenAI({
  apiKey: GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1",
});
