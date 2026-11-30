// 摄像头手势魔法 - 主场景（Canvas 2D）
import { GestureBrain, startCamera } from './hand.js';

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const rot = (x, y, a) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) });

const game = {
  W: 0, H: 0, groundY: 0,
  bg: null, tex: null,
  pieces: [], particles: [], slashes: [], history: [],
  fireOn: false, handFire: false, fireX: 0, fireY: 0, keyFireUntil: 0,
  hole: { on: false, hand: false, x: 0, y: 0, s: 0, keyUntil: 0 },
  rewinding: false, rewindT: 0, lastCut: -1e9,
  shake: 0, pointer: null, trail: null, mouse: null,
  gestureText: '等待中', spellText: '无',

  setGestureText(t) { this.gestureText = t; },
  setHandPointer(p) { this.pointer = p; },
  setTrail(t) { this.trail = t; },
  setFire(on, x, y) { this.handFire = on; if (on) { this.fireX = x; this.fireY = y; } },
  setBlackHole(on, x, y) { this.hole.hand = on; if (on) { this.hole.x = x; this.hole.y = y; } },
};

// ---------- 场景构建 ----------
function buildBackground() {
  const { W, H, groundY } = game;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#060818'); sky.addColorStop(0.55, '#141a44'); sky.addColorStop(1, '#2b1f4a');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(255,255,255,${rand(0.2, 0.9)})`;
    g.fillRect(rand(0, W), rand(0, groundY * 0.8), rand(0.6, 1.8), rand(0.6, 1.8));
  }
  const moon = g.createRadialGradient(W * 0.8, H * 0.18, 10, W * 0.8, H * 0.18, 120);
  moon.addColorStop(0, 'rgba(255,240,210,1)'); moon.addColorStop(0.3, 'rgba(255,230,190,0.9)'); moon.addColorStop(0.32, 'rgba(255,220,180,0.25)'); moon.addColorStop(1, 'rgba(255,220,180,0)');
  g.fillStyle = moon; g.beginPath(); g.arc(W * 0.8, H * 0.18, 120, 0, Math.PI * 2); g.fill();
  // 远景天际线
  for (const [shade, hMax, alpha] of [['#1b1e3e', 0.42, 1], ['#11132b', 0.3, 1]]) {
    let x = 0;
    while (x < W) {
      const w = rand(40, 110), h = rand(0.08, hMax) * H;
      g.fillStyle = shade; g.fillRect(x, groundY - h, w, h);
      g.globalAlpha = alpha;
      for (let wy = groundY - h + 10; wy < groundY - 8; wy += 14)
        for (let wx = x + 6; wx < x + w - 6; wx += 12)
          if (Math.random() < 0.12) { g.fillStyle = 'rgba(255,210,120,0.55)'; g.fillRect(wx, wy, 4, 6); }
      g.globalAlpha = 1;
      x += w + rand(2, 12);
    }
  }
  const ground = g.createLinearGradient(0, groundY, 0, H);
  ground.addColorStop(0, '#1a1530'); ground.addColorStop(1, '#07060f');
  g.fillStyle = ground; g.fillRect(0, groundY, W, H - groundY);
  g.strokeStyle = 'rgba(150,130,255,0.35)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, groundY); g.lineTo(W, groundY); g.stroke();
  return c;
}

function buildTower() {
  const { W, H, groundY } = game;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const bw = Math.min(260, W * 0.2), bh = Math.min(H * 0.66, groundY - 60);
  const x0 = W * 0.55 - bw / 2, y0 = groundY - bh;
  const body = g.createLinearGradient(x0, 0, x0 + bw, 0);
  body.addColorStop(0, '#3a4a8a'); body.addColorStop(0.5, '#5767ad'); body.addColorStop(1, '#2a3366');
  g.fillStyle = body; g.fillRect(x0, y0, bw, bh);
  // 塔顶
  g.fillStyle = '#2f3b78'; g.fillRect(x0 + bw * 0.2, y0 - 30, bw * 0.6, 30);
  g.fillStyle = '#ff5a6a'; g.fillRect(x0 + bw / 2 - 2, y0 - 80, 4, 50);
  g.beginPath(); g.arc(x0 + bw / 2, y0 - 82, 5, 0, Math.PI * 2); g.fill();
  // 窗户
  for (let wy = y0 + 16; wy < groundY - 30; wy += 22)
    for (let wx = x0 + 14; wx < x0 + bw - 22; wx += 24) {
      const lit = Math.random() < 0.55;
      g.fillStyle = lit ? `rgba(255,${Math.floor(rand(190, 230))},${Math.floor(rand(110, 160))},0.95)` : 'rgba(20,26,60,0.9)';
      g.fillRect(wx, wy, 12, 12);
    }
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x0, y0, 6, bh);
  g.fillStyle = '#ffd27a'; g.fillRect(x0 + bw / 2 - 18, groundY - 34, 36, 34);
  game.tex = c;
  const poly = [{ x: x0, y: y0 - 90 }, { x: x0 + bw, y: y0 - 90 }, { x: x0 + bw, y: groundY }, { x: x0, y: groundY }];
  game.pieces = [makePiece(poly, 0, 0, 0)];
  game.particles = []; game.slashes = []; game.history = [];
}

function centroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], f = p.x * q.y - q.x * p.y;
    a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-6) return { x: poly[0].x, y: poly[0].y, area: 0 };
  return { x: cx / (6 * a), y: cy / (6 * a), area: Math.abs(a) };
}

function makePiece(poly, dx, dy, a) {
  const c = centroid(poly);
  return { poly, cx: c.x, cy: c.y, area: c.area, dx, dy, a, vx: 0, vy: 0, va: 0, free: false, burn: 0 };
}

// 纹理坐标 -> 世界坐标
function toWorld(p, q) { const r = rot(q.x - p.cx, q.y - p.cy, p.a); return { x: r.x + p.cx + p.dx, y: r.y + p.cy + p.dy }; }
function toTex(p, w) { const r = rot(w.x - p.cx - p.dx, w.y - p.cy - p.dy, -p.a); return { x: r.x + p.cx, y: r.y + p.cy }; }

function clipHalf(poly, a, b, sign) {
  const side = q => sign * ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x));
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
    if (sp >= 0) out.push(p);
    if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
  }
  return out;
}

// ---------- 法术 ----------
game.cut = function (p1, p2) {
  if (this.rewinding) return;
  const dir = { x: p2.x - p1.x, y: p2.y - p1.y }, len = Math.hypot(dir.x, dir.y) || 1;
  const u = { x: dir.x / len, y: dir.y / len };
  const A = { x: p1.x - u.x * 4000, y: p1.y - u.y * 4000 }, B = { x: p1.x + u.x * 4000, y: p1.y + u.y * 4000 };
  const next = [];
  let hit = false;
  for (const p of this.pieces) {
    const ta = toTex(p, A), tb = toTex(p, B);
    const L = clipHalf(p.poly, ta, tb, 1), R = clipHalf(p.poly, ta, tb, -1);
    const cl = L.length > 2 ? centroid(L) : { area: 0 }, cr = R.length > 2 ? centroid(R) : { area: 0 };
    if (cl.area < 80 || cr.area < 80) { next.push(p); continue; }
    hit = true;
    for (const [poly, c] of [[L, cl], [R, cr]]) {
      const off = rot(c.x - p.cx, c.y - p.cy, p.a);
      const child = makePiece(poly, off.x + p.cx - c.x + p.dx, off.y + p.cy - c.y + p.dy, p.a);
      child.burn = p.burn; child.free = true;
      child.vx = p.vx; child.vy = p.vy; child.va = p.va;
      const wc = toWorld(child, { x: child.cx, y: child.cy });
      // 切口上方那块顺着切口滑出去
      const lineY = Math.abs(u.x) > 0.05 ? p1.y + (wc.x - p1.x) * u.y / u.x : -1e9;
      const above = wc.y < lineY;
      const n = { x: -u.y, y: u.x };
      const sideSign = Math.sign(n.x * (wc.x - p1.x) + n.y * (wc.y - p1.y)) || 1;
      child.vx += n.x * sideSign * 1.5; child.vy += n.y * sideSign * 1.5;
      if (above) { const sl = u.y > 0 ? 1 : -1; child.vx += u.x * sl * 3.5; child.vy += -2; child.va += rand(-0.012, 0.012) + u.x * sl * 0.008; }
      next.push(child);
    }
  }
  this.pieces = next;
  this.slashes.push({ a: A, b: B, p1, p2, t: 0 });
  this.lastCut = performance.now();
  if (hit) {
    this.shake = 18;
    for (let i = 0; i < 120; i++) {
      const t = rand(-0.3, 1.3);
      this.particles.push({ x: p1.x + dir.x * t, y: p1.y + dir.y * t, vx: rand(-4, 4) + u.x * rand(2, 8), vy: rand(-6, 2), life: rand(30, 70), max: 70, kind: 'spark', size: rand(1, 3) });
    }
  }
};

