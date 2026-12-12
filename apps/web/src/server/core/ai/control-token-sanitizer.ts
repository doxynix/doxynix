// `<|channel>thought` is emitted as one literal token, so the `thought` directly after a control
// token is removed with it.
const MODEL_CONTROL_TOKEN = /<\|(?:call|channel|response|think)(?:\|[a-z]+)?\|?>(?:thought\b)?/giu;

// Removing one token can splice a new one together (`<<|think|>|think|>`), so repeat a bounded
// number of passes until the text stops changing.
const MAX_STRIP_PASSES = 5;
// Client parts are nested JSON; bound the walk so a hostile payload cannot recursion-bomb the route.
const MAX_SANITIZE_DEPTH = 4;

export function stripModelControlTokens(text: string): string {
  let current = text;

  for (let pass = 0; pass < MAX_STRIP_PASSES; pass++) {
    const next = current.replaceAll(MODEL_CONTROL_TOKEN, "");

    if (next === current) {
      return current;
    }

    current = next;
  }

  return current;
}

type UiMessageLike = {
  parts?: unknown;
};

function sanitizeValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") {
    return stripModelControlTokens(value);
  }

  if (depth >= MAX_SANITIZE_DEPTH || value == null || typeof value !== "object") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeValue(entry, depth + 1));
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  if (prototype !== Object.prototype && prototype !== null) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, sanitizeValue(entry, depth + 1)]),
  );
}

export function sanitizeUiMessageTextParts<T extends UiMessageLike>(messages: T[]): T[] {
  return messages.map((message) => {
    if (!Array.isArray(message.parts)) {
      return message;
    }

    const parts: unknown[] = message.parts;

    return {
      ...message,
      parts: parts.map((part) => sanitizeValue(part, 0)),
    };
  });
}
