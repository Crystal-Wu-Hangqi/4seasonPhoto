# 椰子素材

来自一张“青椰子一步步被削开”的图（`source.webp`，自带透明背景，用户提供；公开发布前请确认这张图的使用授权）。

- `body0.png`–`body4.png`：五个阶段的椰子身（完整 → 削掉青皮顶 → 削掉白椰尖 → 开小口 → 开大口）。同一个 420×480 的画布，底部对齐；原图里五个椰子大小不一，`cut.py` 已按最宽处统一成一样宽（盖子跟着缩放），互相替换时不会忽大忽小。
- `lid1.png`–`lid4.png`：每一步削下来的盖子，按各自大小裁好。
- `front.png`：`body4.png` 里开口前沿以下的那一半。画在照片上面，照片就像是从椰子里面滑出来的。

重新生成（需要 Python + numpy + opencv + Pillow）：

    python cut.py source.webp .     # 拆出 body0–4、lid1–4，并打印每个阶段椰子顶的位置和盖子大小
    python front.py .               # 由 body4.png 做 front.png；开口椭圆是手工量的，可在后面跟 cx cy rx ry 改

换图后要把 `cut.py` 打印的数字填到 `js/scenes/summer.js` 开头的 `TOPS`、`LID_SIZE` 里。
