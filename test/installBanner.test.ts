import { describe, expect, it } from "vitest";
import { detectPhone, installSteps, PHONE_MAX_WIDTH, showInstallBanner } from "../src/ui/installBanner.js";

const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0 Mobile/15E148 Safari/604.1";
const IPHONE_FIREFOX = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/124.0 Mobile/15E148 Safari/605.1.15";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

describe("which phone this is", () => {
  it("knows iPhone Safari", () => expect(detectPhone(IPHONE_SAFARI)).toBe("ios-safari"));
  it("knows other iPhone browsers", () => {
    expect(detectPhone(IPHONE_CHROME)).toBe("ios-other");
    expect(detectPhone(IPHONE_FIREFOX)).toBe("ios-other");
    expect(detectPhone(IPHONE_SAFARI.replace("Safari/604.1", "EdgiOS/123 Safari/604.1"))).toBe("ios-other");
  });
  it("knows Android Chrome", () => expect(detectPhone(ANDROID_CHROME)).toBe("android"));
  it("calls Android Firefox and others other", () => {
    expect(detectPhone("Mozilla/5.0 (Android 14; Mobile; rv:124.0) Gecko/124.0 Firefox/124.0")).toBe("other");
    expect(detectPhone("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/123 Mobile Safari/537.36 SamsungBrowser/24.0")).toBe("other");
    expect(detectPhone("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/123.0 Safari/537.36")).toBe("other");
  });
  it("treats a Mac UA with touch as iPad Safari", () => {
    expect(detectPhone(MAC_SAFARI, 5)).toBe("ios-safari");
    expect(detectPhone(MAC_SAFARI, 0)).toBe("other");
  });
});

describe("whether to show the banner", () => {
  const base = { width: 390, standalone: false, dismissed: false };
  it("shows on a phone-size screen in a browser tab", () => expect(showInstallBanner(base)).toBe(true));
  it("shows right at the phone width", () => expect(showInstallBanner({ ...base, width: PHONE_MAX_WIDTH })).toBe(true));
  it("hides on a wide screen", () => expect(showInstallBanner({ ...base, width: PHONE_MAX_WIDTH + 1 })).toBe(false));
  it("hides in the installed app", () => expect(showInstallBanner({ ...base, standalone: true })).toBe(false));
  it("hides once dismissed", () => expect(showInstallBanner({ ...base, dismissed: true })).toBe(false));
});

describe("the steps for each phone", () => {
  it("iPhone Safari: Share, Add to Home Screen, Add", () => {
    const s = installSteps("ios-safari");
    expect(s.note).toBeUndefined();
    expect(s.steps.join(" ")).toMatch(/Share.*Add to Home Screen.*Add/);
  });
  it("other iPhone browsers: open in Safari first", () => {
    expect(installSteps("ios-other").steps[0]).toMatch(/Safari/);
  });
  it("Android: menu, Install app, and a note about http", () => {
    const s = installSteps("android");
    expect(s.steps.join(" ")).toMatch(/Install app/);
    expect(s.note).toMatch(/http:\/\//);
    expect(s.note).toMatch(/Settings › Connections/);
  });
  it("other: generic Add to Home screen", () => {
    expect(installSteps("other").steps.join(" ")).toMatch(/Add to Home screen/);
  });
});
