/**
 * How evenly things are spread over the groups available, from 0 (all in one)
 * to 100 (the same number in each). Based on Shannon entropy.
 */
export const evennessScore = (counts: number[], groups: number): number => {
  const total = counts.reduce((sum, count) => sum + count, 0);
  const reachable = Math.min(groups, total);
  if (reachable < 2) return 0;
  const entropy = counts
    .filter((count) => count > 0)
    .reduce((sum, count) => sum - (count / total) * Math.log(count / total), 0);
  return Math.min(100, Math.round((entropy / Math.log(reachable)) * 100));
};