game.rewind = function () {
  if (this.rewinding || this.history.length < 2) return;
  this.rewinding = true; this.rewindT = 0;
  this.handFire = false; this.keyFireUntil = 0; this.hole.hand = false; this.hole.keyUntil = 0;
};

function snapshot() {
  return game.pieces.map(p => ({ ...p }));
}

// ---------- 主循环 ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(2, (now - last) / 16.67); last = now;
  update(dt, now);
  draw(now);
  requestAnimationFrame(frame);
}

function update(dt, now) {
  const g = game;
  g.fireOn = !g.rewinding && (g.handFire || now < g.keyFireUntil);
  const h = g.hole;
  h.on = !g.rewinding && (h.hand || now < h.keyUntil);
  h.s += ((h.on ? 1 : 0) - h.s) * 0.08 * dt;

  if (g.rewinding) {
    g.rewindT += dt;
    const step = Math.max(2, Math.ceil(g.history.length / 120));
    let snap;
    for (let i = 0; i < step && g.history.length > 1; i++) snap = g.history.pop();
    if (snap) g.pieces = snap.map(p => ({ ...p }));
    for (const pt of g.particles) { pt.life -= 3 * dt; }
    if (g.rewindT % 6 < dt) g.particles.push({ x: g.W / 2, y: g.H / 2, r: 10, kind: 'ring', life: 60, max: 60 });
    if (g.history.length <= 1) {
      g.pieces = (g.history.pop() || snap || g.pieces).map(p => ({ ...p }));
      g.rewinding = false;
      g.history = [];
    }
  } else {
    // 火焰
    if (g.fireOn) {
      const target = g.pieces[0] ? toWorld(g.pieces[0], { x: g.pieces[0].cx, y: g.pieces[0].cy }) : { x: g.W / 2, y: g.H / 2 };
      const ang = Math.atan2(target.y - g.fireY, target.x - g.fireX);
      for (let i = 0; i < 14; i++) {
        const a = ang + rand(-0.22, 0.22), sp = rand(9, 17);
        g.particles.push({ x: g.fireX + rand(-8, 8), y: g.fireY + rand(-8, 8), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(35, 60), max: 60, kind: 'fire', size: rand(8, 16) });
      }
      g.shake = Math.max(g.shake, 3);
    }
    // 黑洞
    if (h.s > 0.05) {
      g.shake = Math.max(g.shake, 4 * h.s);
      if (h.on && Math.random() < 0.9) {
        const a = rand(0, Math.PI * 2), r = rand(250, 600);
        g.particles.push({ x: h.x + Math.cos(a) * r, y: h.y + Math.sin(a) * r, vx: -Math.sin(a) * 3, vy: Math.cos(a) * 3, life: 200, max: 200, kind: 'dust', size: rand(1, 2.5) });
      }
      for (const p of g.pieces) {
        const c = toWorld(p, { x: p.cx, y: p.cy });
        const dx = h.x - c.x, dy = h.y - c.y, d = Math.hypot(dx, dy) + 1;
        if (d < 700 && h.on) {
          p.free = true;
          const f = Math.min(1.2, 120 / d) * h.s * (8000 / (p.area + 8000));
          p.vx += (dx / d) * f * dt + (-dy / d) * f * 0.6 * dt; p.vy += (dy / d) * f * dt + (dx / d) * f * 0.6 * dt;
          p.va += 0.002 * h.s * dt;
          if (Math.random() < 0.25 * h.s) {
            const q = toWorld(p, p.poly[Math.floor(Math.random() * p.poly.length)]);
            g.particles.push({ x: q.x + rand(-20, 20), y: q.y + rand(-20, 20), vx: 0, vy: 0, life: 200, max: 200, kind: 'debris', size: rand(2, 5), col: Math.random() < 0.4 ? '#ffd27a' : '#5767ad' });
          }
        }
      }
    }
    // 碎块物理
    for (const p of g.pieces) {
      if (!p.free) continue;
      p.vy += 0.35 * dt * (1 - h.s * 0.9);
      p.vx *= 0.995; p.vy *= 0.995; p.va *= 0.995;
      if (h.s > 0.05) { p.vx *= 0.97; p.vy *= 0.97; }
      p.dx += p.vx * dt; p.dy += p.vy * dt; p.a += p.va * dt;
      let maxY = -1e9;
      for (const q of p.poly) maxY = Math.max(maxY, toWorld(p, q).y);
      if (maxY > g.groundY) {
        p.dy -= maxY - g.groundY;
        if (p.vy > 3) g.shake = Math.max(g.shake, p.vy * 1.2);
        p.vy *= -0.25; p.vx *= 0.85; p.va *= 0.6;
      }
    }
    g.history.push(snapshot());
    if (g.history.length > 900) g.history.shift();
  }

  // 粒子
  const firePts = [];
  for (const pt of g.particles) {
    pt.life -= dt;
    if (pt.kind === 'ring') { pt.r += 14 * dt; continue; }
    if (h.s > 0.05 && (pt.kind === 'dust' || pt.kind === 'debris' || pt.kind === 'spark' || pt.kind === 'fire')) {
      const dx = h.x - pt.x, dy = h.y - pt.y, d = Math.hypot(dx, dy) + 1;
      const f = Math.min(3, 900 / d) * h.s * 0.35;
      pt.vx += (dx / d * f + (-dy / d) * f * 0.9) * dt; pt.vy += (dy / d * f + (dx / d) * f * 0.9) * dt;
      pt.vx *= 0.985; pt.vy *= 0.985;
      if (d < 22 * h.s + 6) pt.life = 0;
    }
    if (pt.kind === 'spark' || pt.kind === 'ember') pt.vy += 0.2 * dt;
    if (pt.kind === 'fire') { pt.vy -= 0.12 * dt; pt.vx *= 0.97; pt.vy *= 0.97; pt.size += 0.6 * dt; firePts.push(pt); }
    pt.x += pt.vx * dt; pt.y += pt.vy * dt;
  }
  // 火焰点燃建筑
  if (firePts.length && !g.rewinding) {
    for (const p of g.pieces) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const q of p.poly) { const w = toWorld(p, q); x0 = Math.min(x0, w.x); y0 = Math.min(y0, w.y); x1 = Math.max(x1, w.x); y1 = Math.max(y1, w.y); }
      for (let i = 0; i < firePts.length; i += 3) {
        const f = firePts[i];
        if (f.x > x0 && f.x < x1 && f.y > y0 && f.y < y1) {
          p.burn = Math.min(1, p.burn + 0.0025);
          f.vx *= 0.6; f.vy -= 0.8;
          if (Math.random() < 0.08) g.particles.push({ x: f.x, y: f.y, vx: rand(-2, 2), vy: rand(-5, -1), life: rand(40, 90), max: 90, kind: 'ember', size: rand(1, 2.5) });
        }
      }
    }
  }
  for (const p of g.pieces) if (p.burn > 0.3 && Math.random() < p.burn * 0.15 && !g.rewinding) {
    const q = toWorld(p, p.poly[Math.floor(Math.random() * p.poly.length)]);
    const c = toWorld(p, { x: p.cx, y: p.cy });
    const t = Math.random();
    g.particles.push({ x: c.x + (q.x - c.x) * t, y: c.y + (q.y - c.y) * t, vx: rand(-0.5, 0.5), vy: rand(-2.5, -1), life: rand(25, 45), max: 45, kind: 'fire', size: rand(5, 10) });
  }
  g.particles = g.particles.filter(pt => pt.life > 0 && pt.x > -400 && pt.x < g.W + 400 && pt.y < g.H + 200);
  if (g.particles.length > 2500) g.particles.splice(0, g.particles.length - 2500);
  for (const s of g.slashes) s.t += dt;
  g.slashes = g.slashes.filter(s => s.t < 30);
  g.shake *= 0.88;

  // HUD
  let spell = '无';
  if (g.rewinding) spell = '时间倒流';
  else if (h.on) spell = '黑洞吞噬';
  else if (g.fireOn) spell = '烈焰冲击';
  else if (now - g.lastCut < 900) spell = '空间斩';
  if (spell !== g.spellText) { g.spellText = spell; $('hud-spell').textContent = spell; }
  if ($('hud-gesture').textContent !== g.gestureText) $('hud-gesture').textContent = g.gestureText;
}

