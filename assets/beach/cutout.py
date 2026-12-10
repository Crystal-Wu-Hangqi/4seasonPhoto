# 夏天海边的素材处理（在项目根目录下跑：python cutout.py <沙滩照片> <带伞的照片>）
#   bg.jpg       沙滩 + 虚化海面的照片，整张当背景
#   sand.png     同一张照片从第 843 行往下、只留沙子的部分（盖在海面波光上面）
#   umbrella.png 从另一张照片里抠出来的黄白条纹伞：伞面按颜色分（暖色=伞，蓝灰=天和海），伞杆按位置描出来
import sys
from PIL import Image
import numpy as np, cv2

beach = Image.open(sys.argv[1]).convert('RGB'); beach.save('assets/beach/bg.jpg', quality=90)
a = np.asarray(beach).astype(np.int32); Y0 = 843
r, g, b = a[Y0:, :, 0], a[Y0:, :, 1], a[Y0:, :, 2]
m = ((r - b) > 18).astype(np.uint8) * 255
m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
m[140:] = 255                                                   # 沙丘轮廓以下全是沙
m = cv2.GaussianBlur(m, (0, 0), 2.5)
Image.fromarray(np.dstack([np.asarray(beach)[Y0:], m]).astype(np.uint8)).save('assets/beach/sand.png', optimize=True)

src = Image.open(sys.argv[2]).convert('RGB')
a = np.asarray(src).astype(np.int32); r, g, b = a[..., 0], a[..., 1], a[..., 2]
H, W = r.shape; yy = np.arange(H)[:, None]; xx = np.arange(W)[None, :]
can = ((r - b) > 10) & (yy > 55) & (yy < 345) & (xx > 150) & (xx < 1170)
can = cv2.morphologyEx(can.astype(np.uint8) * 255, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
can = cv2.morphologyEx(can, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
n, lab, st, _ = cv2.connectedComponentsWithStats(can)
big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])); can = np.where(lab == big, 255, 0).astype(np.uint8)
cnt, _ = cv2.findContours(can, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
can = np.zeros_like(can); cv2.drawContours(can, cnt, -1, 255, -1)      # 把伞面里面的小洞填上
pole = np.zeros((H, W), np.uint8)
TOP, BASE, HW = (672, 200), (577, 872), 8                              # 伞杆的两头和半宽
cv2.line(pole, TOP, BASE, 255, int(HW * 2), cv2.LINE_AA)
# 左下那块发暖的灰白天空也被颜色规则算进来了：用 GrabCut 再分一次（黄条纹肯定是伞，偏灰的先当背景）
gc = np.full((H, W), cv2.GC_BGD, np.uint8)
gc[cv2.dilate(can, np.ones((9, 9), np.uint8)) > 0] = cv2.GC_PR_BGD
gc[(can > 0) & ((r - b) > 22)] = cv2.GC_PR_FGD
gc[(can > 0) & ((r - b) > 60)] = cv2.GC_FGD
cv2.grabCut(np.asarray(src)[..., ::-1].copy(), gc, None, np.zeros((1, 65)), np.zeros((1, 65)), 6, cv2.GC_INIT_WITH_MASK)
can = np.where((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
can = cv2.morphologyEx(can, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
n, lab, st, _ = cv2.connectedComponentsWithStats(can)
big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])); can = np.where(lab == big, 255, 0).astype(np.uint8)
cnt, _ = cv2.findContours(can, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
can = np.zeros_like(can); cv2.drawContours(can, cnt, -1, 255, -1)
mask = np.maximum(can, pole)
mask = cv2.GaussianBlur(mask, (0, 0), 1.0)
out = np.dstack([np.asarray(src), mask]).astype(np.uint8)
ys, xs = np.where(mask > 8); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
Image.fromarray(out[y0:y1, x0:x1]).save('assets/beach/umbrella.png', optimize=True)
print('umbrella', x1 - x0, y1 - y0, 'pole base x', BASE[0] - x0, 'pole top', TOP[0] - x0, TOP[1] - y0)
