// `<|channel>thought` is emitted as one literal token, so the `thought` directly after a control
// token is removed with it.
const MODEL_CONTROL_TOKEN = /<\|(?:call|channel|response|think)(?:\|[a-z]+)?\|?>(?:thought\b)?/giu;

export function stripModelControlTokens(text: string): string {
  return text.replaceAll(MODEL_CONTROL_TOKEN, "");
}

type UiMessageLike = {
  parts?: Array<{ text?: string; type: string }>;
};

export function sanitizeUiMessageTextParts<T extends UiMessageLike>(messages: T[]): T[] {
  return messages.map((message) => {
    if (message.parts == null) {
      return message;
    }

    return {
      ...message,
      parts: message.parts.map((part) =>
        part.type === "text" && part.text != null
          ? { ...part, text: stripModelControlTokens(part.text) }
          : part,
      ),
    };
  });
}
