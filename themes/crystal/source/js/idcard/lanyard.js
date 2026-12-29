/*!
 * Crystal · idcard/lanyard.js  (v9 · Noir Titanium · DOM-Free / Worker-Safe)
 *   - 480Hz 亚步长 XPBD 真实物理引擎
 *   - 进场从上方落入 + 阻尼轻摆 ~1.0s，静止后桌面与移动端均进入真 0fps 休眠
 *   - 桌面悬停 ±6° 物理微倾（约 150ms 阻尼跟随）
 *   - 黑色哑光尼龙织带（256×1024 color + roughnessMap）+ 白色高对比织字 (#F5F6F8) + 5px 银灰织边线 (#8E95A2)
 */
import * as THREE from '../lib/three-idcard.min.js';
import {
  CARD_W,
  CARD_H,
  THICKNESS,
  BEVEL,
  EYELET_RADIUS,
  CLAMP_BODY,
  STRAP_WIDTH,
  HANG_Y,
  createOffscreenOrCanvas,
  buildClampGeometry,
  buildWeaveNormalTexture
} from './card-geometry.js';

export const JOINTS = 4;
const NODE_WEIGHT = 1 / 0.05;
const MAX_STEP = 1 / 480;
const ITERATIONS = 2;
const SAMPLES = 48;
const BAND_COLUMNS = [0, 0.07, 0.93, 1];
const BAND_BEND = [-0.95, -0.28, 0.28, 0.95];
export const FLIP_SPIN = 2.6;

const FONT_SANS = '-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",sans-serif';

const scratch = {
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  d: new THREE.Vector3(),
  e: new THREE.Vector3(),
  f: new THREE.Vector3(),
  g: new THREE.Vector3(),
  h: new THREE.Vector3(),
  i: new THREE.Vector3(),
  pin: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  r: new THREE.Quaternion()
};

function projectOutOfCardOBB(worldPt, bodyPos, bodyQ, invQ, awayLocalZ, margin, extraX, extraYTop) {
  const cx = CARD_W / 2 + (extraX || 0);
  const cyTop = CARD_H / 2 + (extraYTop || 0);
  const cyBot = CARD_H / 2 + (extraX || 0) * 0.5;
  const cz = THICKNESS / 2 + BEVEL;
  const local = scratch.h.copy(worldPt).sub(bodyPos).applyQuaternion(invQ);
  const qx = Math.max(-cx, Math.min(cx, local.x));
  const qy = Math.max(-cyBot, Math.min(cyTop, local.y));
  const qz = Math.max(-cz, Math.min(cz, local.z));
  const dx = local.x - qx;
  const dy = local.y - qy;
  const dz = local.z - qz;
  const dSq = dx * dx + dy * dy + dz * dz;
  if (dSq >= margin * margin) return false;
  if (dSq > 1e-10) {
    const scale = margin / Math.sqrt(dSq);
    local.set(qx + dx * scale, qy + dy * scale, qz + dz * scale);
  } else {
    const dTop = cyTop - local.y;
    const dBot = local.y + cyBot;
    const dLeft = local.x + cx;
    const dRight = cx - local.x;
    const dZ = cz - Math.abs(local.z);
    const zSign = Math.abs(local.z) > 0.012 ? (local.z >= 0 ? 1 : -1) : awayLocalZ;
    if (dTop <= dZ + 0.025 && dTop <= dLeft && dTop <= dRight && dTop <= dBot) {
      local.y = cyTop + margin;
    } else if (dZ <= dLeft && dZ <= dRight && dZ <= dBot) {
      local.z = zSign * (cz + margin);
    } else if (dLeft <= dRight && dLeft <= dBot) {
      local.x = -(cx + margin);
    } else if (dRight <= dBot) {
      local.x = cx + margin;
    } else {
      local.y = -(cyBot + margin);
    }
  }
  worldPt.copy(local).applyQuaternion(bodyQ).add(bodyPos);
  return true;
}

function applyInverseInertia(body, vec, out) {
  scratch.r.copy(body.quaternion).invert();
  out.copy(vec).applyQuaternion(scratch.r);
  out.set(
    out.x * body.inverseInertia.x,
    out.y * body.inverseInertia.y,
    out.z * body.inverseInertia.z
  );
  return out.applyQuaternion(body.quaternion);
}

