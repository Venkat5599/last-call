import { useState } from "react"
import { Wallet } from "lucide-react"

import { Button } from "@/components/ui/button"
import { chainName, useConfig } from "@/lib/chain"
import { shortHash } from "@/lib/format"
import { useWallet } from "@/lib/wallet"

/** Connect / switch / account chip, in the header on every page. */
export function WalletButton() {
  const account = useWallet((s) => s.account)
  const chainId = useWallet((s) => s.chainId)
  const wallets = useWallet((s) => s.wallets)
  const connect = useWallet((s) => s.connect)
  const switchChain = useWallet((s) => s.switchChain)
  const disconnect = useWallet((s) => s.disconnect)
  const want = useConfig((s) => s.config?.chainId)
  const [picking, setPicking] = useState(false)

  if (!account) {
    if (picking && wallets.length > 1) {
      return (
        <div className="flex items-center gap-1" role="group" aria-label="Choose a wallet">
          {wallets.map((w) => (
            <Button
              key={w.info.uuid}
              size="sm"
              variant="outline"
              onClick={() => {
                setPicking(false)
                void connect(w)
              }}
            >
              {w.info.name}
            </Button>
          ))}
        </div>
      )
    }
    return (
      <Button size="sm" onClick={() => (wallets.length > 1 ? setPicking(true) : void connect())}>
        <Wallet />
        Connect wallet
      </Button>
    )
  }
  if (want && chainId !== want) {
    return (
      <Button size="sm" variant="outline" onClick={() => void switchChain()}>
        Switch to {chainName(want)}
      </Button>
    )
  }
  return (
    <button
      type="button"
      onClick={disconnect}
      title={`${account}. Click to disconnect.`}
      aria-label={`Connected as ${account}. Disconnect`}
      className="flex h-7 items-center gap-2 rounded-lg border bg-card px-2.5 text-sm transition-colors duration-(--dur-micro) ease-(--ease-out) hover:bg-muted"
    >
      <span className="num">{shortHash(account, 4, 4)}</span>
    </button>
  )
}
