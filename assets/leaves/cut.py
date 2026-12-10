# 把 source.webp（一张图里 10 片透明背景的枫叶）切成 1.png … 10.png。
# 用法：python cut.py source.webp .
# 每片叶子连叶柄一起放进正方形画布正中，四周留一点边；边缘收掉 1px，去掉抠图留下的白边。
import sys
import numpy as np, cv2
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
SIZE, PAD = 512, 10
a = np.array(Image.open(src).convert('RGBA'))
mask = (a[..., 3] > 40).astype('uint8')
n, lab, st, _ = cv2.connectedComponentsWithStats(mask, 8)
boxes = [(i, s) for i, s in enumerate(st) if i and s[4] > 2000]
boxes.sort(key=lambda b: (round(b[1][1] / 150), b[1][0]))          # 从上到下、从左到右
for k, (i, (x, y, w, h, _)) in enumerate(boxes, 1):
    piece = a[y:y + h, x:x + w].copy()
    keep = cv2.dilate((lab[y:y + h, x:x + w] == i).astype('uint8'), np.ones((3, 3), np.uint8))
    piece[..., 3] = np.minimum(piece[..., 3], cv2.erode(piece[..., 3], np.ones((3, 3), np.uint8)) + 0) * keep
    im = Image.fromarray(piece)
    s = (SIZE - PAD * 2) / max(w, h)
    im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
    sq = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    sq.paste(im, ((SIZE - im.width) // 2, (SIZE - im.height) // 2))
    sq.save(f'{out}/{k}.png', optimize=True)
    print(k, (x, y, w, h))