function draw(now) {
  const g = game, { W, H } = g, h = g.hole;
  ctx.save();
  if (g.shake > 0.5) ctx.translate(rand(-g.shake, g.shake) * 0.6, rand(-g.shake, g.shake) * 0.6);
  ctx.drawImage(g.bg, 0, 0);

  // 黑洞的引力透镜暗场
  if (h.s > 0.02) {
    const r = 260 * h.s;
    const grd = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, r * 2.2);
    grd.addColorStop(0, `rgba(0,0,0,${0.85 * h.s})`); grd.addColorStop(0.4, `rgba(40,10,70,${0.45 * h.s})`); grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd; ctx.fillRect(h.x - r * 2.2, h.y - r * 2.2, r * 4.4, r * 4.4);
  }

  // 建筑碎块
  for (const p of g.pieces) {
    ctx.save();
    ctx.translate(p.cx + p.dx, p.cy + p.dy); ctx.rotate(p.a); ctx.translate(-p.cx, -p.cy);
    ctx.beginPath(); p.poly.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath();
    ctx.save(); ctx.clip();
    ctx.drawImage(g.tex, 0, 0);
    if (p.burn > 0) {
      ctx.fillStyle = `rgba(25,8,0,${p.burn * 0.75})`; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,90,20,${p.burn * (0.18 + 0.1 * Math.sin(now / 90))})`; ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
    if (p.free) { ctx.strokeStyle = 'rgba(160,200,255,0.45)'; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.restore();
  }

  // 粒子（加色混合）
  ctx.globalCompositeOperation = 'lighter';
  for (const pt of g.particles) {
    const k = pt.life / pt.max;
    if (pt.kind === 'fire') {
      const r = pt.size;
      const col = k > 0.7 ? `255,240,180` : k > 0.4 ? `255,150,40` : `200,50,20`;
      const grd = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r);
      grd.addColorStop(0, `rgba(${col},${0.55 * k})`); grd.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = grd; ctx.fillRect(pt.x - r, pt.y - r, r * 2, r * 2);
    } else if (pt.kind === 'spark' || pt.kind === 'ember') {
      ctx.strokeStyle = pt.kind === 'spark' ? `rgba(190,230,255,${k})` : `rgba(255,170,60,${k})`;
      ctx.lineWidth = pt.size; ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(pt.x - pt.vx * 2, pt.y - pt.vy * 2); ctx.stroke();
    } else if (pt.kind === 'dust') {
      ctx.fillStyle = `rgba(200,160,255,${Math.min(1, k * 2)})`; ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
    } else if (pt.kind === 'debris') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = pt.col; ctx.globalAlpha = Math.min(1, k * 2);
      ctx.fillRect(pt.x, pt.y, pt.size, pt.size); ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'lighter';
    } else if (pt.kind === 'ring') {
      ctx.strokeStyle = `rgba(110,200,255,${k * 0.6})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // 黑洞本体
  if (h.s > 0.02) {
    const r = 46 * h.s;
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = `rgba(${i === 1 ? '255,150,60' : '170,110,255'},${0.5 * h.s})`;
      ctx.lineWidth = 6 - i * 1.5;
      ctx.beginPath(); ctx.ellipse(h.x, h.y, r * (2.4 + i * 0.5), r * (0.7 + i * 0.15), -0.3, now / (300 + i * 120), now / (300 + i * 120) + Math.PI * 1.4); ctx.stroke();
    }
    const halo = ctx.createRadialGradient(h.x, h.y, r * 0.9, h.x, h.y, r * 2);
    halo.addColorStop(0, `rgba(255,190,120,${0.9 * h.s})`); halo.addColorStop(0.3, `rgba(180,90,255,${0.5 * h.s})`); halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(h.x, h.y, r * 2, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
  }

  // 斩击光痕
  for (const s of g.slashes) {
    const k = 1 - s.t / 30;
    ctx.strokeStyle = `rgba(200,235,255,${k})`; ctx.lineWidth = 10 * k + 1; ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(120,200,255,1)'; ctx.shadowBlur = 30;
    ctx.beginPath(); ctx.moveTo(s.a.x, s.a.y); ctx.lineTo(s.b.x, s.b.y); ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // 手指轨迹 & 手位置
  if (g.trail && g.trail.length > 1) {
    ctx.strokeStyle = 'rgba(120,220,255,0.8)'; ctx.lineWidth = 4;
    ctx.beginPath(); g.trail.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
  }
  if (g.pointer) {
    const grd = ctx.createRadialGradient(g.pointer.x, g.pointer.y, 0, g.pointer.x, g.pointer.y, 40);
    grd.addColorStop(0, 'rgba(160,220,255,0.9)'); grd.addColorStop(1, 'rgba(160,220,255,0)');
    ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(g.pointer.x, g.pointer.y, 40, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();

  // 时间倒流滤镜
  if (g.rewinding) {
    ctx.fillStyle = 'rgba(40,120,255,0.16)'; ctx.fillRect(0, 0, W, H);
    for (let y = (now / 4) % 6; y < H; y += 6) { ctx.fillStyle = 'rgba(150,200,255,0.05)'; ctx.fillRect(0, y, W, 2); }
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-now / 200);
    ctx.strokeStyle = 'rgba(150,210,255,0.6)'; ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(0, -120); ctx.lineTo(0, -140); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, 150, 0, Math.PI * 2); ctx.stroke();
    ctx.rotate(now / 80); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -100); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(200,230,255,0.9)'; ctx.font = 'bold 48px "PingFang SC", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('时 间 倒 流', W / 2, H / 2 + 230);
  }
}

