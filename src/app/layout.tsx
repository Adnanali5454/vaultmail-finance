import type { Metadata, Viewport } from "next";
// Fonts are bundled from npm (no network at build or runtime), so self-hosted builds are fully offline-safe.
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = { title: "VaultMail — your money, automatically tracked", description: "Private finance tracker built from your bank and UPI emails" };
export const viewport: Viewport = { themeColor: "#05060f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
