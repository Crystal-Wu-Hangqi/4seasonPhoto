# 用法：python front.py <目录> [cx cy rx ry]
# 从 body4.png（开口最大的那个）做出 front.png：只留开口前沿以下的部分，画在照片上面，照片就像从椰子里滑出来。
import sys, numpy as np, cv2
from PIL import Image
d = sys.argv[1]
cx, cy, rx, ry = [int(v) for v in sys.argv[2:6]] if len(sys.argv) > 5 else (210, 110, 117, 40)   # 开口（椰子水面）的椭圆
im = np.array(Image.open(f'{d}/body4.png'))
el = np.zeros(im.shape[:2], np.uint8); cv2.ellipse(el, (cx, cy), (rx, ry), 0, 0, 360, 1, -1)
keep = (1 - el).astype(np.float32); keep[:cy] = 0
keep = cv2.GaussianBlur(keep, (0, 0), 0.8)
out = im.copy(); out[..., 3] = (out[..., 3] * keep).astype(np.uint8)
Image.fromarray(out).save(f'{d}/front.png')

hsv = cv2.cvtColor(im[..., :3], cv2.COLOR_RGB2HSV)
print('col210 sat', hsv[80:180:4, 210, 1].tolist()); print('row127 sat', hsv[127, 80:340:8, 1].tolist())
