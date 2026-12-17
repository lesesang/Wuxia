#!/usr/bin/env python3
"""안드로이드 앱의 아이콘과 첫 화면, 구글 플레이에 올릴 그림을 만든다. 새로 그리지 않고 게임의 그림과 글꼴만 쓴다.
    python3 play/store/make_assets.py
필요: Pillow, fonttools, brotli, Noto Serif CJK 글꼴(fonts-noto-cjk, tools/build_assets.py icons와 같음)
만드는 것:
    play/android/app/src/main/res/mipmap-*/   앱 아이콘(네모, 둥근 것, 적응형 앞면)
    play/android/app/src/main/res/drawable*/  첫 화면(splash.png)
    play/store/out/icon-512.png               플레이 앱 아이콘 512x512
    play/store/out/feature-1024x500.png       플레이 그래픽 이미지 1024x500
미리 보기 화면은 node play/store/shots.mjs로 찍는다.
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
RES = os.path.join(ROOT, "play", "android", "app", "src", "main", "res")
OUT = os.path.join(HERE, "out")
sys.path.insert(0, os.path.join(ROOT, "tools"))
sys.path.insert(0, os.path.join(ROOT, "toss", "store"))
from build_assets import TTC, font_index  # noqa: E402
from make_images import INK, PAPER, SEAL, cover, font, shade, text_with_glow, underline  # noqa: E402

DENSITY = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def seal_font(size):
    path = TTC.format("Bold")
    return ImageFont.truetype(path, size, index=font_index(path))


def draw_seal(image, center, side, round_box=True):
    """붉은 인장 안에 武 한 글자"""
    draw = ImageDraw.Draw(image)
    x, y = center
    box = (x - side / 2, y - side / 2, x + side / 2, y + side / 2)
    if round_box:
        draw.rounded_rectangle(box, radius=side / 12, fill=SEAL)
    else:
        draw.rectangle(box, fill=SEAL)
    draw.text((x, y), "武", font=seal_font(int(side * 0.72)), fill=PAPER, anchor="mm")


def launcher_icons():
    for name, scale in DENSITY.items():
        folder = os.path.join(RES, f"mipmap-{name}")
        size = round(48 * scale)
        square = Image.new("RGBA", (size * 4, size * 4), INK)
        draw_seal(square, (size * 2, size * 2), size * 4 * 0.74)
        square.resize((size, size), Image.LANCZOS).save(os.path.join(folder, "ic_launcher.png"))

        big = size * 4
        mask = Image.new("L", (big, big), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, big - 1, big - 1), fill=255)
        disc = Image.new("RGBA", (big, big), INK)
        draw_seal(disc, (big / 2, big / 2), big * 0.6)
        round_icon = Image.new("RGBA", (big, big), (0, 0, 0, 0))
        round_icon.paste(disc, (0, 0), mask)
        round_icon.resize((size, size), Image.LANCZOS).save(os.path.join(folder, "ic_launcher_round.png"))

        # 적응형 아이콘은 108dp 칸 가운데 66dp만 늘 보이므로 인장을 그 안에 둔다
        fg = round(108 * scale)
        layer = Image.new("RGBA", (fg * 4, fg * 4), (0, 0, 0, 0))
        draw_seal(layer, (fg * 2, fg * 2), fg * 4 * 58 / 108)
        layer.resize((fg, fg), Image.LANCZOS).save(os.path.join(folder, "ic_launcher_foreground.png"))


def splash_images():
    for root, _, files in os.walk(RES):
        if "splash.png" not in files:
            continue
        path = os.path.join(root, "splash.png")
        with Image.open(path) as old:
            size = old.size
        image = Image.new("RGB", size, INK)
        draw_seal(image, (size[0] / 2, size[1] / 2), min(size) * 0.26)
        image.save(path)


def play_icon():
    image = Image.new("RGB", (512, 512), INK)
    draw_seal(image, (256, 256), 512 * 0.74)
    image.save(os.path.join(OUT, "icon-512.png"))


def feature_graphic():
    art = Image.open(os.path.join(ROOT, "art", "배경", "천마봉.webp")).convert("RGB")
    image = cover(art, (1024, 500), focus_x=0.5, focus_y=0.4).convert("RGBA")
    image.alpha_composite(shade(image.size, [(0, 0), (0.4, 0), (0.68, 165), (1, 230)], vertical=False))
    draw = ImageDraw.Draw(image)
    cx = 790
    text_with_glow(image, (cx, 205), "강호행", font(True, 108))
    underline(draw, cx, 268, width=70, height=5)
    text_with_glow(image, (cx, 312), "십 년 동안 무공을 닦아", font(False, 28), glow=5)
    text_with_glow(image, (cx, 352), "천마봉에 오르는 이야기", font(False, 28), glow=5)
    image.convert("RGB").save(os.path.join(OUT, "feature-1024x500.png"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    launcher_icons()
    splash_images()
    play_icon()
    feature_graphic()
    for name in sorted(os.listdir(OUT)):
        with Image.open(os.path.join(OUT, name)) as im:
            print(name, im.size)
