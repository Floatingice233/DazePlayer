"""从 C4 图标中导出独立的透明底音符，用于标题栏左上角。"""
import importlib.util
import os
import sys
from PIL import Image
import numpy as np

sys.dont_write_bytecode = True
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, "tools", "icon-options", "make-c-refined.py")
spec = importlib.util.spec_from_file_location("make_c_refined", SRC)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

mask = mod.draw_modern_note(bold=True)
bbox = mask.getbbox()
pad = 10
b = (max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(mod.S, bbox[2] + pad), min(mod.S, bbox[3] + pad))
m = mask.crop(b)
w, h = m.size
ys = np.linspace(0, 1, h, dtype=np.float32)
stops = [0.0, 0.48, 1.0]
# 比图标里的音符顶色略深一点，保证浅色主题下也清楚
cols = np.array([(147, 197, 253), (56, 189, 248), (14, 165, 233)], np.float32)
rgb = np.zeros((h, w, 3), np.float32)
for i in range(3):
    rgb[..., i] = np.interp(ys, stops, cols[:, i])[:, None]
arr = np.dstack([rgb, np.array(m, np.float32)]).astype(np.uint8)
note = Image.fromarray(arr, "RGBA")

# 大尺寸透明素材
large = note.resize((round(note.width * 512 / note.height), 512), Image.LANCZOS)
large.save(os.path.join(ROOT, "tools", "icon-options", "note-c4.png"))
# 标题栏使用：128px 高，页面显示为 30px
target_h = 128
target_w = round(note.width * target_h / note.height)
note.resize((target_w, target_h), Image.LANCZOS).save(os.path.join(ROOT, "web", "note.png"))
print("note-c4.png", large.size, "| web/note.png", (target_w, target_h))
