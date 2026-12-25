import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isRateLimited, verdict } from './lib/rate-limit.mjs';

test('isRateLimited recognises the installation rate limit', () => {
  assert.equal(isRateLimited('gh: API rate limit exceeded for installation ID 1 (HTTP 403)'), true);
  assert.equal(isRateLimited('{"errors":["not synced"]}'), false);
  assert.equal(isRateLimited(undefined), false);
});
test('verdict skips only when every failure is a rate limit', () => {
  assert.equal(verdict([]), 'pass');
  assert.equal(verdict([{ rateLimited: true }, { rateLimited: true }]), 'skip');
  assert.equal(verdict([{ rateLimited: true }, { rateLimited: false }]), 'fail');
});
