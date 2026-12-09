import test from 'node:test';
import assert from 'node:assert/strict';
import { likePointsFor, isMatch, computeStreak } from '../lib/game/points';
import { LIKE_POINTS, LIKE_POINTS_DAILY_CAP } from '../lib/game/config';

test('likePointsFor 正常加 LIKE_POINTS', () => {
  assert.equal(likePointsFor(0), LIKE_POINTS);
  assert.equal(likePointsFor(10), LIKE_POINTS);
});

test('likePointsFor 接近封頂時只補剩餘', () => {
  const cap = LIKE_POINTS_DAILY_CAP; // 40
  assert.equal(likePointsFor(cap - 1), 1);
  assert.equal(likePointsFor(cap), 0);
  assert.equal(likePointsFor(cap + 5), 0);
});

test('isMatch：super 必中', () => {
  assert.equal(isMatch('super', 0.999), true);
});

test('isMatch：like 20% 機率邊界', () => {
  assert.equal(isMatch('like', 0), true);
  assert.equal(isMatch('like', 0.199999), true);
  assert.equal(isMatch('like', 0.2), false);
  assert.equal(isMatch('like', 0.9), false);
});

test('computeStreak：連續日數（含今日）', () => {
  assert.equal(computeStreak([], '2026-12-09'), 0);
  assert.equal(computeStreak(['2026-12-09'], '2026-12-09'), 1);
  assert.equal(computeStreak(['2026-12-08', '2026-12-09'], '2026-12-09'), 2);
  assert.equal(
    computeStreak(['2026-12-07', '2026-12-08', '2026-12-09'], '2026-12-09'),
    3
  );
});

test('computeStreak：今日未玩但昨日有玩，由昨日計', () => {
  assert.equal(computeStreak(['2026-12-07', '2026-12-08'], '2026-12-09'), 2);
});

test('computeStreak：中間斷日即停', () => {
  assert.equal(
    computeStreak(['2026-12-01', '2026-12-08', '2026-12-09'], '2026-12-09'),
    2
  );
});

import { normalizeContact, pickIdentity, isValidTg, isValidIg, newGameToken } from '../lib/game/identity';

test('normalizeContact：email / tg / ig 產生正確 identity_key', () => {
  assert.deepEqual(
    normalizeContact({ contact_type: 'email', contact: ' Fan@Example.com ' }),
    { identityKey: 'e:fan@example.com', email: 'fan@example.com', tg: '', ig: '' }
  );
  assert.deepEqual(
    normalizeContact({ contact_type: 'tg', contact: '@coolfan' }),
    { identityKey: 't:coolfan', email: '', tg: 'coolfan', ig: '' }
  );
  assert.deepEqual(
    normalizeContact({ contact_type: 'ig', contact: 'My.Handle' }),
    { identityKey: 'i:my.handle', email: '', tg: '', ig: 'My.Handle' }
  );
});

test('normalizeContact：格式錯回 null', () => {
  assert.equal(normalizeContact({ contact_type: 'email', contact: 'not-an-email' }), null);
  assert.equal(normalizeContact({ contact_type: 'tg', contact: 'ab' }), null);
});

test('pickIdentity：email 最優先', () => {
  assert.equal(pickIdentity('a@b.com', 'tgx', 'igx'), 'e:a@b.com');
  assert.equal(pickIdentity('', 'tgx', 'igx'), 't:tgx');
  assert.equal(pickIdentity('', '', 'igx'), 'i:igx');
  assert.equal(pickIdentity('', '', ''), null);
});

test('handle 驗證 + token 產生', () => {
  assert.equal(isValidTg('coolfan'), true);
  assert.equal(isValidTg('a'), false);
  assert.equal(isValidIg('my.handle'), true);
  assert.match(newGameToken(), /^[0-9a-f]{48}$/);
});
