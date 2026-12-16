import { hasText } from "@/server/utils/string-utils";

const SAFETY_MARGIN = 1.15;

function calculateHeuristicTokens(text: string): number {
  const totalChars = text.length;

  const cjkMatch = text.match(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/g);
  const cjkCount = cjkMatch != null ? cjkMatch.length : 0;

  const complexAlphaMatch = text.match(
    /[\p{Script=Arabic}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Hebrew}\p{Script=Thai}]/gu,
  );
  const complexAlphaCount = complexAlphaMatch != null ? complexAlphaMatch.length : 0;

  const standardAsciiCount = totalChars - cjkCount - complexAlphaCount;

  const estimatedCjkTokens = cjkCount / 1.2;
  const estimatedComplexAlphaTokens = complexAlphaCount / 2.0;
  const estimatedAsciiTokens = standardAsciiCount / 3.8;

  return Math.ceil(estimatedCjkTokens + estimatedComplexAlphaTokens + estimatedAsciiTokens);
}

export async function countTokens(text: string): Promise<number> {
  if (!hasText(text)) {
    return 0;
  }

  return Math.ceil(calculateHeuristicTokens(text) * SAFETY_MARGIN);
}
