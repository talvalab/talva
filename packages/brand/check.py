"""Check brand sources and raster exports. Python 3 + Pillow, no network."""
import xml.etree.ElementTree as ET

from PIL import Image

from draw import BLACK, HERE, MARKS, ORANGE, STRIPES, WHITE, assets, icons

NS = '{http://www.w3.org/2000/svg}'
ORANGE_PIXEL = (255, 115, 0, 255)
WHITE_PIXEL = (255, 255, 255, 255)


def check_vector(path):
    root = ET.parse(path).getroot()
    assert root.tag == NS + 'svg' and root.findtext(NS + 'title'), path
    assert root.get('viewBox') == f"0 0 {root.get('width')} {root.get('height')}", path
    for node in root.iter():
        assert node.tag in {NS + tag for tag in ('svg', 'title', 'g', 'rect', 'path', 'circle')}, path
        for attr, value in node.attrib.items():
            assert attr in {'width', 'height', 'viewBox', 'role', 'fill', 'stroke', 'transform',
                            'd', 'rx', 'stroke-linejoin', 'stroke-linecap', 'stroke-width',
                            'fill-rule', 'cx', 'cy', 'r'}, (path, attr)
            if attr in ('fill', 'stroke') and value != 'none':
                assert value in (BLACK, WHITE, ORANGE), (path, value)
    return path.read_text(encoding='utf-8')


def check_icon(path, size, coin):
    with Image.open(path) as icon:
        assert icon.format == 'PNG' and icon.size == (size, size) and icon.mode == 'RGBA', path
        assert icon.getpixel((0, 0))[3] < 16, path
        # The circle and rounded tile have distinct silhouettes near the corners.
        assert (icon.getpixel((size // 10, size // 10))[3] < 128) == coin, path
        assert icon.getpixel((size // 2, size // 8)) == ORANGE_PIXEL, path
        if size == 16:
            rows = [icon.getpixel((7, y)) for y in range(3, 13)]
            assert rows == [ORANGE_PIXEL, WHITE_PIXEL, WHITE_PIXEL] * 3 + [ORANGE_PIXEL], path
        else:
            # Sample the interiors of all three stripes and the two orange gaps.
            rows = [icon.getpixel((size * 7 // 16, int(size * y))) for y in (.34, .43, .52, .62, .71)]
            assert rows == [WHITE_PIXEL, ORANGE_PIXEL] * 2 + [WHITE_PIXEL], path


def main():
    vectors = {}
    for path, source in assets():
        vectors[path] = check_vector(path)
        assert vectors[path] == source, f'Stale vector {path}. Run packages/brand/draw.py.'
    for key in MARKS:
        mark = vectors[HERE / f'{key}.svg']
        assert ORANGE in mark and mark == vectors[HERE / f'{key}-inverse.svg'], key
        if key in ('talva', 'coin', 'scan', 'owner'):
            assert STRIPES in mark, key
        light = vectors[HERE / f'{key}-lockup.svg']
        dark = vectors[HERE / f'{key}-lockup-inverse.svg']
        assert ORANGE in light and BLACK in light and dark == light.replace(BLACK, WHITE), key
    for stem in ('talva', 'talva-lockup', 'coin'):
        mono = vectors[HERE / f'{stem}-black.svg']
        assert BLACK in mono and ORANGE not in mono and WHITE not in mono, stem
        assert vectors[HERE / f'{stem}-white.svg'] == mono.replace(BLACK, WHITE), stem
    assert len(vectors) == 34, 'Missing expected brand assets'
    for source, path, size in icons():
        check_icon(path, size, source.name == 'coin.svg')
    print('PASS: 34 SVGs, 4 Wallet PNGs and 3 TLV PNGs')


if __name__ == '__main__':
    main()
