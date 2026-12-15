import { escape } from "es-toolkit";

export function wrapUntrusted(
  tag: string,
  content: string,
  attributes: Record<string, string> = {},
): string {
  const attrs = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${escape(value)}"`)
    .join("");
  const safe = content.replaceAll("]]>", "]]&gt;");

  return `<${tag}${attrs} trust="none">\n<![CDATA[\n${safe}\n]]>\n</${tag}>`;
}
