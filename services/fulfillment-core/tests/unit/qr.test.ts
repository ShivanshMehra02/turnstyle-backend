// Pure unit test for the QR signer. No DB. Verifies the signed JWT
// roundtrips and that tampering invalidates the signature.

import { signTicketQr, verifyTicketQr } from "../../src/grpc/qr";

describe("ticket QR signer", () => {
  const claims = {
    ticket_id: "t-1",
    event_id: "e-1",
    scan_code: "secret-code",
  };

  test("roundtrips a signed token", () => {
    const tok = signTicketQr(claims);
    expect(tok.split(".").length).toBe(3);
    expect(verifyTicketQr(tok)).toEqual(claims);
  });

  test("rejects a tampered payload", () => {
    const tok = signTicketQr(claims);
    const [h, , s] = tok.split(".");
    const tampered = `${h}.${Buffer.from('{"ticket_id":"hijacked","event_id":"e-1","scan_code":"secret-code"}').toString("base64url")}.${s}`;
    expect(verifyTicketQr(tampered)).toBeNull();
  });

  test("rejects a tampered signature", () => {
    const tok = signTicketQr(claims) + "x";
    expect(verifyTicketQr(tok)).toBeNull();
  });

  test("rejects garbage", () => {
    expect(verifyTicketQr("not-a-jwt")).toBeNull();
  });
});
