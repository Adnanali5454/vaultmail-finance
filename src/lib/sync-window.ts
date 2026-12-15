import { gmailFromClause } from "./senders.ts";

/** Backfills read everything since this date (YYYY/MM/DD, override with SYNC_FROM); routine runs only look a few days back. */
export const SYNC_FROM = process.env.SYNC_FROM || "2026/01/01";
export const STMT_V = 6; // bump when statement import logic improves: failed statements are retried once per version
export const mailQuery = (days: number | null, extra: string[]) => `${days ? `newer_than:${days}d` : `after:${SYNC_FROM}`} ${gmailFromClause(extra)}`;
