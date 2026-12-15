import { useEffect } from "react"

import { AppSidebar, NAV } from "@/components/app-sidebar"
import { SiteHeader } from "@/components/site-header"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { startConfig } from "@/lib/chain"
import { useRoute } from "@/lib/router"
import { startWallet } from "@/lib/wallet"
import { MarketPage } from "@/pages/market"
import { MarketsPage } from "@/pages/markets"
import { ResultsPage } from "@/pages/results"
import { RulesPage } from "@/pages/rules"
import { WalletPage } from "@/pages/wallet"

const PAGES = { markets: MarketsPage, market: MarketPage, results: ResultsPage, rules: RulesPage, wallet: WalletPage }

export function App() {
  const { route, query } = useRoute()
  useEffect(() => {
    startConfig()
    startWallet()
  }, [])
  const title = route === "market" ? `Market ${query.get("id") ?? ""}` : (NAV.find((n) => n.route === route)?.title ?? "")
  useEffect(() => {
    document.title = `${title} - Last Call`
    window.scrollTo({ top: 0, behavior: "instant" })
  }, [title])
  const Page = PAGES[route]
  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <SiteHeader title={title} />
          <div key={route} className="mx-auto w-full max-w-[1440px] px-4 py-6 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-(--dur-short) lg:px-6 lg:py-8">
            <Page />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