function rotateBody(q, w) {
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  q.x += 0.5 * (w.x * qw + w.y * qz - w.z * qy);
  q.y += 0.5 * (w.y * qw + w.z * qx - w.x * qz);
  q.z += 0.5 * (w.z * qw + w.x * qy - w.y * qx);
  q.w += 0.5 * (-w.x * qx - w.y * qy - w.z * qz);
  q.normalize();
}

function bodyWeight(body, r, normal) {
  const rn = scratch.c.crossVectors(r, normal);
  return 1 / body.mass + rn.dot(applyInverseInertia(body, rn, scratch.d));
}

function pushBody(body, r, impulse) {
  body.position.addScaledVector(impulse, 1 / body.mass);
  rotateBody(body.quaternion, applyInverseInertia(body, scratch.e.crossVectors(r, impulse), scratch.f));
}

function solveSegment(sim, i, h, phys) {
  const nodes = sim.nodes;
  const body = sim.body;
  const a = nodes[i];
  const wa = i === 0 ? 0 : NODE_WEIGHT;
  const last = i === JOINTS - 1;
  const r = scratch.g;
  let b = nodes[i + 1];
  if (last) {
    r.copy(body.hang).applyQuaternion(body.quaternion);
    b = scratch.b.copy(body.position).add(r);
  }
  const delta = scratch.a.subVectors(b, a);
  const length = delta.length();
  const stretch = length - sim.rest;
  if (stretch <= 0 || length < 1e-9) return;
  const normal = delta.divideScalar(length);
  const wb = last ? bodyWeight(body, r, normal) : NODE_WEIGHT;
  const rate = (length - sim.lengths[i]) / h;
  const tension =
    phys.hold * Math.tanh((phys.stiffness * stretch) / phys.hold) +
    phys.spring * stretch +
    phys.bandDamping * Math.max(0, rate);
  const room = tension * h * h - sim.impulses[i];
  if (room <= 0) return;
  const lambda = Math.min(stretch / (wa + wb), room);
  sim.impulses[i] += lambda;
  if (wa) a.addScaledVector(normal, lambda * wa);
  if (last) pushBody(body, r, normal.multiplyScalar(-lambda));
  else b.addScaledVector(normal, -lambda * wb);
}

function solvePin(body, grab, target, h) {
  const r = scratch.g.copy(grab.local).applyQuaternion(body.quaternion);
  const delta = scratch.a.copy(target).sub(body.position).sub(r);
  const distance = delta.length();
  if (distance < 1e-9) return;
  const normal = delta.divideScalar(distance);
  const compliance = 0.00016 / (h * h);
  const lambda = distance / (bodyWeight(body, r, normal) + compliance);
  pushBody(body, r, normal.multiplyScalar(lambda));
}

export function createSimulation() {
  const makeVecs = function () {
    const arr = [];
    for (let i = 0; i <= JOINTS; i++) arr.push(new THREE.Vector3());
    return arr;
  };
  return {
    nodes: makeVecs(),
    previous: makeVecs(),
    velocities: makeVecs(),
    lengths: new Float64Array(JOINTS),
    impulses: new Float64Array(JOINTS),
    rest: 0.4,
    anchor: new THREE.Vector3(),
    body: {
      position: new THREE.Vector3(),
      previous: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      previousQuaternion: new THREE.Quaternion(),
      angular: new THREE.Vector3(),
      mass: 1,
      inverseInertia: new THREE.Vector3(1, 1, 1),
      hang: new THREE.Vector3(0, HANG_Y, 0)
    },
    grab: null,
    hover: { rx: 0, ry: 0, targetRx: 0, targetRy: 0 },
    turn: 0,
    twist: 0,
    twistRaw: 0,
    calm: 0
  };
}

export function configureSimulation(sim, strapLen) {
  sim.rest = strapLen / JOINTS;
  const body = sim.body;
  const t = THICKNESS + BEVEL * 2;
  body.mass = 1;
  body.inverseInertia.set(
    12 / (CARD_H * CARD_H + t * t),
    12 / (CARD_W * CARD_W + t * t),
    12 / (CARD_W * CARD_W + CARD_H * CARD_H)
  );
  body.hang.set(0, HANG_Y, 0);
}

