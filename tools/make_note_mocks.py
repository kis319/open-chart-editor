"""ノーツ画像のモック（仮素材）を作る。Pillow が必要。

使い方:
    python tools/make_note_mocks.py            # design/note-mocks/<案>/ に3枚ずつ作り、一覧画像も作る
    python tools/make_note_mocks.py --install  # 4案すべてを public/assets/skins/<名前>/ へ写す（エディタのスキンになる）

作るもの（エディタとテストプレイが読む3枚）:
    tap.png        タップ       256x64
    long_head.png  ロングの頭   256x64
    long_body.png  ロングの帯   224x448（縦に繰り返して並べるので、上下がつながる絵にする）
"""
from __future__ import annotations

import argparse
import shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
MOCK_DIR = ROOT / "design" / "note-mocks"
SKIN_DIR = ROOT / "public" / "assets" / "skins"
SS = 4  # 縮小前の拡大率（輪郭をなめらかにする）

HEAD_SIZE = (256, 64)
BODY_SIZE = (224, 448)


def rgba(hex_color: str, alpha: int = 255) -> tuple[int, int, int, int]:
    hex_color = hex_color.lstrip("#")
    return tuple(int(hex_color[i:i + 2], 16) for i in (0, 2, 4)) + (alpha,)


def mix(a: tuple, b: tuple, t: float) -> tuple:
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(4))


def vertical_gradient(size: tuple[int, int], top: tuple, bottom: tuple) -> Image.Image:
    w, h = size
    img = Image.new("RGBA", size)
    px = img.load()
    for y in range(h):
        c = mix(top, bottom, y / max(1, h - 1))
        for x in range(w):
            px[x, y] = c
    return img


def horizontal_profile(size: tuple[int, int], colors: list[tuple[float, tuple]]) -> Image.Image:
    """横方向だけに色が変わる絵（縦に繰り返してもつなぎ目が出ない）。"""
    w, h = size
    row = Image.new("RGBA", (w, 1))
    px = row.load()
    for x in range(w):
        t = x / max(1, w - 1)
        for (t0, c0), (t1, c1) in zip(colors, colors[1:]):
            if t0 <= t <= t1:
                px[x, 0] = mix(c0, c1, (t - t0) / max(1e-9, t1 - t0))
                break
    return row.resize((w, h), Image.NEAREST)


def rounded_mask(size: tuple[int, int], radius: int, inset: int = 0) -> Image.Image:
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((inset, inset, size[0] - 1 - inset, size[1] - 1 - inset), radius=radius, fill=255)
    return mask


def finish(big: Image.Image, size: tuple[int, int]) -> Image.Image:
    return big.resize(size, Image.LANCZOS)


# ---- 案ごとの描き方 -------------------------------------------------------

