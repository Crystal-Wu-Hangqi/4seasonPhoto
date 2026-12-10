秋天场景用的枫叶贴图：`1.png` … `10.png`，透明背景，512×512，一张图一整片叶子（连叶柄），红、橙、黄都有。

- `source.webp`：原图，一张图里排着 10 片叶子。
- `cut.py`：把原图切成 10 张。`python cut.py source.webp .`（需要 Pillow、numpy、opencv）。

叶子保持原色，不染色；叶柄是图里自带的，代码不再另画。换图时把 `js/scenes/autumn.js` 里的 `LEAF_COUNT` 一起改掉；图片缺失时秋天会用代码画的叶子顶上。
