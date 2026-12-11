export const PICTURE_QUOTA_MESSAGE = 'There is no room left on this device to save this picture.';

export function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { name, code } = error as { name?: string; code?: number };
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22;
}

/** Keeps boolean/null save APIs intact while letting the caller explain a quota failure. */
export function reportPictureQuota(error: unknown, report?: (message: string) => void): void {
  if (isQuotaError(error)) report?.(PICTURE_QUOTA_MESSAGE);
}
