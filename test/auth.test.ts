import { describe, expect, it, vi } from "vitest";
import { signWrite } from "../src/auth.js";

const rfcSecret = Buffer.from("12345678901234567890", "ascii");
const rfcSecretBase32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("signWrite", () => {
  // Table 2 in RFC 4226 Appendix D gives the truncated SHA-1 values. Use the last nine digits of each value.
  it.each([
    [0, "284755224"],
    [29_999, "284755224"],
    [30_000, "094287082"],
    [59_999, "094287082"],
    [60_000, "137359152"],
  ] as const)("The token has the correct nine digits at Unix time %i ms.", (unixTimeMs, auth) => {
    expect(signWrite(rfcSecretBase32, 634_929_122, unixTimeMs)).toEqual({ time: "634929122", auth });
  });

  it("The token uses the host clock. The time field contains the device time.", () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(30_000);
    try {
      expect(signWrite(rfcSecret, 0)).toEqual({ time: "0", auth: "094287082" });
      expect(signWrite(rfcSecret, 634_929_122)).toEqual({ time: "634929122", auth: "094287082" });
    } finally {
      clock.mockRestore();
    }
  });

  // These examples from RFC 4648 section 10 include each possible length of the last group of Base32 symbols.
  it.each([
    ["f", "MY======"],
    ["fo", "MZXQ===="],
    ["foo", "MZXW6==="],
    ["foob", "MZXW6YQ="],
    ["fooba", "MZXW6YTB"],
    ["foobar", "MZXW6YTBOI======"],
  ])("Each Base32 form for %s gives the same token as the key bytes.", (plain, padded) => {
    const expected = signWrite(Buffer.from(plain), 123, 456);
    expect(signWrite(padded, 123, 456)).toEqual(expected);
    expect(signWrite(padded.replace(/=+$/, "").toLowerCase(), 123, 456)).toEqual(expected);
  });

  it.each(["", "A", "AAA", "AAAAAA", "MZ", "MY=", "MY=======", "MY=AAA", "M8", "M Y", "ßA"])(
    "The error for an incorrect Base32 key contains no key data.",
    (key) => {
      expect(() => signWrite(key, 0, 0)).toThrow(/^The Base32 key has an incorrect format\.$/);
    },
  );

  it("The function rejects an empty key.", () => {
    expect(() => signWrite(new Uint8Array(), 0, 0)).toThrow(TypeError);
  });

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("The function rejects the incorrect time value %s.", (time) => {
    expect(() => signWrite(rfcSecret, time, 0)).toThrow(RangeError);
    expect(() => signWrite(rfcSecret, 0, time)).toThrow(RangeError);
  });
});
