#!/usr/bin/env python3
"""안드로이드 앱의 아이콘과 첫 화면, 구글 플레이에 올릴 그림을 만든다. 새로 그리지 않고 게임의 그림과 글꼴만 쓴다.
    python3 play/store/make_assets.py
필요: Pillow, fonttools, brotli, Noto Serif CJK 글꼴(fonts-noto-cjk, tools/build_assets.py icons와 같음)
만드는 것:
    play/android/app/src/main/res/mipmap-*/   앱 아이콘(네모, 둥근 것, 적응형 앞면)
    play/android/app/src/main/res/drawable*/  첫 화면(splash.png)
    play/store/out/icon-512.png               플레이 앱 아이콘 512x512
    play/store/out/feature-1024x500.png       플레이 그래픽 이미지 1024x500
    play/store/out/listing-*.png              설명을 단 휴대전화 스크린샷 1080x1920
설명을 단 스크린샷은 게임 화면(preview-*.png)이 있어야 만든다. 화면은 node toss/store/shots.mjs play로 먼저 찍는다.
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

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


# 스토어 첫 줄에 보이는 스크린샷에 붙일 설명. (게임 화면 파일, 큰 글, 작은 글)
CAPTIONS = [
    ("preview-1-title.png", "한 무인의 십 년", "광고도 결제도 없는 무협 이야기"),
    ("preview-3-event.png", "달마다 고르는 강호", "고른 길에 따라 사람과 결말이 달라진다"),
    ("preview-4-battle.png", "합마다 고르는 싸움", "무공과 비기, 도구로 맞선다"),
    ("preview-2-setup.png", "누구로 시작할까", "출신마다 다른 사연과 무공"),
    ("preview-5-status.png", "기량을 닦아 경지를 넘는다", "일류에서 시작해 현경으로"),
]


def listing_shots():
    art = Image.open(os.path.join(ROOT, "art", "배경", "천마봉.webp")).convert("RGB")
    back = cover(art, (1080, 1920), focus_x=0.45).filter(ImageFilter.GaussianBlur(18)).convert("RGBA")
    back.alpha_composite(Image.new("RGBA", back.size, (16, 20, 24, 150)))
    for index, (name, title, line) in enumerate(CAPTIONS, 1):
        path = os.path.join(OUT, name)
        if not os.path.exists(path):
            print("화면이 없어 건너뜀:", name)
            continue
        image = back.copy()
        draw = ImageDraw.Draw(image)
        text_with_glow(image, (540, 175), title, font(True, 76), glow=8)
        underline(draw, 540, 245, width=84, height=6)
        text_with_glow(image, (540, 305), line, font(False, 42), glow=6)
        shot = Image.open(path).convert("RGB")
        height = 1460
        width = round(shot.width * height / shot.height)
        shot = shot.resize((width, height), Image.LANCZOS)
        left, top = (1080 - width) // 2, 400
        shadow = Image.new("RGBA", image.size)
        ImageDraw.Draw(shadow).rounded_rectangle((left, top + 12, left + width, top + height + 12), radius=40, fill=(0, 0, 0, 170))
        image.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(22)))
        mask = Image.new("L", shot.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, width - 1, height - 1), radius=36, fill=255)
        image.paste(shot, (left, top), mask)
        ImageDraw.Draw(image).rounded_rectangle((left, top, left + width - 1, top + height - 1), radius=36, outline=(90, 98, 106, 255), width=2)
        image.convert("RGB").save(os.path.join(OUT, f"listing-{index}.png"))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    launcher_icons()
    splash_images()
    play_icon()
    feature_graphic()
    listing_shots()
    for name in sorted(os.listdir(OUT)):
        with Image.open(os.path.join(OUT, name)) as im:
            print(name, im.size)
