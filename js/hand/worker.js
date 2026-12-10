'use strict';

// 在后台线程跑手部识别，不卡住画面。改自 ~/Projects/Christmas-Photo-Booth/dist/tracking-worker.js。
// 必须是经典 Worker：识别库用 importScripts 加载 WASM，模块 Worker 里没有这个函数。
let detector;

self.onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try {
      const { createDetector } = await import(data.detectorUrl);
      const makeCanvas = typeof OffscreenCanvas === 'function' ? () => new OffscreenCanvas(1, 1) : undefined;   // 不给的话 Safari 的 Worker 里会去找 document
      detector = await createDetector(data.visionUrl, makeCanvas);
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'failed', message: String(error?.message || error) });
    }
    return;
  }
  if (data.type === 'detect') {
    try {
      self.postMessage({ type: 'result', id: data.id, hand: detector.detect(data.bitmap) });
    } catch (error) {
      self.postMessage({ type: 'error', id: data.id, message: String(error?.message || error) });
    } finally {
      data.bitmap.close?.();
    }
  }
};