/** 进场：无假 CSS 占位卡，真 3D 卡片直接轻盈落定轻摆（零双卡片闪变） */
export function placeHanging(sim, intro) {
  const { nodes, previous, velocities, body, anchor } = sim;
  nodes[0].copy(anchor);
  for (let i = 1; i <= JOINTS; i++) {
    nodes[i].copy(nodes[i - 1]);
    nodes[i].y -= sim.rest * (intro ? 0.96 : 1);
  }
  body.quaternion.identity();
  body.hang.set(0, HANG_Y, 0);
  const offset = scratch.a.copy(body.hang).applyQuaternion(body.quaternion);
  body.position.copy(nodes[JOINTS]).sub(offset);
  body.previous.copy(body.position);
  body.previousQuaternion.copy(body.quaternion);
  body.velocity.set(intro ? 0.56 : 0, intro ? -0.16 : 0, intro ? 0.10 : 0);
  body.angular.set(intro ? 0.06 : 0, intro ? 0.38 : 0, intro ? -0.05 : 0);
  for (let i = 0; i <= JOINTS; i++) {
    previous[i].copy(nodes[i]);
    velocities[i].set(0, 0, 0);
  }
  sim.lengths.fill(sim.rest);
  sim.turn = 0;
  sim.twist = 0;
  sim.twistRaw = 0;
  sim.calm = 0;
}

export function getPhysicsParams(paused, isTouch, lite, reduceMotion) {
  const gravity = 40;
  const weight = 40;
  const springy = 0.45;
  const settle = 0.50;
  const still = !!(paused || lite || reduceMotion);
  return {
    gravity,
    hold: weight * (2.2 + 3.3 * springy),
    stiffness: weight * 10 * JOINTS,
    spring: weight * (0.1 + 0.3 * springy) * JOINTS,
    bandDamping: weight * (0.3 - 0.22 * springy) * JOINTS,
    linearDrag: 0.25 * Math.pow(16, settle),
    angularDrag: 0.48 * Math.pow(10, settle),
    air: 0.14,
    broadside: 0.48,
    spinAir: 0.028,
    nodeDrag: 2.0,
    nodeAir: 0.2,
    twist: 16,
    twistDamping: 6.8,
    pitchK: 22,
    pitchDamp: 7.4,
    grip: 46,
    gripDamping: 6.8,
    // 触摸端同样允许平息并进入真 0fps 休眠（仅在交互/入场期间由物理阻尼自然摆动）
    breeze: still ? 0 : (isTouch ? 0.06 : 0.08),
    breathing: false
  };
}

export function isSimulationFinite(sim) {
  const b = sim.body;
  if (
    !Number.isFinite(b.position.x + b.position.y + b.position.z) ||
    !Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w) ||
    !Number.isFinite(b.velocity.x + b.velocity.y + b.velocity.z) ||
    !Number.isFinite(b.angular.x + b.angular.y + b.angular.z)
  ) {
    return false;
  }
  for (let i = 1; i <= JOINTS; i++) {
    const n = sim.nodes[i];
    const v = sim.velocities[i];
    if (!Number.isFinite(n.x + n.y + n.z + v.x + v.y + v.z)) return false;
  }
  return true;
}