def head_neon(color: str, size=HEAD_SIZE) -> Image.Image:
    """A ネオン：光る縁取りの角丸バーと中央の白い線。"""
    w, h = size[0] * SS, size[1] * SS
    base = rgba(color)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(glow).rounded_rectangle((6 * SS, 8 * SS, w - 6 * SS, h - 8 * SS), radius=18 * SS, fill=rgba(color, 200))
    glow = glow.filter(ImageFilter.GaussianBlur(5 * SS))
    img.alpha_composite(glow)
    body = vertical_gradient((w, h), mix(base, (255, 255, 255, 255), 0.35), mix(base, (0, 0, 0, 255), 0.25))
    img.paste(body, (0, 0), rounded_mask((w, h), 16 * SS, 10 * SS))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((10 * SS, 10 * SS, w - 10 * SS, h - 10 * SS), radius=16 * SS, outline=(255, 255, 255, 230), width=3 * SS)
    d.rounded_rectangle((40 * SS, h // 2 - 3 * SS, w - 40 * SS, h // 2 + 3 * SS), radius=3 * SS, fill=(255, 255, 255, 240))
    return finish(img, size)


def body_neon(color: str) -> Image.Image:
    base = rgba(color)
    return horizontal_profile(BODY_SIZE, [
        (0.0, rgba(color, 0)), (0.06, rgba(color, 180)), (0.12, mix(base, (255, 255, 255, 255), 0.2)[:3] + (140,)),
        (0.5, rgba(color, 90)), (0.88, mix(base, (255, 255, 255, 255), 0.2)[:3] + (140,)), (0.94, rgba(color, 180)), (1.0, rgba(color, 0)),
    ])


def head_flat(color: str, size=HEAD_SIZE) -> Image.Image:
    """B フラット：単色のカプセル形と白い縁。"""
    w, h = size[0] * SS, size[1] * SS
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((4 * SS, 6 * SS, w - 4 * SS, h - 6 * SS), radius=(h - 12 * SS) // 2, fill=rgba(color), outline=(255, 255, 255, 255), width=4 * SS)
    d.rounded_rectangle((24 * SS, 14 * SS, w - 24 * SS, 22 * SS), radius=4 * SS, fill=(255, 255, 255, 90))
    return finish(img, size)


def body_flat(color: str) -> Image.Image:
    base = rgba(color)
    return horizontal_profile(BODY_SIZE, [
        (0.0, (255, 255, 255, 0)), (0.03, (255, 255, 255, 220)), (0.06, rgba(color, 170)),
        (0.94, rgba(color, 170)), (0.97, (255, 255, 255, 220)), (1.0, (255, 255, 255, 0)),
    ])


def head_glass(color: str, size=HEAD_SIZE) -> Image.Image:
    """C ガラス：上半分に光沢のある立体的なバー。"""
    w, h = size[0] * SS, size[1] * SS
    base = rgba(color)
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((8 * SS, 12 * SS, w - 8 * SS, h - 4 * SS), radius=12 * SS, fill=(0, 0, 0, 120))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(3 * SS)))
    body = vertical_gradient((w, h), mix(base, (255, 255, 255, 255), 0.15), mix(base, (0, 0, 0, 255), 0.45))
    img.paste(body, (0, 0), rounded_mask((w, h), 12 * SS, 6 * SS))
    shine = vertical_gradient((w, h), (255, 255, 255, 170), (255, 255, 255, 20))
    shine_mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(shine_mask).rounded_rectangle((12 * SS, 9 * SS, w - 12 * SS, h // 2), radius=9 * SS, fill=255)
    img.paste(shine, (0, 0), shine_mask)
    ImageDraw.Draw(img).rounded_rectangle((6 * SS, 6 * SS, w - 6 * SS, h - 6 * SS), radius=12 * SS, outline=mix(base, (255, 255, 255, 255), 0.6), width=2 * SS)
    return finish(img, size)


def body_glass(color: str) -> Image.Image:
    base = rgba(color)
    return horizontal_profile(BODY_SIZE, [
        (0.0, rgba(color, 0)), (0.05, mix(base, (0, 0, 0, 255), 0.3)[:3] + (200,)), (0.25, mix(base, (255, 255, 255, 255), 0.45)[:3] + (190,)),
        (0.45, rgba(color, 150)), (0.95, mix(base, (0, 0, 0, 255), 0.3)[:3] + (200,)), (1.0, rgba(color, 0)),
    ])


def head_outline(color: str, size=HEAD_SIZE) -> Image.Image:
    """D アウトライン：暗い地に明るい縁と中央のひし形。"""
    w, h = size[0] * SS, size[1] * SS
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((6 * SS, 8 * SS, w - 6 * SS, h - 8 * SS), radius=6 * SS, fill=(18, 20, 28, 235), outline=rgba(color), width=5 * SS)
    cx, cy, r = w // 2, h // 2, 13 * SS
    d.polygon([(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)], fill=rgba(color))
    for sx in (-1, 1):
        d.line((cx + sx * 26 * SS, cy, cx + sx * (w // 2 - 30 * SS), cy), fill=rgba(color, 200), width=3 * SS)
    return finish(img, size)


def body_outline(color: str) -> Image.Image:
    return horizontal_profile(BODY_SIZE, [
        (0.0, rgba(color, 0)), (0.02, rgba(color, 255)), (0.06, rgba(color, 255)), (0.07, (18, 20, 28, 170)),
        (0.47, (18, 20, 28, 170)), (0.48, rgba(color, 160)), (0.52, rgba(color, 160)), (0.53, (18, 20, 28, 170)),
        (0.93, (18, 20, 28, 170)), (0.94, rgba(color, 255)), (0.98, rgba(color, 255)), (1.0, rgba(color, 0)),
    ])


MOCKS = {
    "A-neon": dict(label="A ネオン", tap="#ff4f8b", long="#45d6a7", head=head_neon, body=body_neon),
    "B-flat": dict(label="B フラット", tap="#ff8a3d", long="#3db8ff", head=head_flat, body=body_flat),
    "C-glass": dict(label="C ガラス", tap="#e04fff", long="#4f7dff", head=head_glass, body=body_glass),
    "D-outline": dict(label="D アウトライン", tap="#ffd23f", long="#3fffd2", head=head_outline, body=body_outline),
}


def build(name: str, spec: dict) -> Path:
    out = MOCK_DIR / name
    out.mkdir(parents=True, exist_ok=True)
    spec["head"](spec["tap"]).save(out / "tap.png")
    spec["head"](spec["long"]).save(out / "long_head.png")
    spec["body"](spec["long"]).save(out / "long_body.png")
    return out


def lane_preview(folder: Path) -> Image.Image:
    """エディタに近い縮尺（ノーツ幅 56px）で、5レーンに置いたときの見え方を描く。"""
    lane_w, lanes, height = 64, 5, 300
    img = Image.new("RGBA", (lane_w * lanes, height), (14, 16, 24, 255))
    d = ImageDraw.Draw(img)
    for i in range(1, lanes):
        d.line((i * lane_w, 0, i * lane_w, height), fill=(40, 44, 60, 255), width=1)
    for y in range(0, height, 50):
        d.line((0, y, lane_w * lanes, y), fill=(32, 36, 50, 255), width=1)
    tap = Image.open(folder / "tap.png")
    head = Image.open(folder / "long_head.png")
    body = Image.open(folder / "long_body.png")
    nw = 56
    def put(im: Image.Image, lane: int, y: int) -> None:
        h = round(nw * im.height / im.width)
        img.alpha_composite(im.resize((nw, h), Image.LANCZOS), (lane * lane_w + (lane_w - nw) // 2, y - h // 2))
    bw = 40
    tile_h = round(bw * body.height / body.width)
    tile = body.resize((bw, tile_h), Image.LANCZOS)
    top, bottom = 60, 240
    strip = Image.new("RGBA", (bw, bottom - top), (0, 0, 0, 0))
    for y in range(0, bottom - top, tile_h):
        strip.alpha_composite(tile, (0, y))
    img.alpha_composite(strip, (3 * lane_w + (lane_w - bw) // 2, top))
    put(head, 3, bottom)
    put(head, 3, top)
    for lane, y in [(0, 260), (1, 210), (2, 160), (4, 110), (0, 60), (2, 260)]:
        put(tap, lane, y)
    return img


def contact_sheet() -> Path:
    from PIL import ImageFont
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/meiryo.ttc", 20)
    except OSError:
        font = ImageFont.load_default()
    cells = []
    for name, spec in MOCKS.items():
        cells.append((spec["label"], lane_preview(MOCK_DIR / name)))
    pad, title_h = 24, 36
    cw, ch = cells[0][1].size
    sheet = Image.new("RGBA", (pad + len(cells) * (cw + pad), title_h + ch + pad * 2), (245, 245, 248, 255))
    d = ImageDraw.Draw(sheet)
    for i, (label, cell) in enumerate(cells):
        x = pad + i * (cw + pad)
        d.text((x, pad - 6), label, fill=(30, 30, 40, 255), font=font)
        sheet.alpha_composite(cell, (x, pad + title_h - 6))
    path = MOCK_DIR / "preview.png"
    sheet.convert("RGB").save(path)
    return path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--install", action="store_true", help="4案すべてを public/assets/skins へ写す")
    args = parser.parse_args()
    for name, spec in MOCKS.items():
        build(name, spec)
    print(contact_sheet())
    if args.install:
        for name in MOCKS:
            skin = name.split("-", 1)[1]  # "A-neon" -> "neon"
            (SKIN_DIR / skin).mkdir(parents=True, exist_ok=True)
            for file in ("tap.png", "long_head.png", "long_body.png"):
                shutil.copyfile(MOCK_DIR / name / file, SKIN_DIR / skin / file)
            print(f"installed {skin}")

if __name__ == "__main__":
    main()
