from PIL import Image, ImageDraw, ImageFilter, ImageFont
import numpy as np
import math, random, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, "icons", "app.png")
OUT = os.path.join(ROOT, "tools", "icon-options")
os.makedirs(OUT, exist_ok=True)
S = 1024

orig = Image.open(SRC).convert("RGBA")
orig512 = orig.resize((512, 512), Image.LANCZOS)
tile_alpha = orig512.getchannel("A").resize((S, S), Image.LANCZOS)

# 从原图提取音符形状（最大亮色连通块）
a = np.array(orig512).astype(np.int32)
bright = (a[..., 0] + a[..., 1] + a[..., 2] > 340) & (a[..., 3] > 128)
seen = np.zeros((512, 512), bool)
best = []
for y in range(100, 400):
    for x in range(150, 370):
        if bright[y, x] and not seen[y, x]:
            stack = [(x, y)]; seen[y, x] = True; pts = []
            while stack:
                cx, cy = stack.pop(); pts.append((cx, cy))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < 512 and 0 <= ny < 512 and bright[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True; stack.append((nx, ny))
            if len(pts) > len(best): best = pts
mask512 = np.zeros((512, 512), np.uint8)
for x, y in best: mask512[y, x] = 255
note_alpha = Image.fromarray(mask512, "L").filter(ImageFilter.GaussianBlur(0.55)).resize((S, S), Image.LANCZOS)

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

def rings(img, cx, cy, radii, color, alpha, width=0.006):
    d = np.sqrt((xn - cx) ** 2 + (yn - cy) ** 2)
    for r in radii:
        g = np.exp(-((d - r) ** 2) / (2 * width ** 2))
        img += g[..., None] * np.array(color, np.float32) * alpha

def band(img, y0, slope, amp, freq, phase, width, color, alpha):
    center = y0 + slope * (xn - 0.5) + amp * np.sin(xn * math.pi * freq + phase)
    g = np.exp(-((yn - center) ** 2) / (2 * width ** 2))
    img += g[..., None] * np.array(color, np.float32) * alpha

def overlay_rgba(img, layer):
    base = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    return Image.alpha_composite(base, layer)

def note_layer(c_top, c_mid, c_bot):
    rgb = gradient([(0.18, c_top), (0.47, c_mid), (0.78, c_bot)])
    alpha = np.array(note_alpha, np.float32) / 255.0
    arr = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")

def glow_layer(color, blur, strength):
    m = note_alpha.filter(ImageFilter.GaussianBlur(blur))
    alpha = np.array(m, np.float32) / 255.0 * strength
    arr = np.dstack([np.full((S, S, 3), color, np.float32), alpha * 255]).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")

def finish(img, name, border=None, highlight=0.0):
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
    # 只保留圆角方形内部
    alpha = np.array(out.getchannel("A"), np.float32) / 255.0
    alpha *= np.array(tile_alpha, np.float32) / 255.0
    arr = np.array(out)
    arr[..., 3] = (alpha * 255).astype(np.uint8)
    final = Image.fromarray(arr, "RGBA").resize((512, 512), Image.LANCZOS)
    path = os.path.join(OUT, name + ".png")
    final.save(path)
    return final

# A 星夜渐变：原版深蓝底 + 更细腻的蓝紫层次与微光
def make_a():
    img = gradient([(0.0, (35, 56, 98)), (0.42, (18, 28, 56)), (1.0, (7, 10, 20))])
    radial(img, 0.5, 0.44, 0.62, 0.62, (56, 130, 246), 0.28, 1.8)
    radial(img, 0.26, 0.2, 0.5, 0.5, (129, 140, 248), 0.14, 2.0)
    rings(img, 0.5, 0.5, [0.34, 0.41, 0.48], (96, 165, 250), 0.08, 0.005)
    out = overlay_rgba(img, glow_layer((56, 189, 248), 40, 0.55))
    out = Image.alpha_composite(out, glow_layer((59, 130, 246), 14, 0.45))
    out = Image.alpha_composite(out, note_layer((125, 211, 252), (56, 189, 248), (14, 165, 233)))
    base = np.array(out.convert("RGB"), np.float32)
    return finish(base, "A-starry", border=((255, 255, 255, 26), 4, 1.2), highlight=0.045)

# B 极光：蓝绿与紫色极光带
def make_b():
    img = gradient([(0.0, (8, 18, 38)), (0.55, (10, 20, 42)), (1.0, (5, 8, 18))])
    band(img, 0.42, -0.30, 0.07, 2.6, 0.4, 0.075, (34, 211, 238), 0.34)
    band(img, 0.56, -0.24, 0.06, 2.2, 2.0, 0.085, (139, 92, 246), 0.32)
    band(img, 0.70, -0.18, 0.05, 1.8, 4.0, 0.060, (59, 130, 246), 0.22)
    radial(img, 0.5, 0.46, 0.55, 0.55, (56, 189, 248), 0.16, 2.0)
    out = overlay_rgba(img, glow_layer((56, 189, 248), 42, 0.5))
    out = Image.alpha_composite(out, glow_layer((99, 102, 241), 16, 0.4))
    out = Image.alpha_composite(out, note_layer((165, 243, 252), (56, 189, 248), (99, 102, 241)))
    base = np.array(out.convert("RGB"), np.float32)
    return finish(base, "B-aurora", border=((255, 255, 255, 30), 4, 1.4), highlight=0.035)

# C 玻璃质感：克制、干净的玻璃高光
def make_c():
    img = gradient([(0.0, (28, 44, 78)), (0.5, (12, 20, 40)), (1.0, (6, 9, 18))])
    radial(img, 0.28, 0.18, 0.72, 0.72, (147, 197, 253), 0.24, 2.2)
    radial(img, 0.78, 0.9, 0.65, 0.65, (30, 64, 175), 0.25, 2.0)
    # 斜向玻璃反光
    sheen = np.clip(1 - np.abs((xn * 0.7 + yn * 0.9) - 0.55) / 0.28, 0, 1) ** 2
    img += sheen[..., None] * np.array([200, 225, 255], np.float32) * 0.055
    out = overlay_rgba(img, glow_layer((59, 130, 246), 36, 0.45))
    out = Image.alpha_composite(out, note_layer((191, 219, 254), (59, 130, 246), (14, 165, 233)))
    base = np.array(out.convert("RGB"), np.float32)
    return finish(base, "C-glass", border=((255, 255, 255, 55), 5, 1.0), highlight=0.06)

# D 音浪：低透明度均衡器柱 + 声波线
def make_d():
    img = gradient([(0.0, (10, 20, 40)), (0.55, (8, 16, 32)), (1.0, (5, 8, 16))])
    radial(img, 0.5, 0.48, 0.6, 0.6, (34, 211, 238), 0.18, 2.0)
    # 均衡器柱
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    heights = [0.16, 0.28, 0.40, 0.26, 0.46, 0.34, 0.22, 0.38, 0.30, 0.20, 0.14]
    n = len(heights)
    bw = int(S * 0.038); gap = int(S * 0.045)
    total = n * bw + (n - 1) * gap
    x0 = (S - total) // 2
    bottom = int(S * 0.82)
    for i, h in enumerate(heights):
        x = x0 + i * (bw + gap)
        top = bottom - int(S * h)
        d.rounded_rectangle([x, top, x + bw, bottom], radius=bw // 2, fill=(56, 189, 248, 70))
    layer = layer.filter(ImageFilter.GaussianBlur(3.0))
    out = overlay_rgba(img, layer)
    # 声波线
    wave_layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    wd = ImageDraw.Draw(wave_layer)
    pts = []
    for i in range(161):
        t = i / 160
        px = int(t * S)
        py = int(S * (0.66 + 0.035 * math.sin(t * math.pi * 5) * math.sin(t * math.pi)))
        pts.append((px, py))
    wd.line(pts, fill=(34, 211, 238, 80), width=5)
    wave_layer = wave_layer.filter(ImageFilter.GaussianBlur(2.0))
    out = Image.alpha_composite(out, wave_layer)
    out = Image.alpha_composite(out, glow_layer((34, 211, 238), 38, 0.48))
    out = Image.alpha_composite(out, note_layer((125, 211, 252), (34, 211, 238), (59, 130, 246)))
    base = np.array(out.convert("RGB"), np.float32)
    return finish(base, "D-wave", border=((255, 255, 255, 28), 4, 1.2), highlight=0.04)

# E 光环：蓝紫光晕与双层光环
def make_e():
    img = gradient([(0.0, (16, 20, 46)), (0.55, (9, 13, 30)), (1.0, (5, 7, 16))])
    radial(img, 0.5, 0.48, 0.62, 0.62, (99, 102, 241), 0.26, 1.8)
    rings(img, 0.5, 0.48, [0.27, 0.36, 0.45], (96, 165, 250), 0.20, 0.006)
    rings(img, 0.5, 0.48, [0.31, 0.40], (34, 211, 238), 0.12, 0.004)
    out = overlay_rgba(img, glow_layer((96, 165, 250), 44, 0.6))
    out = Image.alpha_composite(out, glow_layer((34, 211, 238), 16, 0.42))
    out = Image.alpha_composite(out, note_layer((196, 181, 253), (96, 165, 250), (34, 211, 238)))
    base = np.array(out.convert("RGB"), np.float32)
    return finish(base, "E-halo", border=((255, 255, 255, 38), 4, 1.3), highlight=0.035)

# F 星点：午夜蓝 + 细碎星点 + 星云微光
def make_f():
    img = gradient([(0.0, (14, 22, 52)), (0.5, (9, 14, 34)), (1.0, (5, 7, 18))])
    radial(img, 0.28, 0.3, 0.55, 0.55, (139, 92, 246), 0.28, 2.0)
    radial(img, 0.74, 0.66, 0.55, 0.55, (56, 189, 248), 0.22, 2.0)
    random.seed(20261231)
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(120):
        x = random.randint(int(S * 0.08), int(S * 0.92))
        y = random.randint(int(S * 0.06), int(S * 0.94))
        r = random.choice([1, 1, 2, 2, 3])
        al = random.randint(70, 190)
        col = random.choice([(255, 255, 255), (186, 230, 253), (196, 181, 253)])
        d.ellipse([x - r, y - r, x + r, y + r], fill=col + (al,))
    layer = layer.filter(ImageFilter.GaussianBlur(0.7))
    out = overlay_rgba(img, layer)
    out = Image.alpha_composite(out, glow_layer((129, 140, 248), 44, 0.55))
    out = Image.alpha_composite(out, glow_layer((56, 189, 248), 16, 0.35))
    out = Image.alpha_composite(out, note_layer((221, 214, 254), (129, 140, 248), (56, 189, 248)))
    base = np.array(out.convert("RGB"), np.float32)
    return finish(base, "F-starlight", border=((255, 255, 255, 30), 4, 1.3), highlight=0.03)

if __name__ == "__main__":
    finals = [make_a(), make_b(), make_c(), make_d(), make_e(), make_f()]
    labels = ["A 星夜渐变", "B 极光", "C 玻璃质感", "D 音浪", "E 光环", "F 星点"]
    # 联系表：每行 3 个，大图 300px + 小尺寸 48px
    cols = 3; rows = 2; cell_w = 380; cell_h = 390
    W = cols * cell_w; H = rows * cell_h + 60
    sheet = Image.new("RGB", (W, H), (240, 243, 249))
    d = ImageDraw.Draw(sheet)
    font_title = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 22)
    font_label = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 19)
    d.text((24, 20), "TingMuni 应用图标方案（基于原版深色蓝音符）", fill=(20, 26, 44), font=font_title)
    for i, (im, label) in enumerate(zip(finals, labels)):
        r, c = divmod(i, cols)
        x = c * cell_w + 40; y = r * cell_h + 60
        big = im.resize((260, 260), Image.LANCZOS)
        sheet.paste(big, (x, y), big)
        small = im.resize((56, 56), Image.LANCZOS)
        sheet.paste(small, (x + 278, y + 202), small)
        d.text((x, y + 272), label, fill=(24, 30, 48), font=font_label)
    sheet.save(os.path.join(OUT, "contact-sheet.png"))
    print("generated", len(finals), "options")
