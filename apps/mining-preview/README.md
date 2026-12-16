# Talva Mining · offline preview

Open the packaged `index.html` in a modern browser. It includes the artwork, software and two sample rounds. A wallet, private key and internet connection are unnecessary.

- **Overview** lets you select a round and worker. Each local devnet run used 7,500 attempts per worker. Switch between cumulative counts and 500-attempt intervals. Select View proof to see the exact amount and recorded plan.
- **Reward split** allocates the selected reward among four illustrative uses. Enter percentages that sum to 100. Review the exact values, then save for this session or export a scenario JSON. Rounding leaves the full amount intact by distributing remaining atomic units to the largest remainders, breaking ties by the order shown.
- **Calculator** accepts hypothetical operating costs and TLV prices. Power consumption in kW times hours and the GEL rate per kWh gives the electricity bill. Other costs are added before computing break-even. The examples have no price feed or cash value.

The two local test records are from separate disposable networks. The shared verifier checks SHA-256 shares, compares Worker 01's saved report with the round and matches the computed plan hash against the bundled reference. The transaction ID, attempts and fee are historical annotations. A bundled record cannot independently authenticate itself or the blockchain. There is no background mining, signing, live staking, vault transfer, or payment. Exported files describe scenarios only.

## Rebuild from the source tree

Run `python apps/mining-preview/build.py` with Python 3.10 or later to create `.local/Talva-Mining.html`. Only the Python standard library is required for this build. For browser tests install Python Playwright with Chromium, then run `python apps/mining-preview/check.py --capture`. Screenshots go to `.local/Talva-Mining-screens/`.

The font is Geist Latin variable from `@fontsource-variable/geist` 5.3.1, distributed under the included SIL Open Font License. The SVG coin uses Talva's existing mark.
