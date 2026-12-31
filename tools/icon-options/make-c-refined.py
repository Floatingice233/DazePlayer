from PIL import Image, ImageDraw, ImageFilter, ImageFont
import numpy as np
import math, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "tools", "icon-options")
SRC = os.path.join(ROOT, "icons", "app.png")
S = 1024
HS = 4096  # 4x 超采样绘制音符

orig = Image.open(SRC).convert("RGBA")
orig512 = orig.resize((512, 512), Image.LANCZOS)
tile_alpha = orig512.getchannel("A").resize((S, S), Image.LANCZOS)
Y, X = np.mgrid[0:S, 0:S].astype(np.float32)
xn = X / (S - 1); yn = Y / (S - 1)

def gradient(stops):
    stops = sorted(stops, key=lambda s: s[0])
    ys = np.array([s[0] for s in stops], np.float32)
    cols = np.array([s[1] for s in stops], np.float32)
    out = np.zeros((S, S, 3), np.float32)
    for i in range(3):
        out[..., i] = np.interp(yn, ys, cols[:, i])
    return out

def radial(img, cx, cy, rx, ry, color, strength, power=2.0):
    d = np.sqrt(((xn - cx) / rx) ** 2 + ((yn - cy) / ry) ** 2)
    g = np.clip(1 - d, 0, 1) ** power
    img += g[..., None] * np.array(color, np.float32) * strength

def overlay_rgba(img, layer):
    base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    return Image.alpha_composite(base, layer)

def glow_layer(note_alpha, color, blur, strength):
    m = note_alpha.filter(ImageFilter.GaussianBlur(blur))
    alpha = np.array(m, np.float32) / 255.0 * strength
    arr = np.dstack([np.full((S, S, 3), color, np.float32), alpha * 255]).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")

def note_layer(note_alpha, c_top, c_mid, c_bot):
    rgb = gradient([(0.18, c_top), (0.47, c_mid), (0.78, c_bot)])
    alpha = np.array(note_alpha, np.float32) / 255.0
    arr = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")

def finish(img, name, border=((255, 255, 255, 55), 5, 1.0), highlight=0.06):
    if highlight > 0:
        hl = np.clip(1 - (xn * 0.7 + yn * 0.9), 0, 1) ** 2.2
        img = img + hl[..., None] * np.array([255, 255, 255], np.float32) * highlight
    out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    if border:
        layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        d.rounded_rectangle([2, 2, S - 3, S - 3], radius=222, outline=border[0], width=border[1])
        layer = layer.filter(ImageFilter.GaussianBlur(border[2]))
        out = Image.alpha_composite(out, layer)
    alpha = np.array(out.getchannel("A"), np.float32) / 255.0
    alpha *= np.array(tile_alpha, np.float32) / 255.0
    arr = np.array(out)
    arr[..., 3] = (alpha * 255).astype(np.uint8)
    final = Image.fromarray(arr, "RGBA").resize((512, 512), Image.LANCZOS)
    final.save(os.path.join(OUT, name + ".png"))
    return final

def glass_bg():
    img = gradient([(0.0, (28, 44, 78)), (0.5, (12, 20, 40)), (1.0, (6, 9, 18))])
    radial(img, 0.28, 0.18, 0.72, 0.72, (147, 197, 253), 0.24, 2.2)
    radial(img, 0.78, 0.9, 0.65, 0.65, (30, 64, 175), 0.25, 2.0)
    sheen = np.clip(1 - np.abs((xn * 0.7 + yn * 0.9) - 0.55) / 0.28, 0, 1) ** 2
    img += sheen[..., None] * np.array([200, 225, 255], np.float32) * 0.055
    return img

