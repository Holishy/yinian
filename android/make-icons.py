import os
from PIL import Image, ImageDraw

SRC  = r"C:\Users\胡凌翔\WorkBuddy\2026-11-19-10-43-49\electron-shell\build\icon.png"
BASE = r"C:\Users\胡凌翔\WorkBuddy\2026-11-19-10-43-49\android-build\app\res"

im = Image.open(SRC).convert("RGBA")
print("source:", im.size)

def rounded(img, ratio=0.22):
    w, h = img.size
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius=int(w * ratio), fill=255)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out

for name, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    d = os.path.join(BASE, "mipmap-" + name)
    os.makedirs(d, exist_ok=True)
    rounded(im.resize((px, px), Image.LANCZOS)).save(os.path.join(d, "ic_launcher.png"))
    print("wrote", d, px)

# 自适应图标前景：432px 画布（108dp@4x），内容缩到 285px（66% 安全区）居中。
# 原图四角是 #0F1117，与 background 同色，所以看不出接缝。
fg = Image.new("RGBA", (432, 432), (0, 0, 0, 0))
inner = im.resize((285, 285), Image.LANCZOS)
fg.paste(inner, ((432 - 285) // 2, (432 - 285) // 2))
d = os.path.join(BASE, "drawable-xxxhdpi")
os.makedirs(d, exist_ok=True)
fg.save(os.path.join(d, "ic_launcher_foreground.png"))
print("wrote foreground 432")
