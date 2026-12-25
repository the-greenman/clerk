// clerk#218: a live check that failed only because GitHub's installation rate limit ran out says nothing about the change under test.
export const isRateLimited = (text) => /API rate limit exceeded|secondary rate limit|HTTP 403.*rate limit/i.test(String(text ?? ''));
// failures: [{ rateLimited: boolean }]. Skipped (not failed) only when there is at least one failure and every one is a rate limit.
export const verdict = (failures) => !failures.length ? 'pass' : failures.every((f) => f.rateLimited) ? 'skip' : 'fail';
