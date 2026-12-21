import { dispatchStoryCampaigns } from '../lib/story-campaigns.js';

// A second worker (including the GitHub fallback) must win the same DB claims.
export default async function () {
  return await dispatchStoryCampaigns(10);
}
