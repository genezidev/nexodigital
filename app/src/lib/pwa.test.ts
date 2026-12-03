import { describe, expect, it } from "vitest";
import { installPlatform } from "./pwa";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1";
const IPHONE_INSTAGRAM = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0.0";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Mobile Safari/537.36";
const ANDROID_WEBVIEW = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0 Mobile Safari/537.36";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0 Safari/537.36";

describe("installPlatform", () => {
  it("iPhone no Safari, em outro navegador e dentro do Instagram", () => {
    expect(installPlatform(IPHONE, 5)).toBe("ios-safari");
    expect(installPlatform(IPHONE_CHROME, 5)).toBe("ios-other");
    expect(installPlatform(IPHONE_INSTAGRAM, 5)).toBe("ios-other");
  });

  it("iPad se apresenta como Mac; Mac sem toque e computador", () => {
    expect(installPlatform(IPAD, 5)).toBe("ios-safari");
    expect(installPlatform(IPAD, 0)).toBe("desktop");
  });

  it("Android, navegador embutido e computador", () => {
    expect(installPlatform(ANDROID, 5)).toBe("android");
    expect(installPlatform(ANDROID_WEBVIEW, 5)).toBe("android-in-app");
    expect(installPlatform(WINDOWS, 0)).toBe("desktop");
  });
});
