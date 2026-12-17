export const MIC_LEASE_SECONDS = 180;
export const MIC_LEASE_MS = MIC_LEASE_SECONDS * 1000;

/**
 * Computes an ISO-8601 UTC expiration timestamp `MIC_LEASE_SECONDS` (180s) ahead of `nowMs`.
 */
export function computeMicExpiresAt(nowMs: number = Date.now()): string {
  return new Date(nowMs + MIC_LEASE_MS).toISOString();
}

/**
 * Returns true when `expiresAt` is a valid timestamp at or before `nowMs`.
 */
export function isMicLeaseExpired(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!expiresAt) {
    return false;
  }
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) {
    return false;
  }
  return expiresMs <= nowMs;
}
