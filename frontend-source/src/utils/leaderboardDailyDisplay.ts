/** A daily digest is an authored document; retrieval chunks are a separate view. */
export function leaderboardDailyMarkdown(details: any): string {
  if (details?.type !== 'manual'
      || details?.custom_metadata?.record_role !== 'leaderboard_daily'
      || details?.custom_metadata?.material_kind !== 'external_reference') return '';
  const metadata = details.metadata;
  return metadata?.format === 'markdown' && typeof metadata.content === 'string'
    ? metadata.content
    : '';
}
