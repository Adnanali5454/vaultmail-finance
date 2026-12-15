// Self-hosted: the browser talks to Supabase Auth through the public domain, while the server talks to the local gateway.
// Cookie names are normally derived from the Supabase URL, so pin one name or browser and server would disagree.
export const AUTH_COOKIE = "sb-vaultmail-auth";
export const serverUrl = () => (process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)!;
export const SYNC_MINUTES = 10;
