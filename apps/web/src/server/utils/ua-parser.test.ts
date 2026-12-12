import { describe, expect, it } from "vitest";

import { formatUserAgent } from "./ua-parser";

const MAC_CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const IPHONE_SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const WINDOWS_EDGE_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0";
const LINUX_HEADLESS_CHROME_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/126.0.0.0 Safari/537.36";

describe("formatUserAgent", () => {
  it("returns a system label for synthetic or null user agents", () => {
    expect(formatUserAgent(null)).toBe("System");
    expect(formatUserAgent("internal")).toBe("System");
  });

  it("renders browser, operating system and device hardware", () => {
    expect(formatUserAgent(MAC_CHROME_UA)).toBe("Chrome 126 on macOS 10.15.7 [Apple Macintosh]");
  });

  it("renders the device vendor and model for a phone", () => {
    expect(formatUserAgent(IPHONE_SAFARI_UA)).toBe("Mobile Safari 17 on iOS 17.5 [Apple iPhone]");
  });

  it("renders only the cpu architecture when the device has no vendor or model", () => {
    expect(formatUserAgent(WINDOWS_EDGE_UA)).toBe("Edge 126 on Windows 10 [amd64]");
  });

  it("omits a missing operating system version", () => {
    expect(formatUserAgent(LINUX_HEADLESS_CHROME_UA)).toBe("Chrome Headless 126 on Linux [amd64]");
  });

  it("omits a missing browser version", () => {
    const ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1";

    expect(formatUserAgent(ua)).toBe("Mobile Safari on iOS 17.5 [Apple iPhone]");
  });

  it("falls back to unknown labels when nothing is detectable", () => {
    expect(formatUserAgent("curl/8.4.0")).toBe("Unknown Browser on Unknown OS");
    expect(formatUserAgent("some-totally-unknown-agent")).toBe("Unknown Browser on Unknown OS");
  });
});
