// English public copy. Each entry is also the source of the canonical host and sitemap.
export const products = [
  {
    host:'talvachain.com', label:'Network', name:'Talva Network', mark:'talva',
    title:'Talva Network | The blockchain behind TLV',
    summary:'A blockchain for payments and digital assets. See how Talva connects wallets, transfers and verification.',
    guide:'How a TLV transfer works',
    intro:'Follow a payment from a local wallet to a receipt on the Talva development network.',
    parts:[
      ['Sign locally','The sender checks the network, recipient and exact amount. The test wallet signs with ML-DSA-65. Only the signed transaction leaves the wallet.'],
      ['Agree on a block','Validators use stake-weighted voting to agree on blocks. The development network runs several validators on one machine, so this exercise cannot demonstrate independent operation.'],
      ['Read the result','Use the transaction ID to find the result in TalvaScan on the same local network. Check the execution outcome and the fee before treating the payment as complete.']
    ],
    faq:[
      ['Is Talva mainnet live?','No. Talva runs in a private development environment. The public website explains the project. It does not offer accounts or live payments.'],
      ['What is TLV?','TLV is the ticker for Talva, the native coin used in the protocol design. The development network uses disposable test balances. No sale or deposit is available here.'],
      ['Does mining secure the network?','Talva uses proof of stake. A separate development exercise divides a fixed test budget by verified work. It cannot mint TLV or determine who validates a block.']
    ]
  },
  {
    host:'talvascan.com', label:'Scan', name:'TalvaScan', mark:'scan',
    title:'TalvaScan | Talva block explorer guide',
    summary:'Read a block, trace a transfer and understand a validator’s role. Discover what Talva’s local explorer can tell you about a transaction.',
    guide:'Reading a transaction receipt',
    intro:'Learn how to match a transaction to the right network and interpret the result in the local TalvaScan explorer.',
    parts:[
      ['Identify the chain','Compare the network and the genesis fingerprint with the record from the local network initializer. The same chain name can appear in different test runs.'],
      ['Find the transaction','Search the local explorer by the full transaction ID. Locate the block height and check the expected sender and destination. An incomplete identifier can point to the wrong record.'],
      ['Check execution','Inspect the outcome and fee. A transaction can appear in a block even when execution fails. An explorer reports what its data source observed, so use independent evidence for any consequential decision.']
    ],
    faq:[
      ['Where is the search box?','Transaction search is available in the local development build. This site has no public blockchain data feed.'],
      ['What is a block height?','It is the position of a block in a particular chain. A height by itself does not identify a network or a specific block.'],
      ['Do I need to connect a wallet?','No. Reading a public transaction identifier in the local explorer requires no wallet approval, signing key or recovery phrase.']
    ]
  },
  {
    host:'talvawallet.com', label:'Wallet', name:'Talva Wallet', mark:'wallet',
    title:'Talva Wallet | Local signing and recovery',
    summary:'Explore a wallet built around local signing. See how test accounts, transaction reviews and offline recovery work together.',
    guide:'Inside a wallet approval',
    intro:'See how the desktop test wallet keeps signing separate from the browser during a Talva payment.',
    parts:[
      ['Open a test vault','Use a new disposable vault for each local rehearsal. The desktop application stores encrypted key material locally. Never enter a private key, password or recovery phrase into a website.'],
      ['Review the request','A browser connection and a payment approval are separate steps. Compare the requesting site, network identity, destination, amount and fee on the local approval surface. Reject unexpected requests.'],
      ['Check a restore','In a private offline test, restore a disposable backup to a separate location. Compare its public address with the original test address. The recovery drill makes no payment.']
    ],
    faq:[
      ['Can I install the public wallet?','There is no public release on this site. The desktop wallet and browser connector are development builds for isolated testing.'],
      ['Will this website ask for my keys?','Never. This information site has no account forms, wallet connection or key import.'],
      ['Can the mobile preview sign?','The mobile companion demonstrates payment requests and read-only balances. It has no live signing service.']
    ]
  },
  {
    host:'talvapay.com', label:'Pay', name:'Talva Pay', mark:'pay',
    title:'Talva Pay | Invoices and split payments',
    summary:'From signed invoices to shared payouts, explore how Talva Pay prepares and checks a payment before it reaches the network.',
    guide:'Planning a split payment',
    intro:'Explore a single atomic distribution of test TLV to a group of registered recipients on a private devnet.',
    parts:[
      ['Define the recipients','A development split accepts two to eight registered accounts. Choose equal amounts, exact allocations or percentages. Review every destination before approving the plan.'],
      ['Reconcile the total','If three recipients split 12 test TLV in shares of 50%, 30% and 20%, their allocations are 6, 3.6 and 2.4 TLV. Check the sum and the network fee separately.'],
      ['Check the shared result','The distribution uses one contract call. The planned transfers succeed together or revert together. Setup and account registration can require additional transactions.']
    ],
    faq:[
      ['Does Talva Pay accept card payments?','No. There is no public merchant checkout, card processor or card network integration here.'],
      ['How does a signed invoice work?','The development library checks the merchant signature, network, asset, destination, amount and expiry. The merchant identity must be verified separately.'],
      ['Can I settle a payment offline?','No. Preparing a request offline does not settle it. The development workflow checks execution through a local node.']
    ]
  },
  {
    host:'talvafinance.com', label:'Finance', name:'Talva Finance', mark:'coin',
    title:'Talva Finance | How paper trading works',
    summary:'Study order books, signed orders and cancellations in a paper market. Learn how the simulation accounts for each step of a trade.',
    guide:'How a paper order moves',
    intro:'Follow a practice limit order through the Talva Market simulator using a disposable test account.',
    parts:[
      ['Read the book','Bids show simulated buying interest and asks show simulated selling interest. The spread is the difference between the best bid and the best ask. All displayed orders come from a local test dataset.'],
      ['Set a limit','A buy limit sets the highest price the practice account will accept. If there is too little simulated volume at that price or below, part of the order can remain open.'],
      ['Review what remains','Inspect the simulated fills, open quantity and reserved balance. A cancellation requires separate approval and applies only to the part that has yet to fill.']
    ],
    faq:[
      ['Can I deposit funds or place a live order?','No. The paper market uses disposable test accounts and has no deposit, withdrawal or public order service.'],
      ['Are the prices current?','No. The simulation uses a fixed dataset. Its examples provide no live quote, valuation or evidence of market liquidity.'],
      ['What is TTUSD?','It is a test asset used in development exercises. It has no redemption facility or claim on dollars.']
    ]
  },
  {
    host:'talva.net', label:'Developers', name:'Talva Developers', mark:'talva',
    title:'Talva Developers | Local network documentation',
    summary:'Build a private Talva devnet, inspect a test transfer and learn where the wallet, application and consensus layers meet.',
    guide:'Your first local devnet',
    intro:'Start an isolated Talva development network from the source tree on Linux or WSL2. Use only disposable identities.',
    parts:[
      ['Prepare the checkout','Use a fresh checkout with Node.js 24.24.0, Go 1.27.5, Python 3 and GNU Make. Read the repository setup notes, then install the project dependencies from the repository root.','make bootstrap'],
      ['Start the validators','Keep the supervisor in the foreground. Save the application genesis fingerprint printed by the initializer separately from RPC responses. Leave every listener on loopback.','make devnet-up'],
      ['Observe a transfer','In another terminal at the repository root, exercise the native test transfer. Start the local site and inspect the result in the explorer. Stop the supervisor after the rehearsal.','make demo\nmake site-dev']
    ],
    faq:[
      ['Is there a public RPC endpoint?','No. The development run uses local endpoints. Do not expose a development node or its test identities to the internet.'],
      ['Can I reuse a test identity?','Start with fresh disposable accounts on each development network. A matching chain name does not imply a matching genesis.'],
      ['How do I distinguish a simulation from a chain result?','Check which component produced the observation. A simulator can describe a planned operation. A local transaction receipt records what a particular devnet observed.']
    ]
  }
]
