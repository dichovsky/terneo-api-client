import { createHmac } from "node:crypto";

const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32(key: string): Uint8Array {
  const symbols = key.replace(/=+$/, "");
  const padding = key.length - symbols.length;
  const expectedPadding = (8 - symbols.length % 8) % 8;
  if (!/^[A-Za-z2-7]+$/.test(symbols) || (padding !== 0 && padding !== expectedPadding)) {
    throw new TypeError("The Base32 key has an incorrect format.");
  }

  const bytes = new Uint8Array(Math.floor(symbols.length * 5 / 8));
  let buffer = 0;
  let bits = 0;
  let offset = 0;
  for (const symbol of symbols.toUpperCase()) {
    buffer = (buffer << 5) | base32Alphabet.indexOf(symbol);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[offset++] = buffer >>> bits;
      buffer &= (1 << bits) - 1;
    }
  }
  // The padding bits in the last Base32 symbol must be zero.
  if (bits >= 5 || buffer !== 0) throw new TypeError("The Base32 key has an incorrect format.");
  return bytes;
}

/** Command 3 gives the device time. The TOTP counter uses Unix time in milliseconds. */
export function signWrite(
  key: string | Uint8Array,
  deviceTimeSeconds: number,
  unixTimeMs = Date.now(),
): { time: string; auth: string } {
  if (!Number.isSafeInteger(deviceTimeSeconds) || deviceTimeSeconds < 0) {
    throw new RangeError("The device time must be an integer of zero or more seconds.");
  }
  if (!Number.isSafeInteger(unixTimeMs) || unixTimeMs < 0) {
    throw new RangeError("Unix time must be an integer of zero or more milliseconds.");
  }
  const secret = typeof key === "string" ? decodeBase32(key) : key;
  if (!(secret instanceof Uint8Array) || secret.length === 0) {
    throw new TypeError("The TOTP key must contain one or more bytes.");
  }

  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(unixTimeMs / 30_000)));
  const digest = createHmac("sha1", secret).update(counter).digest();
  const offset = digest.readUInt8(digest.length - 1) & 0x0f;
  const truncated = digest.readUInt32BE(offset) & 0x7fff_ffff;
  return { time: String(deviceTimeSeconds), auth: String(truncated % 1_000_000_000).padStart(9, "0") };
}
