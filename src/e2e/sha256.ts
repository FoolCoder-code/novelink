/** Whether `value` is a 64-character hex SHA-256 digest. */
export function isSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value)
}

/** Compares two digests without regard to case. Malformed digests never match. */
export function sha256Matches(expected: string, actual: string): boolean {
  return isSha256Hex(expected) && isSha256Hex(actual) && expected.toLowerCase() === actual.toLowerCase()
}
