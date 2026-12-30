"""Generate KuriTube Android launcher icons, TV banners, and in-app logo from the kid portrait."""

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SRC_PHOTO = ROOT / "assets" / "kuri-logo-source.png"
RES = ROOT / "android" / "app" / "src" / "main" / "res"
PUBLIC_DIR = ROOT / "public"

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


def load_portrait_square(size: int) -> Image.Image:
    """Crop the high-res 741x679 portrait cleanly around hair, face, smile, and collar."""
    raw = Image.open(SRC_PHOTO).convert("RGBA")
    w, h = raw.size
    side = min(w, h, 580)
    left = max(0, min(w - side, int(w * 0.515 - side / 2)))
    top = 0
    cropped = raw.crop((left, top, left + side, top + side))
    resized = cropped.resize((size, size), Image.Resampling.LANCZOS)
    return resized.filter(ImageFilter.UnsharpMask(radius=1.0, percent=60, threshold=2))


def draw_sparkle(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, color) -> None:
    pts = []
    for i in range(8):
        ang = math.radians(i * 45)
        dist = r if i % 2 == 0 else r * 0.34
        pts.append((cx + math.cos(ang) * dist, cy + math.sin(ang) * dist))
    draw.polygon(pts, fill=color)


def draw_corner_play_badge(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    """Crisp white-ringed coral Play pill badge."""
    ring_w = r * 0.24
    # Subtle drop shadow
    draw.ellipse(
        [cx - r - ring_w, cy - r - ring_w + r * 0.14, cx + r + ring_w, cy + r + ring_w + r * 0.14],
        fill=(44, 40, 34, 65),
    )
    # White outer ring
    draw.ellipse(
        [cx - r - ring_w, cy - r - ring_w, cx + r + ring_w, cy + r + ring_w],
        fill=(255, 253, 248, 255),
    )
    # Coral inner circle
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 92, 62, 255))
    # Centered white play triangle
    tri_r = r * 0.46
    ox = r * 0.08
    points = [
        (cx - tri_r * 0.62 + ox, cy - tri_r * 0.80),
        (cx - tri_r * 0.62 + ox, cy + tri_r * 0.80),
        (cx + tri_r * 0.94 + ox, cy),
    ]
    draw.polygon(points, fill=(255, 253, 248, 255))


def make_rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask


def make_circle_mask(size: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse([0, 0, size - 1, size - 1], fill=255)
    return mask


def make_launcher_icon(size: int, round_mask: bool = False) -> Image.Image:
    scale = 4
    big = size * scale
    portrait = load_portrait_square(big)

    canvas = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    mask = make_circle_mask(big) if round_mask else make_rounded_mask(big, int(big * 0.22))
    canvas.paste(portrait, (0, 0), mask)

    draw = ImageDraw.Draw(canvas)
    border_w = max(2, int(big * 0.032))
    if round_mask:
        draw.ellipse(
            [border_w // 2, border_w // 2, big - 1 - border_w // 2, big - 1 - border_w // 2],
            outline=(255, 248, 232, 235),
            width=border_w,
        )
        draw_corner_play_badge(draw, big * 0.76, big * 0.76, big * 0.14)
    else:
        draw.rounded_rectangle(
            [border_w // 2, border_w // 2, big - 1 - border_w // 2, big - 1 - border_w // 2],
            radius=int(big * 0.22),
            outline=(255, 248, 232, 235),
            width=border_w,
        )
        draw_corner_play_badge(draw, big * 0.77, big * 0.77, big * 0.145)

    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def make_foreground_icon(size: int) -> Image.Image:
    """Adaptive icon foreground (108dp canvas; face centered safely inside 66dp circle)."""
    scale = 2
    big = size * scale

    # Soft blurred full-bleed background from the photo itself (zero harsh seams under any mask)
    bg = load_portrait_square(big).filter(ImageFilter.GaussianBlur(radius=big * 0.06))
    tint = Image.new("RGBA", (big, big), (244, 238, 226, 70))
    bg = Image.alpha_composite(bg, tint)

    # Center circular portrait scaled to fit nicely inside the 66dp safe zone
    inner_size = int(big * 0.62)
    inner_portrait = load_portrait_square(inner_size)
    inner_mask = make_circle_mask(inner_size)
    ix = (big - inner_size) // 2
    iy = (big - inner_size) // 2 - int(big * 0.015)

    draw = ImageDraw.Draw(bg)
    ring_pad = max(3, int(big * 0.022))
    draw.ellipse(
        [ix - ring_pad, iy - ring_pad, ix + inner_size + ring_pad, iy + inner_size + ring_pad],
        fill=(255, 253, 248, 245),
    )
    bg.paste(inner_portrait, (ix, iy), inner_mask)

    # Coral Play badge neatly inside bottom-right of safe zone
    draw_corner_play_badge(draw, big * 0.69, big * 0.68, big * 0.095)

    return bg.resize((size, size), Image.Resampling.LANCZOS)


def make_banner(width: int, height: int) -> Image.Image:
    scale = 2
    bw, bh = width * scale, height * scale
    img = Image.new("RGBA", (bw, bh), (248, 240, 232, 255))
    draw = ImageDraw.Draw(img)

    # Warm cream -> soft peach-blossom gradient
    for y in range(bh):
        t = y / max(1, bh - 1)
        r = int(252 - t * 14)
        g = int(244 - t * 24)
        b = int(236 - t * 26)
        draw.line([(0, y), (bw, y)], fill=(r, g, b, 255))

    # Decorative bokeh circles
    draw.ellipse(
        [-int(bw * 0.10), -int(bh * 0.35), int(bw * 0.34), int(bh * 0.72)],
        fill=(255, 212, 59, 62),
    )
    draw.ellipse(
        [int(bw * 0.72), int(bh * 0.32), int(bw * 1.12), int(bh * 1.40)],
        fill=(255, 107, 74, 48),
    )
    draw.ellipse(
        [int(bw * 0.56), -int(bh * 0.25), int(bw * 0.80), int(bh * 0.30)],
        fill=(255, 192, 203, 70),
    )

    # Circular portrait on the left
    p_size = int(bh * 0.62)
    px = int(bw * 0.21) - p_size // 2
    py = (bh - p_size) // 2
    ring_outer = int(bh * 0.030)
    ring_inner = int(bh * 0.017)

    # Soft shadow
    draw.ellipse(
        [px - ring_outer, py - ring_outer + int(bh * 0.022), px + p_size + ring_outer, py + p_size + ring_outer + int(bh * 0.022)],
        fill=(44, 40, 34, 42),
    )
    # Coral outer ring
    draw.ellipse(
        [px - ring_outer, py - ring_outer, px + p_size + ring_outer, py + p_size + ring_outer],
        fill=(255, 107, 74, 255),
    )
    # Cream inner ring
    draw.ellipse(
        [px - ring_inner, py - ring_inner, px + p_size + ring_inner, py + p_size + ring_inner],
        fill=(255, 253, 248, 255),
    )

    portrait = load_portrait_square(p_size)
    img.paste(portrait, (px, py), make_circle_mask(p_size))

    # Small play badge at bottom-right of portrait
    draw_corner_play_badge(draw, px + p_size * 0.85, py + p_size * 0.84, bh * 0.095)

    # Wordmark on right (sized to fit comfortably with right margin)
    font_main = load_font(int(bh * 0.215))
    font_sub = load_font(int(bh * 0.088))
    text_x = int(bw * 0.415)
    draw.text((text_x, int(bh * 0.34)), "KuriTube", fill=(44, 40, 34, 255), font=font_main)
    draw.text(
        (text_x + 2, int(bh * 0.60)),
        "Video an toàn cho bé",
        fill=(111, 102, 89, 255),
        font=font_sub,
    )

    # Subtle golden sparkles
    draw_sparkle(draw, bw * 0.90, bh * 0.23, bh * 0.068, (255, 206, 54, 235))
    draw_sparkle(draw, bw * 0.85, bh * 0.31, bh * 0.032, (255, 128, 96, 205))

    return img.resize((width, height), Image.Resampling.LANCZOS)


def make_inapp_logo(size: int) -> Image.Image:
    scale = 2
    big = size * scale
    portrait = load_portrait_square(big)
    canvas = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    canvas.paste(portrait, (0, 0), make_circle_mask(big))
    return canvas.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    if not SRC_PHOTO.exists():
        raise FileNotFoundError(f"Missing source photo: {SRC_PHOTO}")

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

    PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    make_inapp_logo(256).save(PUBLIC_DIR / "kuri-logo.png")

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

    print("Generated KuriTube portrait icons, TV banners, and in-app logo successfully.")


if __name__ == "__main__":
    main()