// ---------- 输入：鼠标/键盘模拟 ----------
let dragStart = null;
canvas.addEventListener('mousemove', e => { game.mouse = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('mousedown', e => { dragStart = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('mouseup', e => {
  if (dragStart && Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) > 60) {
    game.cut(dragStart, { x: e.clientX, y: e.clientY }); game.setGestureText('鼠标拖拽');
  }
  dragStart = null;
});

function towerCenter() {
  const p = game.pieces[0];
  return p ? toWorld(p, { x: p.cx, y: p.cy }) : { x: game.W / 2, y: game.H / 2 };
}

window.addEventListener('keydown', e => {
  const now = performance.now(), g = game;
  if (e.key === '1') {
    const c = towerCenter(), y = c.y + rand(-0.2, 0.15) * g.H, tilt = rand(-0.18, 0.18) * g.W;
    g.cut({ x: c.x - g.W * 0.3, y: y - tilt * 0.4 }, { x: c.x + g.W * 0.3, y: y + tilt * 0.4 });
    g.setGestureText('按键 1：模拟横挥');
  } else if (e.key === '2') {
    const m = g.mouse || { x: g.W * 0.12, y: g.groundY - g.H * 0.25 };
    g.fireX = m.x; g.fireY = m.y; g.keyFireUntil = now + 1800;
    g.setGestureText('按键 2：模拟推掌');
  } else if (e.key === '3') {
    const c = towerCenter(), m = g.mouse || { x: c.x - g.W * 0.25, y: g.H * 0.3 };
    g.hole.x = m.x; g.hole.y = m.y; g.hole.keyUntil = now + 3000;
    g.setGestureText('按键 3：模拟握拳');
  } else if (e.key === '4') {
    g.rewind(); g.setGestureText('按键 4：模拟画圈');
  } else if (e.key === 'r' || e.key === 'R') {
    buildTower(); g.setGestureText('已重置');
  }
});

function resize() {
  const dpr = 1;
  game.W = canvas.width = window.innerWidth * dpr;
  game.H = canvas.height = window.innerHeight * dpr;
  game.groundY = game.H * 0.86;
  game.bg = buildBackground();
  buildTower();
}
window.addEventListener('resize', resize);
resize();
requestAnimationFrame(frame);

// ---------- 启动 ----------
function toast(msg, ms = 6000) {
  const t = $('toast');
  if (!msg) { t.classList.add('hidden'); return; }
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); if (ms) toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

$('btn-mouse').addEventListener('click', () => {
  $('start').classList.add('hidden');
  $('hud-mode').textContent = '鼠标演示模式：按 1-4 触发法术';
  game.setGestureText('键盘 / 鼠标');
});

$('btn-cam').addEventListener('click', async () => {
  $('start').classList.add('hidden');
  $('hud-mode').textContent = '正在打开摄像头…';
  const brain = new GestureBrain(game);
  try {
    $('cam-box').classList.remove('hidden');
    await startCamera({
      video: $('cam'), overlay: $('cam-overlay'),
      onLandmarks: (lm, now) => brain.update(lm, now),
      onStatus: s => { if (s) $('hud-mode').textContent = s; },
    });
    $('hud-mode').textContent = '摄像头模式（按键 1-4 仍可用）';
  } catch (err) {
    console.warn('摄像头不可用，切换到鼠标模式：', err);
    $('cam-box').classList.add('hidden');
    $('hud-mode').textContent = '鼠标演示模式：按 1-4 触发法术';
    game.setGestureText('键盘 / 鼠标');
    toast(`${err.message || '摄像头不可用'}，已切换到鼠标演示模式：按 1-4 触发法术，拖拽鼠标可斩切。`);
  }
});
