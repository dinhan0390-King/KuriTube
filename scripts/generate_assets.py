"""Generate KuriTube Android launcher icons and Android TV Leanback banners."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android" / "app" / "src" / "main" / "res"

MIPMAP_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

FG_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\calibrib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def draw_play_badge(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    # Warm coral rounded TV badge
    left = cx - r
    top = cy - r * 0.78
    right = cx + r
    bottom = cy + r * 0.78
    radius = r * 0.42
    draw.rounded_rectangle(
        [left, top, right, bottom],
        radius=radius,
        fill=(255, 102, 68, 255),
    )
    # Soft top highlight
    draw.rounded_rectangle(
        [left + r * 0.08, top + r * 0.08, right - r * 0.08, top + r * 0.36],
        radius=radius * 0.6,
        fill=(255, 146, 114, 110),
    )
    # White play triangle
    tri_r = r * 0.38
    offset_x = r * 0.06
    points = [
        (cx - tri_r * 0.62 + offset_x, cy - tri_r * 0.78),
        (cx - tri_r * 0.62 + offset_x, cy + tri_r * 0.78),
        (cx + tri_r * 0.92 + offset_x, cy),
    ]
    draw.polygon(points, fill=(255, 253, 248, 255))

    # Golden sparkle star (top-right)
    sx = right - r * 0.14
    sy = top + r * 0.12
    sr = r * 0.24
    star = []
    for i in range(8):
        ang_rad = (i * 45) * 3.14159265 / 180.0
        dist = sr if i % 2 == 0 else sr * 0.38
        import math

        star.append((sx + math.cos(ang_rad) * dist, sy + math.sin(ang_rad) * dist))
    draw.polygon(star, fill=(255, 214, 64, 255))


def make_launcher_icon(size: int, round_mask: bool = False) -> Image.Image:
    scale = 4
    big = size * scale
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Warm cream background
    bg_color = (244, 238, 226, 255)
    if round_mask:
        draw.ellipse([0, 0, big - 1, big - 1], fill=bg_color)
    else:
        draw.rounded_rectangle(
            [0, 0, big - 1, big - 1],
            radius=int(big * 0.22),
            fill=bg_color,
        )

    # Subtle golden ring border
    border_w = max(2, int(big * 0.035))
    if round_mask:
        draw.ellipse(
            [border_w, border_w, big - border_w, big - border_w],
            outline=(255, 212, 59, 180),
            width=border_w,
        )
    else:
        draw.rounded_rectangle(
            [border_w, border_w, big - border_w, big - border_w],
            radius=int(big * 0.20),
            outline=(255, 212, 59, 160),
            width=border_w,
        )

    draw_play_badge(draw, big / 2, big / 2, big * 0.33)
    return img.resize((size, size), Image.Resampling.LANCZOS)


def make_foreground_icon(size: int) -> Image.Image:
    scale = 2
    big = size * scale
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw_play_badge(draw, big / 2, big / 2, big * 0.26)
    return img.resize((size, size), Image.Resampling.LANCZOS)


def make_banner(width: int, height: int) -> Image.Image:
    scale = 2
    bw, bh = width * scale, height * scale
    img = Image.new("RGBA", (bw, bh), (242, 234, 220, 255))
    draw = ImageDraw.Draw(img)

    # Diagonal warm gradient strips
    for y in range(bh):
        t = y / max(1, bh - 1)
        r = int(248 - t * 20)
        g = int(240 - t * 26)
        b = int(226 - t * 34)
        draw.line([(0, y), (bw, y)], fill=(r, g, b, 255))

    # Decorative soft coral & gold blobs
    draw.ellipse(
        [-int(bw * 0.12), -int(bh * 0.4), int(bw * 0.36), int(bh * 0.72)],
        fill=(255, 212, 59, 60),
    )
    draw.ellipse(
        [int(bw * 0.68), int(bh * 0.35), int(bw * 1.12), int(bh * 1.45)],
        fill=(255, 107, 74, 48),
    )

    # Play emblem on left
    badge_r = bh * 0.27
    draw_play_badge(draw, bw * 0.26, bh * 0.5, badge_r)

    # Crisp KuriTube wordmark
    font_main = load_font(int(bh * 0.30))
    font_sub = load_font(int(bh * 0.115))
    text_x = int(bw * 0.42)
    draw.text((text_x, int(bh * 0.29)), "KuriTube", fill=(44, 40, 34, 255), font=font_main)
    draw.text(
        (text_x + 2, int(bh * 0.63)),
        "Video an toàn cho bé",
        fill=(111, 102, 89, 255),
        font=font_sub,
    )

    return img.resize((width, height), Image.Resampling.LANCZOS)


def main() -> None:
    for folder, size in MIPMAP_SIZES.items():
        target_dir = RES / folder
        target_dir.mkdir(parents=True, exist_ok=True)
        make_launcher_icon(size, round_mask=False).save(target_dir / "ic_launcher.png")
        make_launcher_icon(size, round_mask=True).save(target_dir / "ic_launcher_round.png")

    for folder, size in FG_SIZES.items():
        target_dir = RES / folder
        target_dir.mkdir(parents=True, exist_ok=True)
        make_foreground_icon(size).save(target_dir / "ic_launcher_foreground.png")

    drawable_dir = RES / "drawable"
    drawable_dir.mkdir(parents=True, exist_ok=True)
    make_banner(320, 180).save(drawable_dir / "tv_banner.png")

    drawable_xhdpi = RES / "drawable-xhdpi"
    drawable_xhdpi.mkdir(parents=True, exist_ok=True)
    make_banner(640, 360).save(drawable_xhdpi / "tv_banner.png")

    # Warm adaptive icon background color resource
    values_dir = RES / "values"
    values_dir.mkdir(parents=True, exist_ok=True)
    bg_xml = values_dir / "ic_launcher_background.xml"
    bg_xml.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        '    <color name="ic_launcher_background">#F4EEE2</color>\n'
        "</resources>\n",
        encoding="utf-8",
    )

    print("Generated KuriTube icons and TV banners successfully.")


if __name__ == "__main__":
    main()
