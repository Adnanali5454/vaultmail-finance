"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, CheckCheck, FileText, Tags as TagsIcon, Landmark, LayoutDashboard, ListOrdered, MessageSquareText, Settings, ShieldCheck, Sparkles, Wallet } from "lucide-react";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/smart", label: "Smart", icon: Sparkles },
  { href: "/banks", label: "Banks", icon: Landmark },
  { href: "/transactions", label: "Transactions", icon: ListOrdered },
  { href: "/tags", label: "Tags", icon: TagsIcon },
  { href: "/reconcile", label: "Reconcile", icon: CheckCheck },
  { href: "/ask", label: "Ask AI", icon: MessageSquareText },
  { href: "/reports", label: "Reports & import", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function Sidebar({ email }: { email: string }) {
  const path = usePathname();
  return (
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Wallet size={19} aria-hidden /></div><span>vaultmail</span></div>
      <button className="kbd-btn" onClick={() => window.dispatchEvent(new Event("vm-palette"))}><Search size={15} aria-hidden /> Search or jump<kbd>⌘K</kbd></button>
      <nav className="nav" aria-label="Main">
        <div className="nav-label">Menu</div>
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={(href === "/" ? path === "/" : path.startsWith(href)) ? "active" : ""} aria-current={(href === "/" ? path === "/" : path.startsWith(href)) ? "page" : undefined}>
            <Icon size={18} aria-hidden />{label}
          </Link>
        ))}
      </nav>
      <div className="side-foot">
        <div className="secure"><ShieldCheck size={14} aria-hidden /> Read-only · bank mail only</div>
        <div className="who"><div className="avatar">{email.slice(0, 2).toUpperCase()}</div><span title={email}>{email}</span></div>
        <form method="post" action="/api/auth/logout"><button className="btn ghost sm" style={{ width: "100%" }}>Sign out</button></form>
      </div>
    </aside>
  );
}
