// Test-only EIP-1193 wallet for the visual check: injected into the page before it loads.
// Relays every call to the fixture anvil (:8555), whose default accounts are unlocked, so
// eth_sendTransaction is signed by anvil. Never shipped; never used with a real key.
(() => {
  const RPC = "http://127.0.0.1:8555"
  const ACCT = "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720" // anvil default account 9
  let id = 1
  const listeners = {}
  window.__txlog = []
  const rpc = async (method, params) => {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params: params || [] }) })
    const j = await r.json()
    if (j.error) {
      const e = new Error(j.error.message)
      e.code = j.error.code
      e.data = j.error.data
      throw e
    }
    return j.result
  }
  const provider = {
    request: async ({ method, params }) => {
      if (method === "eth_requestAccounts") {
        window.__walletOn = true
        return [ACCT]
      }
      if (method === "eth_accounts") return window.__walletOn ? [ACCT] : []
      if (method === "eth_chainId") return "0x7a69"
      if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") return null
      if (method === "eth_sendTransaction") window.__txlog.push(params[0])
      return rpc(method, params)
    },
    on: (e, f) => (listeners[e] = listeners[e] || []).push(f),
    removeListener: () => {},
  }
  window.ethereum = provider
  const info = { uuid: "test-wallet-1", name: "Test wallet", icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E", rdns: "test.wallet" }
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }))
  window.addEventListener("eip6963:requestProvider", announce)
})()
