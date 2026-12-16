# TALVA identity

![Three tapering orange stripes, Talva signatures and the orange TLV coin](identity.svg)

Three slanted stripes form the Talva mark. Each stripe is ten units high on a
60-unit square, with a five-unit gap between stripes. They shorten from top
to bottom. The network uses orange stripes on a transparent background.
The coin uses white stripes inside an orange disk. TALVA and TLV share
custom letter shapes, drawn as paths so the artwork needs no installed fonts.

## Choose an asset

Assets live in [packages/brand](../../packages/brand). Each row links to the light-surface mark and the dark-surface signature. Use the stand-alone mark beside an existing product title, or the signature when the name would otherwise be missing.

| Product in prose | Mark | Signature on dark | Meaning |
| --- | --- | --- | --- |
| Talva Network | [talva](../../packages/brand/talva.svg) | [TALVA](../../packages/brand/talva-lockup-inverse.svg) | Network and ecosystem |
| Talva Wallet | [wallet](../../packages/brand/wallet.svg) | [Wallet](../../packages/brand/wallet-lockup-inverse.svg) | Pocket with a recessed clasp |
| TalvaScan | [scan](../../packages/brand/scan.svg) | [Scan](../../packages/brand/scan-lockup-inverse.svg) | Framed network mark |
| Talva Pay | [pay](../../packages/brand/pay.svg) | [Pay](../../packages/brand/pay-lockup-inverse.svg) | Forward transfer |
| Talva Owner Console | [owner](../../packages/brand/owner.svg) | [Console](../../packages/brand/owner-lockup-inverse.svg) | Shield with the network mark |
| Talva (TLV) | [coin](../../packages/brand/coin.svg) | [TLV](../../packages/brand/coin-lockup-inverse.svg) | Orange disk with white stripes |

Use **Talva Network** for the network, **Talva (TLV)** for the coin and
**Neuronix LTD** for the company. Write **Talva Wallet Extension** in browser
listings and use the Wallet symbol. Keep development network labels visible
independently of the artwork. A logo cannot verify authorization, balances,
finality or domain authenticity.

## Color and contrast

| Color | Hex | Use |
| --- | --- | --- |
| Talva orange | `#FF7300` | Product symbols, coin disk and launcher background |
| Black | `#000000` | Lettering on light surfaces |
| White | `#FFFFFF` | Lettering on dark surfaces and stripes on the coin and launcher |
| Ink | `#101010` | Button labels on orange and the background in dark mode |
| Text on white | `#AC4000` | Small orange labels and links in light mode |
| Text on ink | `#FF8A32` | Small orange labels and links in dark mode |

For large orange headlines on white, use `#EC6000`. The full-strength orange
is reserved for marks, fills and decorative strokes on that background.

Black text on Talva orange has a contrast ratio of 7.70 to 1. White on
orange has a ratio of 2.73 to 1. Reserve that pairing for the artwork.
For controls and labels, use the [interface tokens](../../packages/design-tokens/talva.css)
and keep readable labels alongside icons. Communicate status, authorization
and changes in value through words and signs as well as color.

## Placement

- Use `name-lockup.svg` on light surfaces and `name-lockup-inverse.svg` on dark surfaces. Only the lettering changes. The stand-alone `name.svg` and `name-inverse.svg` use the same artwork. Disable color inversion filters on these assets.
- Keep at least one stripe height clear around the network mark. Preserve its proportions, spacing and colors. Prefer 24 px or larger for product symbols.
- Provide meaningful alternative text for stand-alone linked signatures. Use an empty alt when the same name is already adjacent. Keep the artwork independent of interface copy. Use system UI fonts for English text and a monospace face for transaction IDs and addresses. No fonts are bundled.
- The [site favicon](../../apps/site/mark.svg) and [Wallet launcher](../../packages/brand/wallet-tile.svg) share a rounded orange square. The [16 px toolbar version](../../packages/brand/wallet-tile-16.svg) uses two-pixel white stripes with one orange pixel between them.

## Downloads

The transparent TLV PNGs contain the coin alone, without lettering. Choose
[32 px](../../packages/brand/tlv-32.png), [128 px](../../packages/brand/tlv-128.png)
or [512 px](../../packages/brand/tlv-512.png) to suit the destination.
For a presentation or a large illustration, use the [metallic TLV render](tlv-metal.png).
This 1254 × 1254 transparent PNG is a separate generated illustration. Keep
the flat coin for wallet balances, trading pairs and other small controls.

For one-color printing or engraving, use these files. The stripes in the
one-color disk are transparent and show the surface underneath.

| Artwork | Black | White |
| --- | --- | --- |
| Network | [Mark](../../packages/brand/talva-black.svg) | [Mark](../../packages/brand/talva-white.svg) |
| Network with name | [Signature](../../packages/brand/talva-lockup-black.svg) | [Signature](../../packages/brand/talva-lockup-white.svg) |
| TLV | [Disk](../../packages/brand/coin-black.svg) | [Disk](../../packages/brand/coin-white.svg) |

## Rebuild and verify

Edit the paths and colors in [draw.py](../../packages/brand/draw.py).
Run from the repository root with Python 3.9 or later. SVG generation uses
the standard library. The check uses Pillow and requires assertions enabled.

```sh
python3 packages/brand/draw.py
python3 packages/brand/check.py
```

The generator writes 34 SVGs with UTF-8 encoding and LF endings. The offline
check compares them with the generated source and verifies colors, theme
variants and one-color versions. It also checks the seven PNGs for dimensions,
transparent corners, silhouette and stripe separation.

To refresh the PNGs as well, install Python Playwright and its Chromium
runtime in the development environment. Then run the following commands.

```sh
python3 packages/brand/draw.py --png
python3 packages/brand/check.py
```

Chromium renders each SVG directly at its target size in an offline page.
The [Wallet PNGs](../../apps/wallet-extension/icons/) use the toolbar master
at 16 px and the regular tile at 32, 48 and 128 px. The coin PNGs use
`coin.svg`. Antialiasing may vary across Chromium releases.

After a change to the network mark or TalvaScan, follow the [site capture
instructions](../../apps/site/README.md#tests) and review the disconnected
explorer at 1280 × 870 in both themes before replacing the public previews.

Before external release, complete independent name and mark clearance, confirm licensing and review store artwork in context. These files do not imply trademark registration, store approval or public launch.