def draw_clean_note(rounded=False, bold=False):
    """用矢量形状重绘双八分音符，4x 超采样后缩回 1024。"""
    img = Image.new("L", (HS, HS), 0)
    d = ImageDraw.Draw(img)
    sc = HS / 512.0
    def rect(x0, y0, x1, y1, r=0):
        box = [x0 * sc, y0 * sc, x1 * sc, y1 * sc]
        if r:
            d.rounded_rectangle(box, radius=r * sc, fill=255)
        else:
            d.rectangle(box, fill=255)
    def circle(cx, cy, r):
        d.ellipse([(cx - r) * sc, (cy - r) * sc, (cx + r) * sc, (cy + r) * sc], fill=255)
    if not rounded:
        # C1：忠于原版轮廓，只把边缘重画干净
        rect(212, 160, 233, 345)
        rect(320, 125, 341, 324)
        d.polygon([(212 * sc, 160 * sc), (341 * sc, 125 * sc), (341 * sc, 190 * sc),
                   (233 * sc, 217 * sc), (212 * sc, 217 * sc)], fill=255)
        circle(203, 344, 34)
        circle(311, 324, 34)
    else:
        # C2：更现代一点，整体略大、笔画略粗，梁的转角圆润
        lx0, lx1 = 207, 232
        rx0, rx1 = 320, 345
        rect(lx0, 158, lx1, 345, r=3)
        rect(rx0, 120, rx1, 323, r=3)
        verts = [(lx0, 158), (rx1, 120), (rx1, 188), (lx1, 216), (lx0, 216)]
        d.polygon([(x * sc, y * sc) for x, y in verts], fill=255)
        # 给梁的转角加一点圆角
        for x, y in verts[:4]:
            circle(x, y, 7)
        circle(200, 345, 35)
        circle(313, 323, 35)
    return img.resize((S, S), Image.LANCZOS)


def draw_modern_note(bold=False):
    """现代圆润版：较粗笔画，梁的两端与符干对齐，再整体轻度圆角化。"""
    img = Image.new("L", (HS, HS), 0)
    d = ImageDraw.Draw(img)
    sc = HS / 512.0
    def rect(x0, y0, x1, y1, r=0):
        d.rounded_rectangle([x0 * sc, y0 * sc, x1 * sc, y1 * sc], radius=r * sc, fill=255)
    def circle(cx, cy, r):
        d.ellipse([(cx - r) * sc, (cy - r) * sc, (cx + r) * sc, (cy + r) * sc], fill=255)
    if not bold:
        rect(208, 158, 232, 346, r=8)
        rect(322, 120, 346, 323, r=8)
        beam_pts = [(208, 158), (346, 120), (346, 190), (232, 218), (208, 218)]
        d.polygon([(x * sc, y * sc) for x, y in beam_pts], fill=255)
        circle(202, 346, 36)
        circle(313, 323, 36)
        blur = 3.0 * sc
    else:
        rect(204, 156, 232, 348, r=9)
        rect(318, 118, 346, 325, r=9)
        beam_pts = [(204, 156), (346, 118), (346, 188), (232, 220), (204, 220)]
        d.polygon([(x * sc, y * sc) for x, y in beam_pts], fill=255)
        circle(198, 348, 38)
        circle(311, 325, 38)
        blur = 3.4 * sc
    img = img.filter(ImageFilter.GaussianBlur(blur)).point(lambda p: 255 if p >= 128 else 0)
    return img.resize((S, S), Image.LANCZOS)

def make(name, rounded=False, colors=((219, 234, 254), (96, 165, 250), (14, 165, 233))):
    bg = glass_bg()
    note_alpha = draw_modern_note(rounded == "bold") if rounded in ("modern", "bold") else draw_clean_note(rounded=rounded)
    out = overlay_rgba(bg, glow_layer(note_alpha, (59, 130, 246), 38, 0.5))
    out = Image.alpha_composite(out, glow_layer(note_alpha, (96, 165, 250), 14, 0.3))
    out = Image.alpha_composite(out, note_layer(note_alpha, *colors))
    base = np.array(out.convert("RGB"), np.float32)
    return finish(base, name)

if __name__ == "__main__":
    c1 = make("C1-clean")
    c3 = make("C3-modern", rounded="modern")
    c4 = make("C4-bold", rounded="bold")
    # 对比图：旧 C / C3 / C4，并附 64px、32px 小尺寸预览
    old = Image.open(os.path.join(OUT, "C-glass.png")).convert("RGBA")
    imgs = [old, c3, c4]
    labels = ["旧 C（原图抠出）", "C3 圆润现代", "C4 圆润加粗（推荐）"]
    W = 3 * 360 + 40; H = 450
    sheet = Image.new("RGB", (W, H), (240, 243, 249))
    d = ImageDraw.Draw(sheet)
    font = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 20)
    for i, (im, label) in enumerate(zip(imgs, labels)):
        x = 30 + i * 360; y = 24
        big = im.resize((280, 280), Image.LANCZOS)
        sheet.paste(big, (x, y), big)
        d.text((x, y + 294), label, fill=(24, 30, 48), font=font)
        s64 = im.resize((64, 64), Image.LANCZOS)
        sheet.paste(s64, (x + 68, y + 336), s64)
        s32 = im.resize((32, 32), Image.LANCZOS)
        sheet.paste(s32, (x + 158, y + 352), s32)
    sheet.save(os.path.join(OUT, "C-refined-compare.png"))
    print("generated C1/C3/C4 and compare sheet")
