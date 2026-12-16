import * as z from "zod";

export const PROMPT_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/u;
export const PROMPT_VERSION_PATTERN = /^\d+\.\d+\.\d+$/u;
export const PROMPT_VARIABLE_PATTERN = /^[a-z][a-zA-Z0-9]*$/u;

export const PromptFrontmatterSchema = z
  .object({
    description: z.string().min(1),
    id: z.string().regex(PROMPT_ID_PATTERN),
    kind: z.enum(["partial", "prompt"]).default("prompt"),
    lastReviewed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    modelsTested: z.array(z.string().min(1)).default([]),
    outputSchema: z.string().min(1).optional(),
    owner: z.string().min(1),
    partials: z.array(z.string().regex(PROMPT_ID_PATTERN)).default([]),
    tags: z.array(z.string().min(1)).default([]),
    variables: z.array(z.string().regex(PROMPT_VARIABLE_PATTERN)).default([]),
    version: z.string().regex(PROMPT_VERSION_PATTERN),
  })
  .strict();

export type PromptFrontmatter = z.infer<typeof PromptFrontmatterSchema>;
