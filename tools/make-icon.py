"""生成应用图标：icons/app.ico（默认海蓝）以及各主题色 icon-<id>.ico / .png

风格：深色圆角底板 + 渐变双八分音符 + 同心声波圈 + 柔和辉光。
主题色与 web/app.js 里的 PALETTES 对应。
"""
import os
from PIL import Image, ImageDraw, ImageFilter

S = 1024
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'icons')

# id -> (主色, 渐变末端色, 声波圈色)
PALETTES = {
    'blue': ((59, 130, 246), (56, 189, 248), (90, 150, 255)),
    'cyan': ((6, 182, 212), (103, 232, 249), (60, 190, 220)),
    'green': ((34, 197, 94), (134, 239, 172), (90, 210, 140)),
    'purple': ((168, 85, 247), (216, 180, 254), (170, 130, 255)),
    'orange': ((245, 158, 11), (253, 230, 138), (255, 180, 80)),
    'pink': ((236, 72, 153), (249, 168, 212), (250, 120, 180)),
}


def diagonal_gradient(size, c1, c2, bbox):
    """在给定包围盒内做左上→右下的线性渐变"""
    x0, y0, x1, y1 = bbox
    grad = Image.new('RGB', (size, size))
    px = grad.load()
    span = max(1, (x1 - x0) * 0.55 + (y1 - y0) * 0.45)
    for y in range(size):
        for x in range(0, size, 2):
            t = ((x - x0) * 0.55 + (y - y0) * 0.45) / span
            t = min(1.0, max(0.0, t))
            t = t * t * (3 - 2 * t)
            r = int(c1[0] + (c2[0] - c1[0]) * t)
            g = int(c1[1] + (c2[1] - c1[1]) * t)
            b = int(c1[2] + (c2[2] - c1[2]) * t)
            for dx in range(2):
                if x + dx < size:
                    px[x + dx, y] = (r, g, b)
    return grad


def note_mask(size):
    """双八分音符的白色剪影"""
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    x = size
    stem_w = 0.042 * x
    d.rounded_rectangle([0.415 * x, 0.300 * x, 0.415 * x + stem_w, 0.690 * x], radius=stem_w * 0.35, fill=255)
    d.rounded_rectangle([0.625 * x, 0.235 * x, 0.625 * x + stem_w, 0.625 * x], radius=stem_w * 0.35, fill=255)
    d.polygon(
        [
            (0.415 * x, 0.300 * x),
            (0.667 * x, 0.235 * x),
            (0.667 * x, 0.345 * x),
            (0.415 * x, 0.412 * x),
        ],
        fill=255,
    )
    head1 = Image.new('L', (size, size), 0)
    ImageDraw.Draw(head1).ellipse([0.330 * x, 0.620 * x, 0.470 * x, 0.735 * x], fill=255)
    head1 = head1.rotate(-18, center=(0.40 * x, 0.677 * x))
    head2 = Image.new('L', (size, size), 0)
    ImageDraw.Draw(head2).ellipse([0.540 * x, 0.555 * x, 0.680 * x, 0.670 * x], fill=255)
    head2 = head2.rotate(-18, center=(0.61 * x, 0.612 * x))
    m = Image.composite(Image.new('L', (size, size), 255), m, head1)
    m = Image.composite(Image.new('L', (size, size), 255), m, head2)
    return m


def build(c1, c2, ring):
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

    # ---- 底板：深色圆角 + 顶部微光 ----
    radius = int(S * 0.235)
    base = Image.new('RGB', (S, S), (11, 13, 21))
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    # 顶部微光取主色的暗化版本，让每个配色有自己的氛围
    gd.ellipse([-0.30 * S, -0.55 * S, 0.85 * S, 0.55 * S], fill=(c1[0] // 2, c1[1] // 2, c1[2] // 2, 120))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.10))
    base = Image.alpha_composite(base.convert('RGBA'), glow).convert('RGB')

    corner = Image.new('L', (S, S), 0)
    ImageDraw.Draw(corner).rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=255)
    img.paste(base, (0, 0), corner)

    # ---- 背后的同心声波圈 ----
    rings = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    rd = ImageDraw.Draw(rings)
    cx, cy = 0.47 * S, 0.55 * S
    for r, alpha in [(0.315, 26), (0.395, 18), (0.475, 11)]:
        rd.ellipse(
            [cx - r * S, cy - r * S, cx + r * S, cy + r * S],
            outline=(ring[0], ring[1], ring[2], alpha),
            width=int(S * 0.014),
        )
    rings = rings.filter(ImageFilter.GaussianBlur(S * 0.004))
    img = Image.alpha_composite(img, rings)
    img.putalpha(corner)

    # ---- 音符：渐变填充 + 辉光 + 投影 ----
    mask = note_mask(S)
    grad = diagonal_gradient(S, c1, c2, mask.getbbox())
    note = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    note.paste(grad, (0, 0), mask)

    halo_mask = mask.filter(ImageFilter.GaussianBlur(S * 0.045))
    halo = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    halo.paste(Image.new('RGBA', (S, S), (c1[0], c1[1], c1[2], 115)), (0, 0), halo_mask)

    shadow_mask = mask.filter(ImageFilter.GaussianBlur(S * 0.02))
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    shadow.paste(Image.new('RGBA', (S, S), (4, 6, 14, 190)), (0, int(S * 0.018)), shadow_mask)

    img = Image.alpha_composite(img, shadow)
    img = Image.alpha_composite(img, halo)
    img = Image.alpha_composite(img, note)

    sheen = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(sheen).ellipse([-0.2 * S, -0.85 * S, 1.2 * S, 0.25 * S], fill=(255, 255, 255, 16))
    sheen = sheen.filter(ImageFilter.GaussianBlur(S * 0.06))
    img = Image.alpha_composite(img, sheen)
    img.putalpha(corner)
    return img


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    for pid, (c1, c2, ring) in PALETTES.items():
        img = build(c1, c2, ring)
        ico = os.path.join(OUT_DIR, f'icon-{pid}.ico')
        img.resize((256, 256), Image.LANCZOS).save(
            ico, format='ICO', sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)]
        )
        img.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT_DIR, f'icon-{pid}.png'))
        if pid == 'blue':
            img.resize((256, 256), Image.LANCZOS).save(
                os.path.join(OUT_DIR, 'app.ico'),
                format='ICO',
                sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
            )
            img.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT_DIR, 'app.png'))
        print('已生成', ico, os.path.getsize(ico), 'bytes')


if __name__ == '__main__':
    main()
