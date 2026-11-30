// 摄像头 + MediaPipe HandLandmarker + 手势判断
const TV_VER = '0.10.14';
const TV_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TV_VER}/vision_bundle.mjs`;
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TV_VER}/wasm`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const GESTURE_NAMES = {
  none: '未检测到手', open: '张开五指', fist: '握拳', pinch: '捏合', point: '食指指向',
  swipe: '手掌横挥', push: '张开五指前推', circle: '食指逆时针画圈', other: '其他手势',
};

function classify(lm) {
  const w = lm[0];
  const ext = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([t, p]) => d2(lm[t], w) > d2(lm[p], w) * 1.12);
  const size = d2(lm[0], lm[9]);
  const n = ext.filter(Boolean).length;
  if (d2(lm[4], lm[8]) < size * 0.3 && !ext[2] && !ext[3]) return 'pinch';
  if (n === 0) return 'fist';
  if (n >= 4) return 'open';
  if (ext[0] && !ext[1] && !ext[2]) return 'point';
  return 'other';
}

// 把手部数据变成法术指令，调 game 的接口
export class GestureBrain {
  constructor(game) {
    this.game = game;
    this.palmHist = [];   // {x,y,t,size}
    this.tipHist = [];    // {x,y,t}
    this.cutCooldown = 0;
    this.circleCooldown = 0;
    this.openSince = 0;
    this.lastSpellText = '';
  }

  update(lm, now) {
    const g = this.game;
    g.setLandmarks && g.setLandmarks(lm);
    if (!lm) {
      this.palmHist = []; this.tipHist = []; this.openSince = 0;
      g.setFire(false); g.setBlackHole(false);
      g.setHandPointer(null);
      g.setGestureText(GESTURE_NAMES.none);
      return;
    }
    const W = g.W, H = g.H;
    const toScreen = p => ({ x: (1 - p.x) * W, y: p.y * H });
    const palmIdx = [0, 5, 9, 13, 17];
    const palm = palmIdx.reduce((a, i) => { const s = toScreen(lm[i]); a.x += s.x / 5; a.y += s.y / 5; return a; }, { x: 0, y: 0 });
    const size = d2(lm[0], lm[9]);
    const tip = toScreen(lm[8]);
    const kind = classify(lm);

    this.palmHist.push({ ...palm, t: now, size });
    this.palmHist = this.palmHist.filter(p => now - p.t < 300);
    g.setHandPointer(kind === 'point' ? tip : palm);

    // 1. 横挥：250ms 内手掌移动超过屏宽 22%
    const old = this.palmHist.find(p => now - p.t < 250) || this.palmHist[0];
    const dx = palm.x - old.x, dy = palm.y - old.y;
    if (now > this.cutCooldown && Math.hypot(dx, dy) > W * 0.22 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      this.cutCooldown = now + 700;
      g.cut(old, palm);
      g.setGestureText(GESTURE_NAMES.swipe);
      this.openSince = 0;
      return;
    }
    const swiping = Math.hypot(dx, dy) > W * 0.08;

    // 2. 张开五指前推 → 火焰（手掌变大 10% 或稳住 0.25 秒即触发，张开期间持续喷火）
    if (kind === 'open' && !swiping) {
      if (!this.openSince) this.openSince = now;
      const grow = this.palmHist[0] ? size / this.palmHist[0].size : 1;
      if (grow > 1.1 || now - this.openSince > 250 || g.fireOn) {
        g.setFire(true, palm.x, palm.y);
        g.setGestureText(GESTURE_NAMES.push);
      } else g.setGestureText(GESTURE_NAMES.open);
    } else {
      this.openSince = 0;
      g.setFire(false);
    }

    // 3. 握拳 / 捏合 → 黑洞
    if (kind === 'fist' || kind === 'pinch') {
      g.setBlackHole(true, palm.x, palm.y);
      g.setGestureText(GESTURE_NAMES[kind]);
    } else g.setBlackHole(false);

    // 4. 食指逆时针画圈 → 时间倒流
    if (kind === 'point') {
      this.tipHist.push({ ...tip, t: now });
      this.tipHist = this.tipHist.filter(p => now - p.t < 1600);
      g.setGestureText(GESTURE_NAMES.point);
      g.setTrail(this.tipHist);
      if (now > this.circleCooldown && this.tipHist.length > 10) {
        const cx = this.tipHist.reduce((a, p) => a + p.x, 0) / this.tipHist.length;
        const cy = this.tipHist.reduce((a, p) => a + p.y, 0) / this.tipHist.length;
        const xs = this.tipHist.map(p => p.x), ys = this.tipHist.map(p => p.y);
        const span = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
        let sum = 0;
        for (let i = 1; i < this.tipHist.length; i++) {
          let a = Math.atan2(this.tipHist[i].y - cy, this.tipHist[i].x - cx) - Math.atan2(this.tipHist[i - 1].y - cy, this.tipHist[i - 1].x - cx);
          if (a > Math.PI) a -= Math.PI * 2;
          if (a < -Math.PI) a += Math.PI * 2;
          sum += a;
        }
        // 屏幕坐标 y 向下，角度累计为负 = 视觉上逆时针
        if (span > W * 0.06 && sum < -Math.PI * 1.6) {
          this.circleCooldown = now + 1500;
          this.tipHist = [];
          g.rewind();
          g.setGestureText(GESTURE_NAMES.circle);
        }
      }
    } else {
      this.tipHist = [];
      g.setTrail(null);
      if (!['open', 'fist', 'pinch'].includes(kind)) g.setGestureText(GESTURE_NAMES[kind]);
    }
  }
}

export async function startCamera({ video, overlay, onLandmarks, onStatus }) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('当前浏览器不支持摄像头（需要 https 或 localhost）');
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
  } catch (e) {
    if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw new Error('摄像头授权被拒绝');
    if (e && e.name === 'NotFoundError') throw new Error('没有找到摄像头');
    throw new Error('摄像头打开失败：' + (e && e.message || e));
  }
  video.srcObject = stream;
  await video.play();
  onStatus && onStatus('正在加载手部识别模型…');

  const { FilesetResolver, HandLandmarker } = await import(TV_URL);
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  let landmarker;
  try {
    landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 1,
    });
  } catch (e) {
    landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 1,
    });
  }
  onStatus && onStatus('');

  const octx = overlay.getContext('2d');
  let lastVideoTime = -1;
  const loop = () => {
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      const now = performance.now();
      const res = landmarker.detectForVideo(video, now);
      const lm = res.landmarks && res.landmarks[0];
      overlay.width = video.videoWidth; overlay.height = video.videoHeight;
      octx.clearRect(0, 0, overlay.width, overlay.height);
      if (lm) drawSkeleton(octx, lm, overlay.width, overlay.height);
      onLandmarks(lm || null, now);
    }
    requestAnimationFrame(loop);
  };
  loop();
}

function drawSkeleton(ctx, lm, w, h) {
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(120, 220, 255, 0.9)';
  for (const [a, b] of BONES) {
    ctx.beginPath(); ctx.moveTo(lm[a].x * w, lm[a].y * h); ctx.lineTo(lm[b].x * w, lm[b].y * h); ctx.stroke();
  }
  for (let i = 0; i < lm.length; i++) {
    ctx.fillStyle = [4, 8, 12, 16, 20].includes(i) ? '#ffd27a' : '#ffffff';
    ctx.beginPath(); ctx.arc(lm[i].x * w, lm[i].y * h, 4, 0, Math.PI * 2); ctx.fill();
  }
}
