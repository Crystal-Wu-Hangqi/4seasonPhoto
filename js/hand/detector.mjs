// 手部关键点识别（MediaPipe Hand Landmarker），主线程和 Worker 共用这一份，全部在设备内运行。
// 改自 ~/Projects/Christmas-Photo-Booth/dist/detector.mjs（去掉了人脸，只认一只手）。
// visionUrl：以 / 结尾的 vendor/vision 目录绝对地址；makeCanvas：Worker 里传入，用来创建 OffscreenCanvas。
export async function createDetector(visionUrl, makeCanvas) {
  const { FilesetResolver, HandLandmarker } = await import(visionUrl + 'vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(visionUrl.replace(/\/$/, ''));
  const hand = await HandLandmarker.createFromOptions(files, {
    runningMode: 'VIDEO',
    ...(makeCanvas ? { canvas: makeCanvas() } : {}),
    baseOptions: { modelAssetPath: visionUrl + 'hand_landmarker.task', delegate: 'CPU' },
    numHands: 1, minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5,
  });
  let clock = 0;                                    // 模型要求时间戳严格递增
  const stamp = () => (clock = Math.max(clock + 1, Math.round(performance.now())));
  return {
    detect(source) { return hand.detectForVideo(source, stamp()).landmarks?.[0] || null; },   // 21 个点 {x,y,z}，没有手时为 null
    close() { hand.close(); },
  };
}