export function stepSimulation(sim, dt, phys, time) {
  const steps = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-6));
  const h = dt / steps;
  const { nodes, previous, velocities, body, hover } = sim;
  const windX = phys.breeze * (Math.sin(time * 0.53) * 0.7 + Math.sin(time * 1.31 + 1.7) * 0.3) * 2.2;
  const windZ = phys.breeze * Math.sin(time * 0.37 + 0.6) * 1.3;
  const grab = sim.grab;
  const pin = scratch.pin;
  const nodeDrag = Math.exp(-phys.nodeDrag * h);
  const linearDrag = Math.exp(-phys.linearDrag * h);
  const angularDrag = Math.exp(-phys.angularDrag * h);

  // 桌面悬停 ±6° 阻尼平滑跟随（约 150ms 收敛）
  const hoverAlpha = 1 - Math.exp(-12 * dt);
  hover.rx += (hover.targetRx - hover.rx) * hoverAlpha;
  hover.ry += (hover.targetRy - hover.ry) * hoverAlpha;

  const breathYaw = phys.breathing ? Math.sin(time * 0.9) * 0.026 : 0; // ±1.5° 手机柔和呼吸
  const goalTurn = sim.turn + hover.ry + breathYaw;

  if (grab) {
    const follow = 1 - Math.exp(-36 * dt);
    grab.smoothTarget.lerp(grab.rawTarget, follow);
    const maxPull = sim.rest * JOINTS + HANG_Y + 0.35;
    const toTarget = scratch.a.subVectors(grab.smoothTarget, sim.anchor);
    const pullDist = toTarget.length();
    if (pullDist > maxPull && pullDist > 1e-6) {
      toTarget.multiplyScalar(maxPull / pullDist);
      grab.smoothTarget.copy(sim.anchor).add(toTarget);
    }
    const estHangOff = scratch.b.copy(body.hang).sub(grab.local).applyQuaternion(grab.smoothRot);
    const maxY = sim.anchor.y - 0.28 - estHangOff.y;
    if (grab.smoothTarget.y > maxY) grab.smoothTarget.y = maxY;
    const rotFollow = 1 - Math.exp(-26 * dt);
    grab.smoothRot.slerp(grab.targetRot, rotFollow);
  }

  for (let s = 0; s < steps; s++) {
    const hangNow = scratch.c.copy(body.hang).applyQuaternion(body.quaternion).add(body.position);
    const chord = sim.anchor.distanceTo(hangNow);
    const restTotal = sim.rest * JOINTS;
    const slack = Math.max(0, Math.min(1, 1 - chord / Math.max(restTotal, 0.001)));
    for (let i = 1; i < JOINTS; i++) {
      const v = velocities[i];
      v.y -= phys.gravity * (1 - slack * 0.55) * h;
      v.x += windX * h;
      if (slack > 0.01) {
        const wBow = Math.sin((Math.PI * i) / JOINTS);
        v.z -= slack * wBow * phys.gravity * 0.72 * h;
      }
      v.z += windZ * h;
      previous[i].copy(nodes[i]);
      nodes[i].addScaledVector(v, h);
    }

    body.previous.copy(body.position);
    body.previousQuaternion.copy(body.quaternion);
    const q = body.quaternion;

    if (grab) {
      const turn = scratch.q.copy(grab.smoothRot).multiply(scratch.r.copy(q).invert());
      if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
      const torque = scratch.a.set(turn.x, turn.y, turn.z).multiplyScalar(2 * phys.grip);
      torque.addScaledVector(body.angular, -phys.gripDamping);
      body.angular.addScaledVector(applyInverseInertia(body, torque, scratch.b), h);
    }

    const up = scratch.a.set(0, 1, 0).applyQuaternion(q);
    const facing = scratch.d.set(0, 0, 1).applyQuaternion(q);
    const front = scratch.b.set(-up.x * up.z, -up.y * up.z, 1 - up.z * up.z);
    if (front.lengthSq() > 1e-3) {
      const raw = Math.atan2(scratch.e.crossVectors(front, facing).dot(up), front.dot(facing));
      let turned = raw - sim.twistRaw;
      if (turned > Math.PI) turned -= Math.PI * 2;
      else if (turned < -Math.PI) turned += Math.PI * 2;
      sim.twist += turned;
      sim.twistRaw = raw;
    }

    if (!grab) {
      // 竖轴扭转（目标 = 正反面 turn + 悬停微偏 ±6° + 手机呼吸 ±1.5°）
      const spin = body.angular.dot(up);
      body.angular.addScaledVector(up, (phys.twist * (goalTurn - sim.twist) - phys.twistDamping * spin) * h);

      // 横轴俯仰悬停微倾（±6°，仅在正/背面基本面向镜头时平滑生效，不干扰翻面）
      const faceAbsZ = Math.abs(facing.z);
      if (faceAbsZ > 0.25 && Math.abs(hover.rx) > 0.0005) {
        const blend = Math.min(1, (faceAbsZ - 0.25) / 0.75);
        const signZ = facing.z >= 0 ? 1 : -1;
        const screenPitch = Math.atan2(-facing.y * signZ, faceAbsZ);
        const pitchErr = (hover.rx - screenPitch) * blend;
        body.angular.x += (pitchErr * phys.pitchK - body.angular.x * phys.pitchDamp * blend) * h;
      }
    }

    body.velocity.y -= phys.gravity * h;
    body.velocity.x += windX * 0.35 * h;
    body.velocity.z += windZ * 0.35 * h;
    body.position.addScaledVector(body.velocity, h);
    rotateBody(body.quaternion, scratch.f.copy(body.angular).multiplyScalar(h));

    sim.impulses.fill(0);
    if (grab) pin.lerpVectors(grab.from, grab.smoothTarget, (s + 1) / steps);
    for (let it = 0; it < ITERATIONS; it++) {
      for (let i = 0; i < JOINTS; i++) solveSegment(sim, i, h, phys);
      if (grab) solvePin(body, grab, pin, h);
    }

    const invQCol = scratch.r.copy(body.quaternion).invert();
    const awayLocalZ = scratch.e.set(0, 0, -1).applyQuaternion(invQCol).z >= 0 ? 1 : -1;
    for (let i = 1; i < JOINTS; i++) {
      projectOutOfCardOBB(nodes[i], body.position, body.quaternion, invQCol, awayLocalZ, 0.075, 0.12, 0.04);
    }

    for (let i = 1; i < JOINTS; i++) {
      const v = velocities[i].subVectors(nodes[i], previous[i]).divideScalar(h).multiplyScalar(nodeDrag);
      v.multiplyScalar(1 / (1 + phys.nodeAir * v.length() * h));
    }
    body.velocity.subVectors(body.position, body.previous).divideScalar(h);
    const dq = scratch.q.copy(body.previousQuaternion).invert().premultiply(body.quaternion);
    body.angular.set(dq.x, dq.y, dq.z).multiplyScalar((2 / h) * (dq.w < 0 ? -1 : 1));

    const normal = scratch.a.set(0, 0, 1).applyQuaternion(body.quaternion);
    const across = body.velocity.dot(normal);
    const along = scratch.b.copy(body.velocity).addScaledVector(normal, -across);
    along.multiplyScalar(1 / (1 + phys.air * along.length() * h));
    body.velocity
      .copy(along)
      .addScaledVector(normal, across / (1 + phys.broadside * Math.abs(across) * h))
      .multiplyScalar(linearDrag);
    body.angular.multiplyScalar(angularDrag / (1 + phys.spinAir * body.angular.length() * h));
    if (body.velocity.lengthSq() > 3600) body.velocity.setLength(60);
    if (body.angular.lengthSq() > 1600) body.angular.setLength(40);

    nodes[JOINTS].copy(body.hang).applyQuaternion(body.quaternion).add(body.position);
    for (let i = 0; i < JOINTS; i++) sim.lengths[i] = nodes[i].distanceTo(nodes[i + 1]);
  }

  if (grab) grab.from.copy(grab.smoothTarget);

  let energy =
    body.velocity.lengthSq() +
    body.angular.lengthSq() * 0.3 +
    Math.abs(hover.rx - hover.targetRx) * 4 +
    Math.abs(hover.ry - hover.targetRy) * 4;
  for (let i = 1; i < JOINTS; i++) energy += velocities[i].lengthSq() * 0.05;
  sim.calm = energy < 2e-4 ? sim.calm + dt : 0;
}

