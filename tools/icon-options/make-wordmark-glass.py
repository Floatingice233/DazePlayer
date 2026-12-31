"""给 TingMuni 字标加玻璃质感：高光边、冰蓝渐变、柔光与外发光。"""
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ALPHA = os.path.join(ROOT, "tools", "icon-options", "wordmark-alpha.png")
A_IMG = Image.open(ALPHA).convert("L")
W, H = A_IMG.size
A = np.array(A_IMG, np.float32) / 255.0
yn, xn = np.mgrid[0:H, 0:W].astype(np.float32)
yn /= (H - 1)
xn /= (W - 1)
t = 0.58 * yn + 0.42 * xn


def shift(arr, dx=0, dy=0):
    out = np.zeros_like(arr)
    ys0 = max(0, dy); ys1 = H + min(0, dy)
    xs0 = max(0, dx); xs1 = W + min(0, dx)
    out[ys0:ys1, xs0:xs1] = arr[ys0 - dy:ys1 - dy, xs0 - dx:xs1 - dx]
    return out


def blur(arr, r):
    im = Image.fromarray(np.clip(arr * 255, 0, 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(r))
    return np.array(im, np.float32) / 255.0


def gradient(stops, coord):
    stops = sorted(stops, key=lambda s: s[0])
    pos = np.array([s[0] for s in stops], np.float32)
    cols = np.array([s[1] for s in stops], np.float32)
    out = np.zeros((H, W, 3), np.float32)
    for i in range(3):
        out[..., i] = np.interp(coord, pos, cols[:, i])
    return out


def compose(mode, strength=1.25):
    if mode == "dark":
        # 深色主题：白到冰蓝的玻璃字标
        base = gradient([(0.0, (255, 255, 255)), (0.48, (242, 249, 255)), (1.0, (190, 218, 255))], t)
        sheen_col = np.array([235, 248, 255], np.float32); sheen_a = 0.10 * strength
        top_col = np.array([255, 255, 255], np.float32); top_a = 0.80 * strength
        bot_col = np.array([78, 128, 205], np.float32); bot_a = 0.26 * strength
        glow_col = (125, 211, 252); glow_a = 0.30 * strength
        glow_r = 9.0
    else:
        # 浅色主题：深靛蓝玻璃字标，顶部带冰蓝高光
        base = gradient([(0.0, (78, 98, 180)), (0.48, (45, 59, 124)), (1.0, (18, 24, 54))], t)
        sheen_col = np.array([200, 225, 255], np.float32); sheen_a = 0.13 * strength
        top_col = np.array([196, 221, 255], np.float32); top_a = 0.58 * strength
        bot_col = np.array([8, 12, 34], np.float32); bot_a = 0.35 * strength
        glow_col = (40, 52, 120); glow_a = 0.18 * strength
        glow_r = 8.0
    sheen = np.exp(-((t - 0.30) / 0.17) ** 2) * A * sheen_a
    rgb = base * (1 - sheen[..., None]) + sheen_col * sheen[..., None]
    top_edge = np.clip(A - shift(A, dy=3), 0, 1)
    bot_edge = np.clip(A - shift(A, dy=-3), 0, 1)
    top_edge = blur(top_edge, 0.7) * top_a
    bot_edge = blur(bot_edge, 0.9) * bot_a
    rgb = rgb * (1 - top_edge[..., None]) + top_col * top_edge[..., None]
    rgb = rgb * (1 - bot_edge[..., None]) + bot_col * bot_edge[..., None]
    glow = blur(A, glow_r) * glow_a
    canvas = np.zeros((H, W, 3), np.float32)
    canvas += np.array(glow_col, np.float32) * glow[..., None]
    final_rgb = canvas * (1 - A[..., None]) + rgb * A[..., None]
    final_a = np.clip(A + glow * (1 - A), 0, 1)
    arr = np.dstack([np.clip(final_rgb, 0, 255), final_a * 255]).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


if __name__ == "__main__":
    dark = compose("dark", 1.25)
    light = compose("light", 1.25)
    dark.save(os.path.join(ROOT, "web", "wordmark-white.png"))
    light.save(os.path.join(ROOT, "web", "wordmark-dark.png"))
    print("wordmark-white.png", dark.size, "| wordmark-dark.png", light.size)
