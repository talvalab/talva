// Public instructions only. Files are private GitHub references, not server routes.
export const guides={
  "site": {
    "mark": "talva",
    "file": "apps/site/README.md",
    "title": "Browse offline",
    "lead": "Open the site and TalvaScan without a validator.",
    "setup": "Run Node 24.24 from the repository root. Keep this terminal open.",
    "command": "make site-dev",
    "check": "Open http://127.0.0.1:4173/. Switch themes. With no local node, Status reports Disconnected and no balance is shown. Economics displays a policy, not live circulation.",
    "link": "status"
  },
  "devnet": {
    "mark": "talva",
    "file": "docs/operations/devnet.md",
    "title": "Run four validators",
    "lead": "Start an isolated network on one Linux host.",
    "setup": "Use Go 1.27.5, Node 24.24, Python 3.12 and GNU Make. Install the OpenSSL 3.5+ headers and a C++20 compiler for the wallet tests. Bootstrap fetches pinned dependencies.",
    "command": "make doctor\nmake bootstrap\nmake test\nmake devnet-up",
    "check": "Keep this process running. In a second terminal use make devnet-status. Check that heights advance on all four validators. Use Ctrl+C in the first terminal to stop. The keys and state are local, not public infrastructure.",
    "link": "network"
  },
  "windows": {
    "mark": "wallet",
    "file": "apps/wallet-desktop/README.md",
    "title": "Windows wallet",
    "lead": "Build the native signer and launch the desktop interface.",
    "setup": "Development source only. Use x64 Visual Studio Developer PowerShell, VS 2022+, PowerShell 7.2+, Node 24.24 and trusted x64 OpenSSL 3.5.10. Set OPENSSL_ROOT_DIR and the DLL path as described in the guide first.",
    "command": "cd apps/wallet-desktop\n.\\build.ps1\nnpm ci --ignore-scripts\npwsh -NoProfile -STA -File .\\desktop.ps1",
    "check": "Keep the terminal visible: review the exact transfer and enter passwords there only. Never enter a key on this website. Windows execution and a signed installer are not verified.",
    "link": "wallet"
  },
  "chrome": {
    "mark": "wallet",
    "file": "apps/wallet-extension/README.md",
    "title": "Chrome connector",
    "lead": "Check your test balance and review an TLV transfer in the native terminal.",
    "setup": "Build the native wallet and create a disposable vault and register its account on the devnet. In a separate Chrome profile, open chrome://extensions, enable Developer mode and load apps/wallet-extension unpacked. Set TALVA_GENESIS to the verified application genesis. Replace the two placeholders below with the extension ID and vault path.",
    "command": "node apps/wallet-extension/companion.mjs EXTENSION_ID \"VAULT_FILE\"",
    "check": "Enter the session code in Talva Wallet. Compare the receiving address and balance. Review any transfer in the native terminal before signing. Never enter a vault password or key in Chrome. Experimental local build, not a Web Store release.",
    "link": "wallet"
  },
  "sdk": {
    "mark": "talva",
    "file": "packages/sdk/README.md",
    "title": "TypeScript SDK",
    "lead": "Register a disposable account and try delegation.",
    "setup": "The test runs offline with Node 24.24. The demo needs a running devnet and uses test grants. Verify the application genesis before submitting transactions.",
    "command": "node packages/sdk/test.ts\nnode packages/sdk/demo.ts",
    "check": "Compare the returned account and delegated amount with the node. Never reuse a demo key. Conventional Ethereum signatures cannot authorize native transactions.",
    "link": "staking"
  },
  "asset": {
    "mark": "coin",
    "file": "contracts/README.md",
    "title": "Issue test tokens",
    "lead": "Exercise the Solidity issuer and TTUSD transfer path.",
    "setup": "After bootstrap, run against the local devnet. This demo writes transactions. Use fresh test accounts only.",
    "command": "make demo",
    "check": "Check deployment and receipt IDs against the node. A ticker alone cannot identify the issuer. TTUSD has no redemption value and is not an external stablecoin.",
    "link": "issuers"
  },
  "checkout": {
    "mark": "pay",
    "file": "services/payments/README.md",
    "title": "Merchant checkout",
    "lead": "Match one invoice to one finalized transfer.",
    "setup": "Run merchant tests with Node 24.24. For the local QR and signed callback exercise, run make demo on the devnet separately.",
    "command": "node --test services/payments/*.test.mjs",
    "check": "Verify payer, recipient, token, amount and expiry against trusted receipts. A repeated webhook must not fulfill an order twice. A QR image is a request, not payment evidence.",
    "link": "pay"
  },
  "sponsor": {
    "mark": "pay",
    "file": "services/paymaster/README.md",
    "title": "Fee sponsorship",
    "lead": "Test a capped token quote with an TLV sponsor.",
    "setup": "Run the local library tests. No intermediary server or exchange account is required.",
    "command": "node --test services/paymaster/*.test.mjs",
    "check": "Check the maximum charge, nonce and expiry before the payer signs. The sponsor pays TLV. Example rates are neither market quotes nor dollar guarantees.",
    "link": "pay"
  },
  "vault": {
    "mark": "coin",
    "file": "contracts/vaults/README.md",
    "title": "Timed vault",
    "lead": "Test a delayed claim or a check-in deadline.",
    "setup": "Optional contract, disabled by default. With the local network running, the demo locks one test TLV, checks early refusal and cancellation, and tries to cancel twice.",
    "command": "npm --prefix contracts run demo:vault",
    "check": "The beneficiary must claim. The owner can cancel until a claim succeeds, even after the deadline. Only checkIn() renews inactivity mode. This is not automatic inheritance.",
    "link": "security"
  },
  "indexer": {
    "mark": "scan",
    "file": "docs/operations/indexer.md",
    "title": "Block index",
    "lead": "Keep a separate, network-bound SQLite block history.",
    "setup": "With local nodes running, print the RPC genesis fingerprint. Verify it independently before setting TALVA_GENESIS_SHA256 and running make indexer-dev. The application genesis hash is different.",
    "command": "node services/indexer/server.mjs --show-genesis",
    "check": "Compare http://127.0.0.1:19414/health to the RPC tip. Import waits one block. This cache does not independently validate signatures or replace the explorer’s live adapter.",
    "link": "scan"
  },
  "privateOps": {
    "mark": "talva",
    "file": "docs/operations/launch.md",
    "title": "Operations & release",
    "lead": "Separate owner access, release checks and validator authority.",
    "setup": "Owner Console runs separately. This site cannot inspect company accounts, approve releases or manage nodes. The local deploy agent rehearses a static staging status only.",
    "command": "make release-check",
    "check": "Unresolved gates block release. This check never launches a chain. Review the threat model, independent evidence, recovery rehearsal and signed artifacts before considering any public environment.",
    "link": "governance"
  }
}
