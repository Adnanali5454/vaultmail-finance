// HDFC "Smart Statement": the email has no attachment, only a "View your SmartStatement" button to a page on HDFC's own site.
// Entering the statement password there opens the statement with a "Save as PDF" button. We drive that page with a headless browser.
// Safety: https + allowed bank domains only (every request, not just the first), ONE password attempt per statement, hard timeouts.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { senderInfo } from "./senders.ts";

/** URL behind the "View your SmartStatement" button, from the email's HTML parts. */
export function statementLinkFromHtml(htmls: string[]): string | null {
  for (const h of htmls) for (const m of h.matchAll(/<a\b[^>]*?href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi))
    if (/smart\s*statement|view your statement/i.test(m[2].replace(/<[^>]+>/g, " "))) return m[1].replace(/&amp;/g, "&");
  return null;
}

/** A URL we may open: https on a bank domain (same allowlist as email senders, plus anything approved in Settings). */
export function urlAllowed(raw: string, extra: string[] = []): boolean {
  try { const u = new URL(raw); return u.protocol === "https:" && senderInfo(`x@${u.hostname}`, extra).ok; } catch { return false; }
}

/** Chrome to drive: CHROME_PATH, else the newest Playwright "Chrome for Testing", else Google Chrome. */
export function findBrowser(env: Record<string, string | undefined> = process.env): string | null {
  if (env.CHROME_PATH && existsSync(env.CHROME_PATH)) return env.CHROME_PATH;
  const cache = join(homedir(), "Library", "Caches", "ms-playwright");
  try {
    const dirs = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
    for (const d of dirs) {
      const p = join(cache, d, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing");
      if (existsSync(p)) return p;
    }
  } catch { /* no cache */ }
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  return existsSync(chrome) ? chrome : null;
}

/** `failed` = the one allowed attempt was used (do not retry automatically). `noBrowser` = nothing was attempted (retry later). */
export type SmartResult = { bytes?: Uint8Array; info: string; failed?: boolean; noBrowser?: boolean };

export async function fetchSmartStatementPdf(url: string, password: string, extra: string[] = []): Promise<SmartResult> {
  if (!urlAllowed(url, extra)) return { info: "blocked: link is not on an allowed bank domain", failed: true };
  const exe = findBrowser();
  if (!exe) return { info: "no browser found (install Chrome or set CHROME_PATH)", noBrowser: true };
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  try {
    const ctx = await browser.newContext({ acceptDownloads: true });
    await ctx.route("**/*", (route) => (urlAllowed(route.request().url(), extra) ? route.continue() : route.abort()));
    const page = await ctx.newPage(); page.setDefaultTimeout(25_000);
    await page.goto(url, { waitUntil: "networkidle" });
    if (!(await page.locator("#pwd").count())) return { info: "no password box on the page (link changed or expired)", failed: true };
    await page.fill("#pwd", password);
    await page.click("#submit"); // the page encrypts the password in the browser, then submits — this is the single attempt
    const button = page.locator("text=/save as pdf/i").first();
    const opened = await button.waitFor({ state: "visible", timeout: 25_000 }).then(() => true).catch(() => false);
    if (!opened) return { info: "HDFC did not open the statement (wrong password or expired link)", failed: true };
    const dl = page.waitForEvent("download", { timeout: 20_000 }).catch(() => null);
    await button.click(); const d = await dl;
    let bytes: Buffer | null = null;
    const file = d ? await d.path().catch(() => null) : null;
    if (file) bytes = readFileSync(file);
    if (!bytes || bytes.subarray(0, 4).toString() !== "%PDF") bytes = Buffer.from(await page.pdf({ format: "A4", printBackground: true }));
    return { bytes: new Uint8Array(bytes), info: `pdf ${bytes.length}B` };
  } catch (e) {
    return { info: `browser error: ${e instanceof Error ? e.message.slice(0, 100) : "unknown"}`, failed: true };
  } finally { await browser.close().catch(() => {}); }
}
