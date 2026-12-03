import assert from 'node:assert/strict';
import test from 'node:test';
import { leaderboardDailyMarkdown } from './leaderboardDailyDisplay.ts';

test('a daily digest shows the complete saved Markdown despite broken or paginated retrieval chunks', () => {
  const original = Array.from({ length: 90 }, (_, i) => `**${i + 1} [Project ${i}](https://example.com/${i})**  \n具体用途 ${i}。`).join('\n\n');
  const details = {
    type: 'manual',
    custom_metadata: { material_kind: 'external_reference', record_role: 'leaderboard_daily' },
    metadata: { format: 'markdown', content: original },
    md: [{ content: '**05　05 [broken partial content' }],
    total: 123,
  };
  assert.equal(leaderboardDailyMarkdown(details), original);
  assert.ok(leaderboardDailyMarkdown(details).endsWith('具体用途 89。'));
});

test('other documents and incomplete daily metadata keep their existing display path', () => {
  const data = { type: 'manual', metadata: { format: 'markdown', content: 'saved' } };
  assert.equal(leaderboardDailyMarkdown(data), '');
  assert.equal(leaderboardDailyMarkdown({ ...data, custom_metadata: { record_role: 'leaderboard_daily' } }), '');
  assert.equal(leaderboardDailyMarkdown({ type: 'manual', custom_metadata: { material_kind: 'external_reference', record_role: 'leaderboard_daily' } }), '');
});
