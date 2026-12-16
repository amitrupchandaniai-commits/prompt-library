"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import {
  LayoutDashboard,
  Library,
  Compass,
  Bot,
  FolderHeart,
  Star,
  Clock,
  TrendingUp,
  Wand2,
  Sparkles,
  FlaskConical,
  Link2,
  Radar,
  Sheet,
  HardDrive,
  BarChart3,
  Settings,
  Sparkle,
  ShieldCheck,
  DollarSign,
  History,
  Package,
  CreditCard,
  TicketCheck,
} from "lucide-react"

type NavItem = {
  label: string
  href: string
  icon: React.ComponentType<{ className?: string }>
  comingSoon?: boolean
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Explore", href: "/explore", icon: Compass },
  { label: "Packs", href: "/packs", icon: Package },
  { label: "Prompt Library", href: "/prompts", icon: Library },
  { label: "Prompt Builder", href: "/prompt-builder", icon: Wand2 },
  { label: "Prompt Improver", href: "/prompt-improver", icon: Sparkles },
  { label: "Prompt Tester", href: "/prompt-tester", icon: FlaskConical },
  { label: "Prompt Chains", href: "/chains", icon: Link2 },
  { label: "Prompt Scout", href: "/prompt-scout", icon: Bot },
  { label: "Sources", href: "/sources", icon: Radar },
  { label: "Collections", href: "/collections", icon: FolderHeart },
  { label: "Favorites", href: "/favorites", icon: Star },
  { label: "Recently Added", href: "/prompts?sort=recent", icon: Clock },
  { label: "Top Rated", href: "/prompts?sort=top-rated", icon: TrendingUp },
  { label: "AI Costs", href: "/costs", icon: DollarSign },
  { label: "Analytics", href: "/analytics", icon: BarChart3 },
  { label: "Activity", href: "/activity", icon: History },
  { label: "Pricing", href: "/pricing", icon: CreditCard },
  { label: "Redeem Code", href: "/redeem", icon: TicketCheck },
  { label: "Settings", href: "/settings", icon: Settings },
]

// Prompt Scout (runs, review queue, trends) and its sources are shared,
// admin-managed data — the pages enforce this with requireAdmin() and RLS;
// hiding the links just avoids showing non-admins a dead end.
const ADMIN_ONLY_HREFS = new Set(["/prompt-scout", "/sources"])

const COMING_SOON_ITEMS: NavItem[] = [
  { label: "Google Sheets", href: "/integrations/sheets", icon: Sheet, comingSoon: true },
  { label: "Google Drive", href: "/integrations/drive", icon: HardDrive, comingSoon: true },
]

function NavLink({ item, isActive }: { item: NavItem; isActive: boolean }) {
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      className={cn(
        "group relative flex items-center gap-2.5 rounded-md py-1.5 pr-3 pl-3.5 text-sm font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        isActive && "bg-sidebar-accent text-sidebar-accent-foreground"
      )}
    >
      <span
        className={cn(
          "absolute top-1/2 left-0 h-4 w-0.5 -translate-y-1/2 rounded-full bg-sidebar-primary opacity-0 transition-opacity",
          isActive && "opacity-100"
        )}
      />
      <Icon className="size-4 shrink-0" />
      {item.label}
    </Link>
  )
}

export function Sidebar({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname()
  const items = isAdmin
    ? [...NAV_ITEMS, { label: "Admin", href: "/admin", icon: ShieldCheck }]
    : NAV_ITEMS.filter((item) => !ADMIN_ONLY_HREFS.has(item.href))

  return (
    <nav className="flex h-full w-60 flex-col gap-0.5 overflow-y-auto border-r bg-sidebar p-3 text-sidebar-foreground">
      <div className="mb-5 flex items-center gap-2 px-1.5 pt-1.5">
        <span className="flex size-6 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
          <Sparkle className="size-3.5" />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">Prompt Library</span>
      </div>

      {items.map((item) => (
        <NavLink
          key={item.label}
          item={item}
          isActive={pathname === item.href || pathname.startsWith(item.href + "/")}
        />
      ))}

      <div className="mt-5 mb-1.5 px-3.5 text-[11px] font-medium tracking-wide text-sidebar-foreground/40 uppercase">
        Coming soon
      </div>

      {COMING_SOON_ITEMS.map((item) => {
        const Icon = item.icon
        return (
          <div
            key={item.label}
            aria-disabled="true"
            title="Coming soon"
            className="flex items-center gap-2.5 rounded-md py-1.5 pr-3 pl-3.5 text-sm text-sidebar-foreground/35"
          >
            <Icon className="size-4 shrink-0" />
            {item.label}
          </div>
        )
      })}
    </nav>
  )
}
