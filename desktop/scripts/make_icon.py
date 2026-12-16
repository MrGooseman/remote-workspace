"""Generate the application icon (no external image assets required)."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent.parent / "build"
root.mkdir(parents=True, exist_ok=True)

S = 512
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# rounded gradient-like background built from concentric rounded rects
for i in range(0, 90):
    t = i / 89
    color = (
        int(53 + (32 - 53) * t),
        int(99 + (58 - 99) * t),
        int(246 + (183 - 246) * t),
        255,
    )
    pad = i
    d.rounded_rectangle((pad, pad, S - pad - 1, S - pad - 1), radius=int(112 - i * 0.6), fill=color)

# monitor outline
d.rounded_rectangle((92, 118, 420, 330), radius=26, outline=(255, 255, 255, 255), width=22)
d.line((256, 330, 256, 382), fill=(255, 255, 255, 255), width=22)
d.rounded_rectangle((176, 376, 336, 398), radius=10, fill=(255, 255, 255, 255))

# connection arrows inside the screen
d.line((168, 226, 336, 226), fill=(255, 255, 255, 235), width=16)
d.polygon([(336, 226), (300, 202), (300, 250)], fill=(255, 255, 255, 235))
d.ellipse((148, 206, 184, 246), fill=(255, 255, 255, 235))

img.save(root / "icon.png")
img.save(root / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("created", root / "icon.ico", root / "icon.png")
