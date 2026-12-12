#!/usr/bin/env python3
"""앱인토스 콘솔에 올릴 로고와 썸네일을 만든다. 새로 그리지 않고 게임의 그림과 글꼴만 쓴다.
    python3 toss/store/make_images.py
필요: Pillow, fonttools, brotli, 로고의 한자에는 Noto Serif CJK 글꼴(fonts-noto-cjk, tools/build_assets.py icons와 같음)
만드는 것(toss/store/out):
    logo-600.png            앱 로고 600x600, 모서리 각진 정사각형, 배경색 있음
    thumb-square-1000.png   정방형 썸네일 1000x1000
    thumb-wide-1932x828.png 가로형 썸네일 1932x828
"""
import io
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
OUT = os.path.join(HERE, "out")
INK = "#181d22"
SEAL = "#b5372c"
PAPER = "#f6e7dc"


def font(bold, size):
    name = "game-serif-bold" if bold else "game-serif"
    data = TTFont(os.path.join(ROOT, "www", "fonts", f"{name}.woff2"))
    data.flavor = None
    buf = io.BytesIO()
    data.save(buf)
    buf.seek(0)
    return ImageFont.truetype(buf, size)


def cover(image, size, focus_x=0.5, focus_y=0.5):
    """비율을 지키며 칸을 덮게 키운 뒤 초점이 가운데 오도록 자른다"""
    w, h = size
    scale = max(w / image.width, h / image.height)
    resized = image.resize((round(image.width * scale), round(image.height * scale)), Image.LANCZOS)
    left = min(max(round(resized.width * focus_x - w / 2), 0), resized.width - w)
    top = min(max(round(resized.height * focus_y - h / 2), 0), resized.height - h)
    return resized.crop((left, top, left + w, top + h))


def shade(size, stops, vertical=True):
    """위에서 아래(또는 왼쪽에서 오른쪽)로 어두워지는 막"""
    w, h = size
    layer = Image.new("RGBA", size)
    px = layer.load()
    span = h if vertical else w
    for i in range(span):
        t = i / (span - 1)
        alpha = 0
        for (a, va), (b, vb) in zip(stops, stops[1:]):
            if a <= t <= b:
                alpha = va + (vb - va) * (t - a) / (b - a)
        for j in range(w if vertical else h):
            if vertical:
                px[j, i] = (16, 20, 24, int(alpha))
            else:
                px[i, j] = (16, 20, 24, int(alpha))
    return layer


def text_with_glow(canvas_img, xy, text, fnt, fill=PAPER, anchor="mm", glow=10):
    glow_layer = Image.new("RGBA", canvas_img.size)
    ImageDraw.Draw(glow_layer).text(xy, text, font=fnt, fill=(0, 0, 0, 200), anchor=anchor)
    canvas_img.alpha_composite(glow_layer.filter(ImageFilter.GaussianBlur(glow)))
    ImageDraw.Draw(canvas_img).text(xy, text, font=fnt, fill=fill, anchor=anchor)


def underline(draw, center_x, y, width=96, height=6):
    draw.rectangle((center_x - width / 2, y, center_x + width / 2, y + height), fill=SEAL)


def logo():
    size = 600
    image = Image.new("RGB", (size, size), INK)
    draw = ImageDraw.Draw(image)
    side = int(size * 0.74)
    top = (size - side) // 2
    draw.rounded_rectangle((top, top, top + side, top + side), radius=side // 12, fill=SEAL)
    # 게임 글꼴에는 한글만 있으므로 앱 아이콘(tools/build_assets.py icons)과 같은 글꼴로 쓴다
    import sys
    sys.path.insert(0, os.path.join(ROOT, "tools"))
    from build_assets import TTC, font_index
    path = TTC.format("Bold")
    seal_font = ImageFont.truetype(path, int(side * 0.72), index=font_index(path))
    draw.text((size / 2, size / 2), "武", font=seal_font, fill=PAPER, anchor="mm")
    image.save(os.path.join(OUT, "logo-600.png"))


def thumb_square():
    art = Image.open(os.path.join(ROOT, "art", "배경", "천마봉.webp")).convert("RGB")
    image = cover(art, (1000, 1000), focus_x=0.42).convert("RGBA")
    image.alpha_composite(shade(image.size, [(0, 0), (0.45, 0), (0.75, 170), (1, 235)]))
    draw = ImageDraw.Draw(image)
    text_with_glow(image, (500, 760), "강호행", font(True, 170))
    underline(draw, 500, 860)
    text_with_glow(image, (500, 920), "십 년 뒤 겨울, 천마봉에서 누군가 기다린다", font(False, 40), glow=6)
    image.convert("RGB").save(os.path.join(OUT, "thumb-square-1000.png"))


def thumb_wide():
    art = Image.open(os.path.join(ROOT, "art", "배경", "천마봉.webp")).convert("RGB")
    image = cover(art, (1932, 828), focus_x=0.5, focus_y=0.4).convert("RGBA")
    image.alpha_composite(shade(image.size, [(0, 0), (0.45, 0), (0.7, 160), (1, 225)], vertical=False))
    draw = ImageDraw.Draw(image)
    cx = 1500
    text_with_glow(image, (cx, 360), "강호행", font(True, 190))
    underline(draw, cx, 470, width=110, height=7)
    text_with_glow(image, (cx, 540), "십 년 동안 무공을 닦아", font(False, 46), glow=6)
    text_with_glow(image, (cx, 605), "천마봉에 오르는 이야기", font(False, 46), glow=6)
    image.convert("RGB").save(os.path.join(OUT, "thumb-wide-1932x828.png"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    logo()
    thumb_square()
    thumb_wide()
    for name in sorted(os.listdir(OUT)):
        with Image.open(os.path.join(OUT, name)) as im:
            print(name, im.size)