/* ==================== 黑色哑光尼龙织带 + 白色清晰织字 (#F5F6F8) + 1px 银灰织边 ==================== */
function createNoirStrapTextures(text, maxAniso) {
  const W = 256;
  const H = 1024;
  const label = ((text || 'WOODENPIGER').toString().trim() || 'WOODENPIGER').toUpperCase();

  const colorC = createOffscreenOrCanvas(W, H);
  const ctx = colorC.getContext('2d');

  const roughC = createOffscreenOrCanvas(W, H);
  const rctx = roughC.getContext('2d');

  // 哑光纯黑尼龙底色（两侧微压暗增加厚度）
  const bg = ctx.createLinearGradient(0, 0, W, 0);
  bg.addColorStop(0, '#060709');
  bg.addColorStop(0.20, '#0D0E11');
  bg.addColorStop(0.50, '#13151A');
  bg.addColorStop(0.80, '#0D0E11');
  bg.addColorStop(1, '#060709');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 哑光粗糙度底 (~0.83)
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, W, H);

  // 细腻横纹
  ctx.fillStyle = 'rgba(255, 255, 255, 0.032)';
  for (let y = 0; y < H; y += 8) ctx.fillRect(0, y, W, 2);

  // 两侧极细银灰织边线 (#8E95A2)
  const trimW = 5;
  const inset = 18;
  ctx.fillStyle = '#8E95A2';
  ctx.fillRect(inset, 0, trimW, H);
  ctx.fillRect(W - inset - trimW, 0, trimW, H);
  rctx.fillStyle = '#4d4d4d';
  rctx.fillRect(inset, 0, trimW, H);
  rctx.fillRect(W - inset - trimW, 0, trimW, H);

  // 竖排白色高对比织字（#F5F6F8，轻微缎面光泽）
  const fontSize = Math.round(W * 0.28);
  const tracking = Math.round(fontSize * 0.15);

  function drawWord(tCtx, fill) {
    tCtx.save();
    tCtx.translate(W / 2, H / 2);
    tCtx.rotate(Math.PI / 2);
    tCtx.font = '700 ' + fontSize + 'px ' + FONT_SANS;
    tCtx.textBaseline = 'middle';
    tCtx.textAlign = 'center';
    tCtx.fillStyle = fill;

    const chars = Array.from(label);
    const widths = chars.map(function (ch) { return tCtx.measureText(ch).width; });
    const textW = widths.reduce(function (a, b) { return a + b; }, 0) + tracking * Math.max(0, chars.length - 1);
    let cx = -textW / 2;
    for (let i = 0; i < chars.length; i++) {
      tCtx.fillText(chars[i], cx + widths[i] / 2, 0.5);
      cx += widths[i] + tracking;
    }
    tCtx.restore();
  }

  drawWord(ctx, '#F5F6F8');
  drawWord(rctx, '#383838'); // 白色缎线微光泽 (~0.22 粗糙度)

  const strapMap = new THREE.CanvasTexture(colorC);
  strapMap.colorSpace = THREE.SRGBColorSpace;
  strapMap.wrapS = THREE.ClampToEdgeWrapping;
  strapMap.wrapT = THREE.RepeatWrapping;
  strapMap.anisotropy = maxAniso || 8;

  const strapRough = new THREE.CanvasTexture(roughC);
  strapRough.wrapS = THREE.ClampToEdgeWrapping;
  strapRough.wrapT = THREE.RepeatWrapping;
  strapRough.anisotropy = Math.min(4, maxAniso || 4);

  return { strapMap, strapRough, tileRatio: H / W };
}

