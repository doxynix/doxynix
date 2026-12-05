export const hasText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

export const isEmpty = (value: unknown): boolean =>
  typeof value !== "string" || value.trim().length === 0;
