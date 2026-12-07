/** Highest conflict suffix tried: _signed.pdf, _signed-2.pdf ... _signed-50.pdf. */
export const MAX_NAME_ATTEMPTS = 50;

/**
 * Name of the new file for a given attempt (1-based). The base is the source
 * name without its final ".pdf" (any case). The result always ends in
 * "_signed[-n].pdf" appended to that base, so it is strictly longer than the
 * base and can never equal the source name.
 */
export function signedFileName(sourceName: string, attempt: number): string {
  if (!Number.isInteger(attempt) || attempt < 1 || attempt > MAX_NAME_ATTEMPTS) {
    throw new RangeError(`attempt must be an integer from 1 to ${MAX_NAME_ATTEMPTS}`);
  }
  const base = sourceName.replace(/\.pdf$/i, "");
  return attempt === 1 ? `${base}_signed.pdf` : `${base}_signed-${attempt}.pdf`;
}