function buildBandGeometry(count) {
  const columns = BAND_COLUMNS.length;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * columns * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * columns * 3), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * columns * 2), 2));
  const index = [];
  for (let i = 0; i < count - 1; i++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = i * columns + c;
      index.push(a, a + columns, a + 1, a + 1, a + columns, a + columns + 1);
    }
  }
  geo.setIndex(index);
  return geo;
}

export function createLanyardRig(opts) {
  const { scene, metalMaterial, strapText, maxAniso } = opts;

  const { strapMap, strapRough, tileRatio } = createNoirStrapTextures(strapText, maxAniso);
  const weaveNormal = buildWeaveNormalTexture();

  const bandMaterial = new THREE.MeshBasicMaterial({
    map: strapMap,
    side: THREE.DoubleSide
  });
  bandMaterial.customProgramCacheKey = function () { return 'noir-studio-strap-v1'; };
  bandMaterial.onBeforeCompile = function (shader) {
    shader.uniforms.uRoughMap = { value: strapRough };
    shader.uniforms.uNormMap = { value: weaveNormal };
    shader.uniforms.uNormRepeat = { value: new THREE.Vector2(2, 2 * tileRatio) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;\nvarying vec3 vWP;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvWN = normalize(mat3(modelMatrix) * normal);\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uRoughMap;\nuniform sampler2D uNormMap;\nuniform vec2 uNormRepeat;\nvarying vec3 vWN;\nvarying vec3 vWP;'
      )
      .replace(
        '#include <map_fragment>',
        [
          '#ifdef USE_MAP',
          '  vec4 _sc = texture2D( map, vMapUv, -0.65 );',
          '  float _rgh = clamp(texture2D( uRoughMap, vMapUv ).g, 0.16, 1.0);',
          '  vec3 _nt = texture2D( uNormMap, vMapUv * uNormRepeat ).xyz * 2.0 - 1.0;',
          '  vec3 _N = normalize(vWN * (gl_FrontFacing ? 1.0 : -1.0) + vec3(_nt.xy * 0.22, 0.0));',
          '  vec3 _V = normalize(cameraPosition - vWP);',
          '  vec3 _L1 = normalize(vec3(-2.8, 4.2, 5.8));',
          '  float _ndl = max(dot(_N, _L1), 0.0);',
          '  float _sh = 1.0 - _rgh;',
          '  float _spec = pow(max(dot(_N, normalize(_L1 + _V)), 0.0), mix(48.0, 8.0, _rgh)) * (0.06 + 0.36 * _sh) * _ndl;',
          '  float _rim = pow(1.0 - clamp(abs(dot(_N, _V)), 0.0, 1.0), 2.4) * 0.04;',
          '  diffuseColor.rgb *= _sc.rgb * (0.58 + 0.50 * _ndl) + vec3(_spec + _rim);',
          '#endif'
        ].join('\n')
      );
  };

  const bandGeo = buildBandGeometry(SAMPLES);
  const bandMesh = new THREE.Mesh(bandGeo, bandMaterial);
  bandMesh.frustumCulled = false;
  scene.add(bandMesh);

  const clampGroup = new THREE.Group();
  const clampGeo = buildClampGeometry(STRAP_WIDTH);
  const clampMesh = new THREE.Mesh(clampGeo, metalMaterial);
  clampMesh.position.y = EYELET_RADIUS + CLAMP_BODY / 2 - 0.004;

  const eyeletGeo = new THREE.TorusGeometry(EYELET_RADIUS, 0.011, 12, 32);
  const eyelet = new THREE.Mesh(eyeletGeo, metalMaterial);
  clampGroup.add(clampMesh, eyelet);
  scene.add(clampGroup);

  const controls = [];
  const mouth = new THREE.Vector3();
  const tuck = new THREE.Vector3();
  const curve = new THREE.CatmullRomCurve3(controls, false, 'centripetal');
  const points = [];
  const smoothPts = [];
  const sides = [];
  const cumLen = new Float32Array(SAMPLES);
  for (let i = 0; i < SAMPLES; i++) {
    points.push(new THREE.Vector3());
    smoothPts.push(new THREE.Vector3());
    sides.push(new THREE.Vector3());
  }
  const bends = BAND_BEND.map(function (ang) { return [Math.cos(ang), Math.sin(ang)]; });
  const work = {
    tangent: new THREE.Vector3(),
    toCamera: new THREE.Vector3(),
    basis: new THREE.Matrix4(),
    up: new THREE.Vector3(),
    across: new THREE.Vector3(),
    facing: new THREE.Vector3(),
    end: new THREE.Vector3(),
    invQ: new THREE.Quaternion(),
    localAxis: new THREE.Vector3(),
    awayVec: new THREE.Vector3(),
    vertPos: new THREE.Vector3()
  };

  function update(sim, camera) {
    const hang = sim.nodes[JOINTS];
    const reach = EYELET_RADIUS + CLAMP_BODY + 0.05;
    let guide = JOINTS - 1;
    while (guide > 0 && sim.nodes[guide].distanceTo(hang) < reach * 1.1) guide--;

    const axis = work.up.subVectors(sim.nodes[guide], hang);
    if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0).applyQuaternion(sim.body.quaternion);
    axis.normalize();

    work.invQ.copy(sim.body.quaternion).invert();
    const awayLocalZ = work.awayVec.set(0, 0, -1).applyQuaternion(work.invQ).z >= 0 ? 1 : -1;

    // 限制夹扣相对卡片上轴在 23° 安全锥角内，杜绝松绳时夹扣侧倒切入卡槽/顶边
    work.localAxis.copy(axis).applyQuaternion(work.invQ);
    const radial = Math.hypot(work.localAxis.x, work.localAxis.z);
    if (work.localAxis.y < 0.9205) {
      if (radial > 1e-5) {
        const s = 0.3907 / radial;
        work.localAxis.set(work.localAxis.x * s, 0.9205, work.localAxis.z * s);
      } else {
        work.localAxis.set(0, 0.9205, awayLocalZ * 0.3907);
      }
      axis.copy(work.localAxis).applyQuaternion(sim.body.quaternion).normalize();
    }

    mouth.copy(hang).addScaledVector(axis, reach);
    tuck.copy(hang).addScaledVector(axis, EYELET_RADIUS + CLAMP_BODY * 0.35);

    controls.length = 0;
    for (let i = 0; i <= guide; i++) controls.push(sim.nodes[i]);
    controls.push(mouth, tuck);

    for (let i = 0; i < SAMPLES; i++) {
      curve.getPoint(i / (SAMPLES - 1), points[i]);
    }

    // 中心线 vs 卡片 OBB 防穿模投影 + 一次平滑
    let anyPushed = false;
    for (let i = 1; i < SAMPLES - 1; i++) {
      if (projectOutOfCardOBB(points[i], sim.body.position, sim.body.quaternion, work.invQ, awayLocalZ, 0.032, 0.04, 0.01)) {
        anyPushed = true;
      }
    }
    if (anyPushed) {
      for (let i = 1; i < SAMPLES - 1; i++) {
        smoothPts[i]
          .copy(points[i - 1]).multiplyScalar(0.25)
          .addScaledVector(points[i], 0.5)
          .addScaledVector(points[i + 1], 0.25);
      }
      for (let i = 1; i < SAMPLES - 1; i++) {
        points[i].copy(smoothPts[i]);
        projectOutOfCardOBB(points[i], sim.body.position, sim.body.quaternion, work.invQ, awayLocalZ, 0.028, 0.035, 0.008);
      }
    }

    let length = 0;
    cumLen[0] = 0;
    for (let i = 1; i < SAMPLES; i++) {
      length += points[i].distanceTo(points[i - 1]);
      cumLen[i] = length;
    }

    const held = Math.max(0.05, 1 - mouth.distanceTo(tuck) / Math.max(length, 0.001));
    const position = bandGeo.getAttribute('position');
    const normal = bandGeo.getAttribute('normal');
    const uv = bandGeo.getAttribute('uv');
    const columns = BAND_COLUMNS.length;
    const restLength = sim.rest * JOINTS;
    const repeats = restLength / (STRAP_WIDTH * tileRatio);
    const width = STRAP_WIDTH / Math.pow(Math.max(1, length / Math.max(restLength, 0.001)), 0.35);
    const { tangent, toCamera, across, facing } = work;

    for (let i = 0; i < SAMPLES; i++) {
      tangent.subVectors(points[Math.min(SAMPLES - 1, i + 1)], points[Math.max(0, i - 1)]);
      if (tangent.lengthSq() < 1e-12) tangent.set(0, -1, 0);
      tangent.normalize();
      toCamera.subVectors(camera.position, points[i]).normalize();

      // 平行传输避免绳子向 ±Z 拱起时 toCamera × tangent 奇点拧结
      const side = sides[i];
      if (i === 0) {
        side.crossVectors(toCamera, tangent);
        if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
        side.normalize();
      } else {
        side.copy(sides[i - 1]).addScaledVector(tangent, -sides[i - 1].dot(tangent));
        if (side.lengthSq() < 1e-6) {
          side.crossVectors(toCamera, tangent);
          if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
        }
        side.normalize();
      }

      const angle = -sim.twist * Math.pow(Math.min(1, (i / (SAMPLES - 1)) / held), 1.3);
      facing.crossVectors(tangent, side);
      across.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(facing, Math.sin(angle));
      facing.crossVectors(tangent, across);

      const p = points[i];
      const arcFrac = length > 1e-6 ? cumLen[i] / length : i / (SAMPLES - 1);
      const v = (1 - arcFrac) * repeats - 0.02;
      for (let c = 0; c < columns; c++) {
        const k = i * columns + c;
        const offset = (BAND_COLUMNS[c] - 0.5) * width;
        const [bendCos, bendSin] = bends[c];
        work.vertPos.set(p.x + across.x * offset, p.y + across.y * offset, p.z + across.z * offset);
        projectOutOfCardOBB(work.vertPos, sim.body.position, sim.body.quaternion, work.invQ, awayLocalZ, 0.016, 0.004, 0.004);
        position.setXYZ(k, work.vertPos.x, work.vertPos.y, work.vertPos.z);
        normal.setXYZ(
          k,
          facing.x * bendCos + across.x * bendSin,
          facing.y * bendCos + across.y * bendSin,
          facing.z * bendCos + across.z * bendSin
        );
        uv.setXY(k, BAND_COLUMNS[c], v);
      }
    }
    work.end.copy(across);
    position.needsUpdate = true;
    normal.needsUpdate = true;
    uv.needsUpdate = true;

    across.copy(work.end).addScaledVector(axis, -work.end.dot(axis));
    if (across.lengthSq() < 1e-8) across.set(1, 0, 0);
    else across.normalize();
    facing.crossVectors(across, axis).normalize();
    work.basis.makeBasis(across, axis, facing);
    clampGroup.quaternion.setFromRotationMatrix(work.basis);
    clampGroup.position.copy(hang);
  }

  function dispose() {
    bandGeo.dispose();
    clampGeo.dispose();
    eyeletGeo.dispose();
    bandMaterial.dispose();
    strapMap.dispose();
    strapRough.dispose();
    weaveNormal.dispose();
  }

  return { bandMesh, clampGroup, update, dispose, textures: [strapMap, strapRough, weaveNormal] };
}
