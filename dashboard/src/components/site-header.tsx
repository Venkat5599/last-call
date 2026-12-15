import { X } from "lucide-react"

import { Separator } from "@/components/ui/separator"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { WalletButton } from "@/components/wallet-button"
import { useWallet } from "@/lib/wallet"

export function SiteHeader({ title }: { title: string }) {
  const error = useWallet((s) => s.error)
  const dismiss = useWallet((s) => s.dismissError)
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2 border-b">
        <div className="flex w-full items-center gap-2 px-4 lg:px-6">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mx-1 data-[orientation=vertical]:h-4" />
          <p className="min-w-0 truncate text-sm font-medium">{title}</p>
          <div className="ml-auto flex items-center gap-2">
            <WalletButton />
          </div>
        </div>
      </header>
      {error && (
        <div role="alert" className="flex items-start gap-3 border-b bg-coral-soft px-4 py-2 text-sm text-coral-ink lg:px-6">
          <p className="min-w-0 flex-1">{error}</p>
          <button type="button" onClick={dismiss} aria-label="Dismiss" className="rounded-md p-0.5 transition-colors duration-(--dur-micro) hover:bg-coral/20">
            <X className="size-4" />
          </button>
        </div>
      )}
    </>
  )
}
