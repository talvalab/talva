"""Generate TALVA SVGs. Add --png to render the icons with Chromium."""
import argparse
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ORANGE, BLACK, WHITE = '#FF7300', '#000000', '#FFFFFF'
STRIPES = 'M14 10H56L47 20H5Z M12 25H45L36 35H3Z M11 40H35L26 50H2Z'
INSET = 'translate(9 9) scale(.75)'
BADGE = f'<path fill="{WHITE}" transform="{INSET}" d="{STRIPES}"/>'
COIN = f'<circle cx="30" cy="30" r="30"/>{BADGE}'
TILE = f'<rect width="60" height="60" rx="13" fill="{ORANGE}"/>{BADGE}'
MARKS = {
    'talva': ('TALVA', f'<path d="{STRIPES}"/>'),
    'wallet': ('Talva Wallet',
               '<path d="M6 15L40 5V12L22 17H54V26H38A10 10 0 0 0 38 46H54V53H12Q6 53 6 47Z"/>'
               '<path d="M54 31H38A5 5 0 0 0 38 41H54Z"/>'),
    'scan': ('TalvaScan',
             '<path d="M6 24V6H24V12H12V24ZM36 6H54V24H48V12H36ZM6 36H12V48H24V54H6ZM48 36H54V54H36V48H48Z"/>'
             f'<path transform="translate(16 15) scale(.5)" d="{STRIPES}"/>'),
    'pay': ('Talva Pay', '<path d="M6 17H30V6L55 30L30 54V43H6L14 34H34L39 30L34 26H14Z"/>'),
    'owner': ('Talva Owner Console',
              '<path fill-rule="evenodd" d="M6 12L30 4L54 12V28Q54 44 30 56Q6 44 6 28Z M14 18V28Q14 39 30 47Q46 39 46 28V18L30 12Z"/>'
              f'<path transform="translate(19 16) scale(.4)" d="{STRIPES}"/>'),
    'coin': ('Talva (TLV)', COIN),
}
# Custom filled capitals, 24 units high. The negative space between VA is
# narrower than the space between upright letters to balance the diagonals.
CAPS = {
    'T': 'M0 5L5 0H28L23 5H16.5V24H11V5Z',
    'A': 'M0 24L10.5 0H16.5L27 24H21L19 19H8L6 24Z M10 14.5H17L13.5 5.75Z',
    'L': 'M0 0H5.5V19H21V24H0Z',
    'V': 'M0 0H6L13.5 18L21 0H27L16.5 24H10.5Z',
}
WORDMARK = [('T', 0), ('A', 21), ('L', 52), ('V', 68), ('A', 88)]
TICKER = [('T', 0), ('L', 30), ('V', 46)]

# Lighter lettering for product names. (advance, centerline)
TYPE = {
    'N': (16, 'M0 20V0H1L15 20H16V0'),
    'E': (14, 'M14 0H0V20H14M0 10H12'),
    'R': (15, 'M0 20V0H9A5.5 5.5 0 0 1 9 11H0M9 12L15 20'),
    'O': (19, 'M9.5 0C22 0 22 20 9.5 20S-3 0 9.5 0Z'),
    'W': (24, 'M0 0L5 20H6L12 1L18 20H19L24 0'),
    'A': (18, 'M0 20L8.5 0H9.5L18 20M4 13H14'),
    'L': (13, 'M0 0V20H13'),
    'T': (16, 'M0 0H16M8 0V20'),
    'S': (15, 'M14 3Q12 0 7 0C-2 0 -3 9 7 10S17 20 7 20Q2 20 0 17'),
    'C': (17, 'M16 3C11 -3 0 -1 0 10S11 23 16 17'),
    'P': (15, 'M0 20V0H9A6 6 0 0 1 9 12H0'),
    'Y': (16, 'M0 0L8 11L16 0M8 11V20'),
}


def symbol(key, color=ORANGE):
    return f'<g fill="{color}">{MARKS[key][1]}</g>'


