import { describe, expect, it } from "vitest";
import { isAllowedPushEndpoint } from "./push-endpoint";

describe("isAllowedPushEndpoint", () => {
  it("aceita os servicos de push dos navegadores", () => {
    for (const url of [
      "https://fcm.googleapis.com/fcm/send/abc123",
      "https://updates.push.services.mozilla.com/wpush/v2/abc123",
      "https://web.push.apple.com/QWERTYabc123",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isAllowedPushEndpoint(url), url).toBe(true);
    }
  });

  it("recusa qualquer outro destino", () => {
    for (const url of [
      "http://fcm.googleapis.com/fcm/send/abc123",
      "https://127.0.0.1/fcm/send/abc123",
      "https://localhost/fcm/send/abc123",
      "https://fcm.googleapis.com.exemplo.test/fcm/send/abc",
      "https://exemplo.test/https://fcm.googleapis.com/",
      "https://fcm.googleapis.com:8443/fcm/send/abc123",
      "https://usuario@fcm.googleapis.com/fcm/send/abc123",
      "https://fcm.googleapis.com@exemplo.test/fcm/send/abc",
      "https://evilpush.apple.com.br/QWERTYabc123",
      "https://notify.windows.com/w/?token=abc",
      "https://fcm.googleapis.com\\@exemplo.test/abcdefg",
      "https://fcm.googleapis.com/fcm/send/abc 123",
    ]) {
      expect(isAllowedPushEndpoint(url), url).toBe(false);
    }
  });
});
