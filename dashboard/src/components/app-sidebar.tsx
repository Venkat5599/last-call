import { BookOpen, ChartNoAxesColumn, ListChecks, Undo2, Wallet } from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"
import { chainName, useConfig } from "@/lib/chain"
import { href, useRoute, type Route } from "@/lib/router"
import { SITE_URL } from "@/lib/site"

export const NAV: { route: Route; title: string; icon: typeof Wallet }[] = [
  { route: "markets", title: "Markets", icon: ChartNoAxesColumn },
  { route: "results", title: "Results", icon: ListChecks },
  { route: "rules", title: "How it settles", icon: BookOpen },
  { route: "wallet", title: "Wallet", icon: Wallet },
]

/** An L that ends in a dot: the last call before the window shuts. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <path d="M10 8v16h12" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="22" cy="11" r="3" fill="var(--coral)" />
    </svg>
  )
}

export function AppSidebar() {
  const { route } = useRoute()
  const { setOpenMobile } = useSidebar()
  const chainId = useConfig((s) => s.config?.chainId)
  const active = route === "market" ? "markets" : route
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<a href={SITE_URL} aria-label="Last Call home page" />}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Mark className="size-5" />
              </span>
              <span className="grid flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
                <span className="font-heading text-[17px] font-medium tracking-[-0.02em]">Last Call</span>
                <span className="text-xs text-muted-foreground">{chainId ? `${chainName(chainId)}, test tokens` : "Test tokens only"}</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {NAV.map((item) => (
                  <SidebarMenuItem key={item.route}>
                    <SidebarMenuButton
                      tooltip={item.title}
                      isActive={active === item.route}
                      render={<a href={href(item.route)} aria-current={active === item.route ? "page" : undefined} onClick={() => setOpenMobile(false)} />}
                    >
                      <item.icon />
                      <span>{item.title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="sm" tooltip="Back to site" render={<a href={SITE_URL} />}>
              <Undo2 />
              <span>Back to site</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