def lockup(key, ink, color=ORANGE):
    name = MARKS[key][0]
    letters = TICKER if key == 'coin' else WORDMARK
    # Leave space beside the disk, which reaches the edge of the artboard.
    origin = 69 if key == 'coin' else 62
    caps = ''.join(f'<path transform="translate({origin + offset} 18)" d="{CAPS[ch]}"/>'
                   for ch, offset in letters)
    # Both signatures end in a 27-unit wide character.
    x = origin + letters[-1][1] + 27 + 8
    group = f'{symbol(key, color)}<g fill="{ink}" fill-rule="evenodd">{caps}</g>'
    if key in ('talva', 'coin'):
        return x, group
    lettering = ''
    for ch in name.upper().removeprefix('TALVA'):
        if ch == ' ':
            x += 7
            continue
        advance, line = TYPE[ch]
        lettering += f'<path transform="translate({x} 20)" d="{line}"/>'
        x += advance + 8
    return x, (f'{group}<g fill="none" stroke="{ink}" stroke-width="2.4" '
               f'stroke-linejoin="round" stroke-linecap="square">{lettering}</g>')


def svg(name, width, height, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
            f'viewBox="0 0 {width} {height}" role="img"><title>{name}</title>{body}</svg>\n')


def board():
    content = f'<rect width="960" height="680" fill="{WHITE}"/><rect width="960" height="300" fill="{BLACK}"/>'
    content += f'<g transform="translate(48 72) scale(2.6)">{lockup("talva", WHITE)[1]}</g>'
    content += f'<g transform="translate(693 45) scale(3.5)">{symbol("coin")}</g>'
    for i, key in enumerate(MARKS):
        x, y = 48 + i % 2 * 450, 341 + i // 2 * 110
        content += f'<g transform="translate({x} {y}) scale(.78)">{lockup(key, BLACK)[1]}</g>'
    return svg('TALVA / Identity system', 960, 680, content)


def assets():
    """Yield every generated file so builds and offline drift checks agree."""
    for key, (name, _) in MARKS.items():
        for suffix, ink in [('', BLACK), ('-inverse', WHITE)]:
            yield HERE / f'{key}{suffix}.svg', svg(name, 60, 60, symbol(key))
            width, group = lockup(key, ink)
            yield HERE / f'{key}-lockup{suffix}.svg', svg(name, width, 60, group)
    for suffix, ink in [('black', BLACK), ('white', WHITE)]:
        yield HERE / f'talva-{suffix}.svg', svg('TALVA', 60, 60, symbol('talva', ink))
        width, group = lockup('talva', ink, ink)
        yield HERE / f'talva-lockup-{suffix}.svg', svg('TALVA', width, 60, group)
        # A disk in the inset coordinate system. The stripes expose the substrate.
        disk = 'M-12 28A40 40 0 1 0 68 28A40 40 0 1 0 -12 28Z'
        cutout = f'<path fill="{ink}" fill-rule="evenodd" transform="{INSET}" d="{disk} {STRIPES}"/>'
        yield HERE / f'coin-{suffix}.svg', svg('Talva (TLV)', 60, 60, cutout)
    yield ROOT / 'docs/brand/identity.svg', board()
    yield ROOT / 'apps/site/mark.svg', svg('TALVA', 60, 60, TILE)
    yield HERE / 'wallet-tile.svg', svg('Talva Wallet Extension', 60, 60, TILE)
    # Two-pixel strokes with one clear pixel between them at toolbar size.
    tiny = (f'<rect width="16" height="16" rx="3.5" fill="{ORANGE}"/>'
            f'<path fill="{WHITE}" d="M5 4H14L12 6H3Z M5 7H12L10 9H3Z M5 10H10L8 12H3Z"/>')
    yield HERE / 'wallet-tile-16.svg', svg('Talva Wallet Extension', 16, 16, tiny)


def icons():
    for size in (16, 32, 48, 128):
        tile = 'wallet-tile-16.svg' if size == 16 else 'wallet-tile.svg'
        yield HERE / tile, ROOT / f'apps/wallet-extension/icons/{size}.png', size
    for size in (32, 128, 512):
        yield HERE / 'coin.svg', HERE / f'tlv-{size}.png', size


def render_icons():
    """Use the browser's native SVG renderer at each target size, offline."""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(device_scale_factor=1, offline=True)
        for source, target, size in icons():
            page.set_viewport_size({'width': size, 'height': size})
            css = '<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>'
            page.set_content(css + source.read_text(encoding='utf-8'))
            page.screenshot(path=target, omit_background=True)
        browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--png', action='store_true', help='Also regenerate wallet and coin PNGs')
    args = parser.parse_args()
    for path, source in assets():
        path.write_bytes(source.encode('utf-8'))
    if args.png:
        render_icons()
