import { createHash, randomBytes } from "node:crypto"

/** No I, L, O or U, so codes survive being read aloud or retyped. 32 characters = 5 bits each. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const CODE_LENGTH = 16

/** e.g. "7K2M-Q9XD-41TV-HB8N": 80 random bits, far too many to guess. */
export function generateUnlockCode(): string {
  const chars = Array.from(randomBytes(CODE_LENGTH), (byte) => ALPHABET[byte % 32]).join("")
  return chars.match(/.{4}/g)!.join("-")
}

/** Accepts any case, spacing or dashes, and the usual look-alikes. Null if it can't be a code. */
export function normalizeUnlockCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1")
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null
}

/** Only this is stored. Takes a normalized or freshly generated code. */
export function hashUnlockCode(code: string): string {
  return createHash("sha256").update(code.replace(/-/g, "")).digest("hex")
}
