# 用法：python cut.py <五连椰子图(带透明通道)> <输出目录>
# 把一张“椰子一步步被削开”的图拆成 5 个椰子身（同一个画布、底部对齐）和 4 个盖子。
import sys, json, numpy as np, cv2
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
im = np.array(Image.open(src).convert('RGBA'))
m = (im[..., 3] > 128).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(m, 4)
comps = sorted([i for i in range(1, n) if st[i][4] > 1500], key=lambda i: st[i][0])
CW, CH, BOT = 420, 480, 472           # 椰子身的公共画布，着地点在 y=472

def piece(mask):
    mask = cv2.erode(mask.astype(np.uint8), np.ones((3, 3), np.uint8))       # 去掉一圈发黄的毛边
    a = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 0.8)
    rgba = im.copy(); rgba[..., 3] = (np.clip(a, 0, 1) * im[..., 3]).astype(np.uint8)
    ys, xs = np.nonzero(mask); return rgba, xs.min(), xs.max() + 1, ys.min(), ys.max() + 1

bodies, lids = [], []
for i in comps:
    x, y, w, h, _ = st[i]
    mk = lab == i
    if h > 450 and x > 800:                                   # 第 3 个：盖子和椰子身粘在一起，在最细的那一行分开
        rows = mk[:, x:x + w].sum(1); y0 = y + 60; cut = y0 + int(np.argmin(rows[y0:y0 + 80]))
        top = mk.copy(); top[cut:] = False; bot = mk.copy(); bot[:cut + 1] = False
        lids.append(top); bodies.append(bot); print('split at', cut, rows[cut])
    elif h > 300: bodies.append(mk)
    else: lids.append(mk)
key = lambda mk: np.nonzero(mk.any(0))[0][0]
bodies.sort(key=key); lids.sort(key=key)
meta = {'canvas': [CW, CH], 'bottom': BOT, 'tops': [], 'lids': []}
# 原图里五个椰子大小不一样：都按最宽处缩放到和第一个一样宽，盖子跟着各自的椰子身一起缩放，这样换图时椰子不会忽大忽小
def scaled(rgba, f):
    h, w = rgba.shape[:2]
    pm = rgba.astype(np.float32); pm[..., :3] *= pm[..., 3:] / 255          # 预乘透明度再缩放，边缘不会发黑
    pm = cv2.resize(pm, (round(w * f), round(h * f)), interpolation=cv2.INTER_CUBIC if f > 1 else cv2.INTER_AREA)
    a = np.clip(pm[..., 3:], 0, 255); pm[..., :3] = np.where(a > 0, pm[..., :3] * 255 / np.maximum(a, 1), 0); pm[..., 3:] = a
    return np.clip(pm, 0, 255).astype(np.uint8)
width = lambda mk: int(mk.sum(1).max())
W0 = width(bodies[0]); factors = [W0 / width(mk) for mk in bodies]
meta['scale'] = [round(f, 4) for f in factors]
for j, mk in enumerate(bodies):
    rgba, x0, x1, y0, y1 = piece(mk)
    p = scaled(rgba[y0:y1, x0:x1], factors[j]); ph, pw = p.shape[:2]
    cv = np.zeros((CH, CW, 4), np.uint8); ox = (CW - pw) // 2; oy = BOT - ph
    cv[oy:oy + ph, ox:ox + pw] = p
    Image.fromarray(cv).save(f'{out}/body{j}.png'); meta['tops'].append(int(oy))
for j, mk in enumerate(lids):
    rgba, x0, x1, y0, y1 = piece(mk)
    p = scaled(rgba[y0:y1, x0:x1], factors[j + 1])
    Image.fromarray(p).save(f'{out}/lid{j + 1}.png'); meta['lids'].append([p.shape[1], p.shape[0]])
print(json.dumps(meta))
