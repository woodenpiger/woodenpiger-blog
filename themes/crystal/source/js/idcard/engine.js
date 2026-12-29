/*!
 * Crystal · idcard/engine.js  (v10 · 墨钛 Noir Titanium · Instant Analytical Studio PBR Engine)
 * 完全不依赖 document / window，可在 Web Worker（方案 B）或主线程分片回退（方案 A）下以相同代码运行：
 *   - 紧凑解析式暗棚钛金属 PBR 着色器（免 PMREMGenerator、免 1400 行 CubeUV HLSL 编译阻塞，冷启动 < 80ms）
 *   - 零假 CSS 占位卡闪变：真 3D 卡片首帧即现；背面共享同款着色器，空闲期无编译静默就绪
 *   - ResizeObserver 尺寸防抖保护（杜绝无变化时重置 OffscreenCanvas 帧缓冲闪黑）+ 静止 0fps 休眠
 */
import * as THREE from '../lib/three-idcard.min.js';
import {
  CARD_W,
  CARD_H,
  THICKNESS,
  BEVEL,
  RING_RADIUS,
  RING_TUBE,
  RING_Y,
  HANG_Y,
  createOffscreenOrCanvas,
  buildCardGeometries,
  buildBrushedNormalTexture
} from './card-geometry.js';
import {
  TW,
  TH,
  TILE_W,
  TILE_H,
  HOVER_PAD,
  createNoirTextureSet,
  paintNoirFront,
  paintNoirBack,
  hitBadge,
  hitEmail
} from './theme-noir-titanium.js';
import {
  FLIP_SPIN,
  createSimulation,
  configureSimulation,
  placeHanging,
  getPhysicsParams,
  isSimulationFinite,
  stepSimulation,
  createLanyardRig
} from './lanyard.js';

const CAM_FOV = 24;

function yieldStep(sliceMode) {
  if (sliceMode && typeof globalThis.scheduler === 'object' && globalThis.scheduler && typeof globalThis.scheduler.yield === 'function') {
    return globalThis.scheduler.yield();
  }
  return new Promise(function (resolve) { setTimeout(resolve, 0); });
}

function createLayeredShadowTexture() {
  const w = 144;
  const h = 232;
  const c = createOffscreenOrCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // 多层渐变圆角矩形叠加柔焦软影（零 ctx.filter 依赖，在 Worker 与主线程一致高速）
  function drawRR(x, y, rw, rh, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + rw, y, x + rw, y + rh, r);
    ctx.arcTo(x + rw, y + rh, x, y + rh, r);
    ctx.arcTo(x, y + rh, x, y, r);
    ctx.arcTo(x, y, x + rw, y, r);
    ctx.closePath();
  }

  for (let i = 10; i >= 0; i--) {
    const spread = i * 3.0;
    const alpha = 0.022 + (10 - i) * 0.008;
    ctx.fillStyle = 'rgba(14, 15, 18, ' + alpha.toFixed(4) + ')';
    drawRR(32 - spread, 48 - spread, 80 + spread * 2, 136 + spread * 2, 14 + spread * 0.8);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

async function decodeAvatarInEngine(url) {
  if (!url || typeof fetch !== 'function') return null;
  let timer = 0;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  try {
    if (ctrl) {
      timer = setTimeout(function () {
        try { ctrl.abort(); } catch (e) { /* ignore */ }
      }, 2200);
    }
    const resp = await fetch(url, {
      credentials: 'same-origin',
      signal: ctrl ? ctrl.signal : undefined
    });
    if (!resp.ok) return null;
    const blob = await resp.blob();
    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(blob);
      } catch (e) { /* SVG 等格式尝试主线程 Image 回退 */ }
    }
    if (typeof Image === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = new Image();
        img.decoding = 'async';
        img.src = objUrl;
        if (typeof img.decode === 'function') {
          await img.decode();
        } else {
          await new Promise(function (resolve, reject) {
            img.onload = resolve;
            img.onerror = reject;
          });
        }
        return img;
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }
    return null;
  } catch (e) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function makeStudioMetalMaterial(hexColor, rough, metal, envInt, sweepUniforms) {
  const mat = new THREE.MeshBasicMaterial({ color: hexColor });
  mat.customProgramCacheKey = function () { return 'noir-studio-metal-v1'; };
  mat.onBeforeCompile = function (shader) {
    shader.uniforms.uRough = { value: rough };
    shader.uniforms.uMetal = { value: metal };
    shader.uniforms.uEnvInt = { value: envInt };
    shader.uniforms.uKeyDir = sweepUniforms.uKeyDir;
    shader.uniforms.uKeyInt = sweepUniforms.uKeyInt;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;\nvarying vec3 vWP;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvWN = normalize(mat3(modelMatrix) * normal);\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uRough;\nuniform float uMetal;\nuniform float uEnvInt;\nuniform vec3 uKeyDir;\nuniform float uKeyInt;\nvarying vec3 vWN;\nvarying vec3 vWP;'
      )
      .replace(
        '#include <color_fragment>',
        [
          '#include <color_fragment>',
          '{',
          '  vec3 N = normalize(vWN);',
          '  vec3 V = normalize(cameraPosition - vWP);',
          '  vec3 R = reflect(-V, N);',
          '  float rgh = clamp(uRough, 0.08, 1.0);',
          '  float sh = 1.0 - rgh;',
          '  float softTop = smoothstep(0.05, 0.92, R.y) * 0.55 * sh;',
          '  float stripL = exp(-pow((R.x + 0.68) * 3.0, 2.0)) * 1.25 * sh;',
          '  float stripR = exp(-pow((R.x - 0.68) * 3.2, 2.0)) * 1.05 * sh;',
          '  float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.55) * (0.45 + 1.35 * sh);',
          '  vec3 L1 = normalize(uKeyDir);',
          '  vec3 L2 = normalize(vec3(4.0, 2.8, -2.8));',
          '  vec3 L3 = normalize(vec3(-4.6, -1.6, -2.4));',
          '  float ndl1 = max(dot(N, L1), 0.0);',
          '  float ndl2 = smoothstep(-0.12, 0.28, dot(N, L2));',
          '  float ndl3 = smoothstep(-0.12, 0.28, dot(N, L3));',
          '  float sp = mix(140.0, 12.0, rgh);',
          '  float spec = pow(max(dot(N, normalize(L1 + V)), 0.0), sp) * 0.75 * (uKeyInt / 1.45) * ndl1',
          '             + pow(max(dot(N, normalize(L2 + V)), 0.0), sp * 0.45) * 1.75 * ndl2',
          '             + pow(max(dot(N, normalize(L3 + V)), 0.0), sp * 0.45) * 1.25 * ndl3;',
          '  float diff = 0.22 + 0.46 * ndl1 * (uKeyInt / 1.45) + 0.18 * ndl2;',
          '  vec3 base = diffuseColor.rgb;',
          '  vec3 envC = vec3(0.95, 0.97, 1.0) * (0.065 + softTop + stripL + stripR + rim) * uEnvInt;',
          '  diffuseColor.rgb = base * diff * (1.0 - uMetal) + mix(vec3(0.04), base, uMetal) * (envC * 0.44 + spec * (0.35 + 0.85 * sh));',
          '}'
        ].join('\n')
      );
  };
  return mat;
}

function makeStudioFaceMaterial(map, roughHolder, metalHolder, normalMap, sweepUniforms) {
  const mat = new THREE.MeshBasicMaterial({ map, color: 0xffffff });
  mat.customProgramCacheKey = function () { return 'noir-studio-face-v2'; };
  mat.onBeforeCompile = function (shader) {
    shader.uniforms.uRoughMap = roughHolder;
    shader.uniforms.uMetalMap = metalHolder;
    shader.uniforms.uNormMap = { value: normalMap };
    shader.uniforms.uKeyDir = sweepUniforms.uKeyDir;
    shader.uniforms.uKeyInt = sweepUniforms.uKeyInt;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWN;\nvarying vec3 vWT;\nvarying vec3 vWB;\nvarying vec3 vWP;'
      )
      .replace(
        '#include <project_vertex>',
        [
          '#include <project_vertex>',
          '{',
          '  mat3 _m3 = mat3(modelMatrix);',
          '  vWN = normalize(_m3 * normal);',
          '  vWT = normalize(_m3 * vec3(1.0, 0.0, 0.0));',
          '  vWB = normalize(_m3 * vec3(0.0, 1.0, 0.0));',
          '  vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;',
          '}'
        ].join('\n')
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uRoughMap;\nuniform sampler2D uMetalMap;\nuniform sampler2D uNormMap;\nuniform vec3 uKeyDir;\nuniform float uKeyInt;\nvarying vec3 vWN;\nvarying vec3 vWT;\nvarying vec3 vWB;\nvarying vec3 vWP;'
      )
      .replace(
        '#include <map_fragment>',
        [
          '#ifdef USE_MAP',
          '  vec4 _bc = texture2D( map, vMapUv, -1.25 );',
          '  vec3 base = _bc.rgb;',
          '  float inkLum = dot(base, vec3(0.299, 0.587, 0.114));',
          '  float textBoost = smoothstep(0.14, 0.62, inkLum);',
          '  float rgh = clamp(texture2D( uRoughMap, vMapUv ).g, 0.12, 1.0);',
          '  float met = clamp(texture2D( uMetalMap, vMapUv ).b, 0.0, 1.0);',
          '  vec3 nTex = texture2D( uNormMap, vMapUv * vec2(2.0, 6.0) ).xyz * 2.0 - 1.0;',
          '  float nAmp = mix(0.018, 0.004, textBoost);',
          '  vec3 N = normalize(vWN + vWT * (nTex.x * nAmp) + vWB * (nTex.y * nAmp));',
          '  vec3 V = normalize(cameraPosition - vWP);',
          '  vec3 R = reflect(-V, N);',
          '  float gloss = 1.0 - rgh;',
          '  float boxTop = smoothstep(-0.35, 0.85, R.y) * smoothstep(-0.2, 0.75, R.z) * 0.34;',
          '  float stripL = exp(-pow((R.x + 0.62) * 3.4, 2.0)) * smoothstep(-0.1, 0.65, R.z) * (0.30 + 1.40 * gloss);',
          '  float stripR = exp(-pow((R.x - 0.60) * 3.6, 2.0)) * smoothstep(-0.1, 0.65, R.z) * (0.22 + 1.02 * gloss);',
          '  float diag = exp(-pow((R.x * 0.55 + R.y * 0.83 + 0.18) * 4.2, 2.0)) * smoothstep(0.0, 0.7, R.z) * 0.42 * gloss;',
          '  vec3 envIrr = vec3(0.96, 0.98, 1.0) * (0.21 + boxTop + stripL + stripR + diag);',
          '  vec3 L1 = normalize(uKeyDir);',
          '  float ndl1 = max(dot(N, L1), 0.0);',
          '  float nh1 = max(dot(N, normalize(L1 + V)), 0.0);',
          '  float spec1 = (pow(nh1, mix(140.0, 14.0, rgh)) * (0.25 + 1.25 * gloss) + pow(nh1, mix(18.0, 5.0, rgh)) * 0.22) * (uKeyInt * 0.62) * ndl1;',
          '  float diffIrr = 0.52 + 0.68 * ndl1 * (uKeyInt / 1.45);',
          '  vec3 f0 = mix(vec3(0.032), base, met);',
          '  vec3 shaded = base * (1.0 - met) * diffIrr + f0 * (envIrr + spec1);',
          '  diffuseColor.rgb = mix(shaded, max(shaded, base * 0.96), textBoost * 0.62);',
          '#endif'
        ].join('\n')
      );
  };
  return mat;
}

function buildHoloEmblemMaterial(lite) {
  if (lite) {
    return new THREE.MeshBasicMaterial({ color: 0x4c5666 });
  }
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  mat.customProgramCacheKey = function () { return 'noir-holo-basic-v3'; };
  mat.onBeforeCompile = function (shader) {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHoloN;\nvarying vec3 vHoloV;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvHoloN = normalize(mat3(modelViewMatrix) * normal);\nvHoloV = normalize(-mvPosition.xyz);'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHoloN;\nvarying vec3 vHoloV;')
      .replace(
        '#include <color_fragment>',
        [
          '#include <color_fragment>',
          '{',
          '  vec3 _vd = normalize(vHoloV);',
          '  float _ndv = clamp(abs(dot(normalize(vHoloN), _vd)), 0.0, 1.0);',
          '  float _fres = pow(1.0 - _ndv, 1.65);',
          '  float _ang = 0.58 + _vd.x * 1.4 + _vd.y * 0.9 + _fres * 0.85;',
          '  vec3 _irid = 0.52 + 0.48 * cos(6.28318 * (_ang + vec3(0.55, 0.35, 0.05)));',
          '  diffuseColor.rgb = mix(vec3(0.16, 0.19, 0.24), _irid, 0.24 + _fres * 0.76);',
          '}'
        ].join('\n')
      );
  };
  return mat;
}

function computeTargetDpr(rawDpr, lite) {
  const d = Number(rawDpr) || 1;
  return lite ? Math.min(d, 1.5) : (d <= 1.05 ? 2 : Math.min(d, 3));
}

export async function createCardEngine(opts) {
  const canvas = opts.canvas;
  const cardData = opts.card || {};
  const platforms = Array.isArray(opts.platforms) ? opts.platforms : [];
  const brandText = opts.brandText || 'Blog';
  const strapText = opts.strapText || 'WOODENPIGER';
  const avatarPromise = opts.avatarBitmap ? Promise.resolve(opts.avatarBitmap) : decodeAvatarInEngine(opts.avatarUrl || '');
  const reduceMotion = !!opts.reduceMotion;
  const lite = !!opts.lite;
  const isTouch = !!opts.isTouch;
  const sliceUploads = !!opts.sliceUploads;
  const isAborted = typeof opts.isAborted === 'function' ? opts.isAborted : function () { return false; };
  const emit = typeof opts.emit === 'function' ? opts.emit : function () {};

  let width = Math.max(260, Math.round(opts.width || 680));
  let height = Math.max(380, Math.round(opts.height || 660));
  let appliedW = 0;
  let appliedH = 0;
  // 匹配原生设备像素比（避免 1.25×/1.5× 桌面与 3× 手机被二次插值发糊）；1× 屏幕走 2× 整数超采样
  let targetDpr = computeTargetDpr(opts.dpr || 1, lite);
  const antialias = !lite;

  let destroyed = false;
  let contextLost = false;
  let paused = reduceMotion;
  let visible = true;
  let hidden = !!opts.hidden;
  let pageScrolling = false;
  let raf = 0;
  let backIdleTimer = 0;
  let sweepTimer = 0;
  let sweepActive = false;
  let sweepElapsed = 0;
  let firstSweep = true;
  const SWEEP_DURATION = 1.35;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias,
    alpha: true,
    powerPreference: 'default'
  });
  renderer.debug.checkShaderErrors = false;
  renderer.shadowMap.enabled = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.setPixelRatio(targetDpr);
  renderer.setSize(width, height, false);
  appliedW = width;
  appliedH = height;
  renderer.setClearColor(0x000000, 0);

  const gl = renderer.getContext();
  const hasParallelCompile = !!(gl && gl.getExtension && gl.getExtension('KHR_parallel_shader_compile'));
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 8);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM_FOV, 1, 0.1, 200);

  // 几何体 + 法线贴图与头像解码完全并行
  const geos = buildCardGeometries();
  const brushedNormal = buildBrushedNormalTexture();
  const texSet = createNoirTextureSet(maxAniso);
  const avatarBitmap = await avatarPromise;
  if (destroyed || isAborted()) {
    if (avatarBitmap && typeof avatarBitmap.close === 'function') {
      try { avatarBitmap.close(); } catch (e) { /* ignore */ }
    }
    geos.body.dispose();
    geos.face.dispose();
    brushedNormal.dispose();
    texSet.frontMap.dispose();
    texSet.frontRough.dispose();
    texSet.frontMetal.dispose();
    texSet.backMap.dispose();
    texSet.backRough.dispose();
    texSet.backMetal.dispose();
    texSet.hoverMap.dispose();
    renderer.dispose();
    return null;
  }

  // 首帧仅绘制正面，背面使用 1×1 同构占位贴图共享同一着色器，零编译延迟
  paintNoirFront(texSet, cardData, brandText, avatarBitmap);
  if (avatarBitmap && typeof avatarBitmap.close === 'function') {
    try { avatarBitmap.close(); } catch (e) { /* ignore */ }
  }

  const sweepUniforms = {
    uKeyDir: { value: new THREE.Vector3(-2.8, 4.2, 5.8).normalize() },
    uKeyInt: { value: 1.45 }
  };

  // 柔焦软影
  const shadowTex = createLayeredShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.30,
    depthWrite: false
  });
  const shadowGeo = new THREE.PlaneGeometry(CARD_W * 1.72, CARD_H * 1.76);
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.set(0.26, -0.28, -0.95);
  shadowMesh.raycast = function () {};
  scene.add(shadowMesh);

  const noirSideMat = makeStudioMetalMaterial(0x121418, 0.45, 0.65, 0.65, sweepUniforms);
  const chamferMat = makeStudioMetalMaterial(0xe6eaf0, 0.16, 1.0, 2.25, sweepUniforms);

  const frontRoughHolder = { value: texSet.frontRough };
  const frontMetalHolder = { value: texSet.frontMetal };
  const frontMat = makeStudioFaceMaterial(texSet.frontMap, frontRoughHolder, frontMetalHolder, brushedNormal, sweepUniforms);

  const dummyColor = new THREE.DataTexture(new Uint8Array([18, 20, 24, 255]), 1, 1);
  dummyColor.colorSpace = THREE.SRGBColorSpace;
  dummyColor.needsUpdate = true;
  const dummyRough = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255]), 1, 1);
  dummyRough.needsUpdate = true;
  const dummyMetal = new THREE.DataTexture(new Uint8Array([122, 122, 122, 255]), 1, 1);
  dummyMetal.needsUpdate = true;

  const backRoughHolder = { value: dummyRough };
  const backMetalHolder = { value: dummyMetal };
  const backMat = makeStudioFaceMaterial(dummyColor, backRoughHolder, backMetalHolder, brushedNormal, sweepUniforms);

  const cardGroup = new THREE.Group();
  const bodyMesh = new THREE.Mesh(geos.body, [noirSideMat, chamferMat]);

  const frontMesh = new THREE.Mesh(geos.face, frontMat);
  frontMesh.position.z = THICKNESS / 2 + BEVEL + 0.0008;

  const backMesh = new THREE.Mesh(geos.face, backMat);
  backMesh.rotation.y = Math.PI;
  backMesh.position.z = -(THICKNESS / 2 + BEVEL + 0.0008);

  const hoverGeo = new THREE.PlaneGeometry(
    ((TILE_W + HOVER_PAD * 2) / TW) * CARD_W,
    ((TILE_H + HOVER_PAD * 2) / TH) * CARD_H
  );
  const hoverMat = new THREE.MeshBasicMaterial({
    map: texSet.hoverMap,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false
  });
  const backHoverMesh = new THREE.Mesh(hoverGeo, hoverMat);
  backHoverMesh.position.set(0, 0, 0.0016);
  backHoverMesh.visible = false;
  backHoverMesh.raycast = function () {};
  backMesh.add(backHoverMesh);

  // 抛光银穿孔金属环
  const ringGeo = new THREE.TorusGeometry(RING_RADIUS, RING_TUBE, 14, 44);
  const ringMesh = new THREE.Mesh(ringGeo, chamferMat);
  ringMesh.position.set(0, RING_Y, 0);
  ringMesh.rotation.y = Math.PI / 2 - 0.65;

  // 正面右下角精密菱形全息棱镜徽章
  const holoMat = buildHoloEmblemMaterial(lite);
  const holoGeo = new THREE.CircleGeometry(0.062, 4);
  const holoMesh = new THREE.Mesh(holoGeo, holoMat);
  holoMesh.position.set(0.565, -1.06, THICKNESS / 2 + BEVEL + 0.0018);
  holoMesh.raycast = function () {};

  const holoRimGeo = new THREE.RingGeometry(0.078, 0.086, 4);
  const holoRim = new THREE.Mesh(holoRimGeo, chamferMat);
  holoRim.position.set(0.565, -1.06, THICKNESS / 2 + BEVEL + 0.0020);
  holoRim.raycast = function () {};

  cardGroup.add(bodyMesh, frontMesh, backMesh, ringMesh, holoMesh, holoRim);
  scene.add(cardGroup);

  const lanyardRig = createLanyardRig({
    scene,
    metalMaterial: chamferMat,
    strapText,
    maxAniso
  });

  function disposeGpuResources() {
    geos.body.dispose();
    geos.face.dispose();
    shadowGeo.dispose();
    hoverGeo.dispose();
    ringGeo.dispose();
    holoGeo.dispose();
    holoRimGeo.dispose();
    shadowMat.dispose();
    noirSideMat.dispose();
    chamferMat.dispose();
    frontMat.dispose();
    backMat.dispose();
    hoverMat.dispose();
    holoMat.dispose();
    shadowTex.dispose();
    brushedNormal.dispose();
    dummyColor.dispose();
    dummyRough.dispose();
    dummyMetal.dispose();
    texSet.frontMap.dispose();
    texSet.frontRough.dispose();
    texSet.frontMetal.dispose();
    texSet.backMap.dispose();
    texSet.backRough.dispose();
    texSet.backMetal.dispose();
    texSet.hoverMap.dispose();
    if (lanyardRig && typeof lanyardRig.dispose === 'function') {
      lanyardRig.dispose();
    } else if (lanyardRig && lanyardRig.textures) {
      lanyardRig.textures.forEach(function (t) { t.dispose(); });
    }
    renderer.dispose();
  }

  // 首帧仅上传正面与织带贴图，避免一次性涌入全套背面贴图阻塞 GPU
  const initialTextures = [
    texSet.frontMap,
    texSet.frontRough,
    texSet.frontMetal,
    dummyColor,
    dummyRough,
    dummyMetal,
    brushedNormal,
    shadowTex
  ].concat(lanyardRig.textures || []);

  if (typeof renderer.initTexture === 'function') {
    for (let i = 0; i < initialTextures.length; i++) {
      if (destroyed || isAborted()) {
        disposeGpuResources();
        return null;
      }
      renderer.initTexture(initialTextures[i]);
      if (sliceUploads) await yieldStep(true);
    }
  }

  let backPainted = false;
  let backRects = null;
  let backEmailRect = null;
  let lastReportedBack = false;
  const hoverCenters = {};
  const hoverState = { key: null, opacity: 0, targetOpacity: 0, x: 0, targetX: 0, y: 0, targetY: 0 };

  function ensureBackPainted() {
    if (destroyed || backPainted) return;
    backPainted = true;
    const backLayout = paintNoirBack(texSet, cardData, platforms, brandText, strapText);
    backRects = backLayout.rects;
    backEmailRect = backLayout.emailRect || null;
    Object.keys(backLayout.rects).forEach(function (k) {
      const r = backLayout.rects[k];
      hoverCenters[k] = {
        x: ((r.x + r.w / 2) / TW - 0.5) * CARD_W,
        y: (0.5 - (r.y + r.h / 2) / TH) * CARD_H
      };
    });
    if (typeof renderer.initTexture === 'function' && !contextLost) {
      renderer.initTexture(texSet.backMap);
      renderer.initTexture(texSet.backRough);
      renderer.initTexture(texSet.backMetal);
      renderer.initTexture(texSet.hoverMap);
    }
    // 仅替换已编译 Shader 的采样贴图引用，零 needsUpdate、零重编译
    backMat.map = texSet.backMap;
    backRoughHolder.value = texSet.backRough;
    backMetalHolder.value = texSet.backMetal;
    if (placed && !raf && visible && !hidden && !contextLost) {
      renderFrame();
    }
  }

  // 物理世界与镜头取景
  const sim = createSimulation();
  let placed = false;

  const shadowLocalY = new THREE.Vector3();
  const shadowLocalZ = new THREE.Vector3();
  function updateSoftShadow() {
    const p = sim.body.position;
    const q = sim.body.quaternion;
    const dz = Math.max(0.15, p.z + 0.95);
    shadowMesh.position.set(p.x + dz * 0.28, p.y - dz * 0.24 + 0.20, -0.95);
    shadowLocalY.set(0, 1, 0).applyQuaternion(q);
    shadowLocalZ.set(0, 0, 1).applyQuaternion(q);
    shadowMesh.rotation.z = -Math.atan2(shadowLocalY.x, shadowLocalY.y);
    const faceWidth = 0.18 + 0.82 * Math.abs(shadowLocalZ.z);
    const faceHeight = 0.28 + 0.72 * Math.abs(shadowLocalY.y);
    const depthSpread = 0.92 + Math.min(0.45, dz * 0.12);
    shadowMesh.scale.set(faceWidth * depthSpread, faceHeight * depthSpread, 1);
    shadowMat.opacity = Math.max(0.14, 0.34 - (dz - 0.95) * 0.05);
  }

  function frameView(w, h, nextRawDpr) {
    const nw = Math.max(260, Math.round(w));
    const nh = Math.max(380, Math.round(h));
    const nextDpr = nextRawDpr != null ? computeTargetDpr(nextRawDpr, lite) : targetDpr;
    const dprChanged = Math.abs(nextDpr - targetDpr) > 0.01;
    if (dprChanged) {
      targetDpr = nextDpr;
      renderer.setPixelRatio(targetDpr);
    }
    if (nw !== appliedW || nh !== appliedH || dprChanged) {
      width = nw;
      height = nh;
      appliedW = nw;
      appliedH = nh;
      renderer.setSize(width, height, false);
    } else if (placed) {
      return false;
    }

    const aspect = width / height;
    let viewHeight = CARD_H / 0.615;
    const minWidth = CARD_W / 0.80;
    if (viewHeight * aspect < minWidth) viewHeight = minWidth / aspect;

    camera.aspect = aspect;
    camera.position.set(0, 0, viewHeight / 2 / Math.tan((CAM_FOV * Math.PI) / 360));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const anchorY = viewHeight / 2 + 0.24;
    const cardTopY = viewHeight / 2 - viewHeight * 0.295;
    const hangTopY = cardTopY + (HANG_Y - CARD_H / 2);
    sim.anchor.set(0, anchorY, 0);
    configureSimulation(sim, Math.max(1.05, anchorY - hangTopY));
    sim.nodes[0].copy(sim.anchor);
    sim.previous[0].copy(sim.anchor);

    if (!placed) {
      placeHanging(sim, !paused && !reduceMotion);
      placed = true;
    }
    return true;
  }

  frameView(width, height);

  // 射线拾取与交互
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const facePickTargets = [frontMesh, backMesh];
  const bodyPickTargets = [bodyMesh];
  const worldUp = new THREE.Vector3(0, 1, 0);
  const qSpinDelta = new THREE.Quaternion();

  let press = null;
  let lastClientX = 0;
  let dragPointerId = null;
  let lastCursor = '';
  let lastTip = '';
  let lastHoverTargetKey = '';

  function setCursor(mode) {
    if (mode !== lastCursor) {
      lastCursor = mode;
      emit({ type: 'cursor', mode });
    }
  }

  function setTip(text, x, y) {
    const key = text ? (text + '|' + Math.round(x) + '|' + Math.round(y)) : '';
    if (key !== lastTip) {
      lastTip = key;
      emit({ type: 'tip', text: text || '', x: x || 0, y: y || 0 });
    }
  }

  function resolveBackTarget(uv) {
    if (!uv) return null;
    const info = hitBadge(backRects, uv);
    if (info) {
      if (info.hasUrl) {
        const p = platforms.find(function (x) { return x.key === info.key; });
        if (p && p.url) {
          return { kind: 'link', key: info.key, url: p.url, name: p.name, internal: p.key === 'blog' };
        }
      }
      return { kind: 'unconfigured', key: info.key, name: info.name || '平台' };
    }
    const mail = hitEmail(backEmailRect, uv);
    if (mail) return { kind: 'email', email: mail };
    return null;
  }

  function reportHoverTarget(target) {
    const k = !target ? '' : (target.kind + ':' + (target.url || target.email || target.key || ''));
    if (k === lastHoverTargetKey) return;
    lastHoverTargetKey = k;
    emit({ type: 'hoverTarget', target: (target && (target.kind === 'link' || target.kind === 'email')) ? target : null });
  }

  function updateRay(x, y) {
    pointerNdc.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
    raycaster.setFromCamera(pointerNdc, camera);
  }

  function pickCard(includeEdge) {
    cardGroup.updateMatrixWorld();
    const hits = raycaster.intersectObjects(facePickTargets, false);
    if (hits.length) return hits[0];
    if (includeEdge) {
      const edgeHits = raycaster.intersectObjects(bodyPickTargets, false);
      if (edgeHits.length) return edgeHits[0];
    }
    return null;
  }

  function setHoveredPlatform(hitInfo, px, py, keepTip) {
    const showOverlay = !!(hitInfo && hitInfo.hasUrl);
    const key = showOverlay ? hitInfo.key : null;
    if (!keepTip) {
      if (hitInfo && !hitInfo.hasUrl) {
        const tipLabel = hitInfo.handle
          ? ((hitInfo.name || '平台') + ' · ' + hitInfo.handle)
          : ((hitInfo.name || '平台') + ' · 待配置');
        setTip(tipLabel, px, py);
      } else {
        setTip('');
      }
    }
    if (key === hoverState.key) return;
    hoverState.key = key;
    if (key && hoverCenters[key]) {
      const c = hoverCenters[key];
      hoverState.targetX = c.x;
      hoverState.targetY = c.y;
      if (hoverState.opacity < 0.04) {
        hoverState.x = c.x;
        hoverState.y = c.y;
      }
      hoverState.targetOpacity = 1;
    } else {
      hoverState.targetOpacity = 0;
    }
    wakeLoop();
  }

  function updateHoverOverlay(dt) {
    if (!backHoverMesh || !hoverMat) return;
    const alphaOp = 1 - Math.exp(-dt * 26);
    const alphaMove = 1 - Math.exp(-dt * 32);
    hoverState.opacity += (hoverState.targetOpacity - hoverState.opacity) * alphaOp;
    hoverState.x += (hoverState.targetX - hoverState.x) * alphaMove;
    hoverState.y += (hoverState.targetY - hoverState.y) * alphaMove;
    if (Math.abs(hoverState.opacity - hoverState.targetOpacity) < 0.004) hoverState.opacity = hoverState.targetOpacity;
    if (Math.abs(hoverState.x - hoverState.targetX) < 0.0004) hoverState.x = hoverState.targetX;
    if (Math.abs(hoverState.y - hoverState.targetY) < 0.0004) hoverState.y = hoverState.targetY;
    backHoverMesh.visible = hoverState.opacity > 0.003;
    if (backHoverMesh.visible) {
      backHoverMesh.position.set(hoverState.x, hoverState.y, 0.0016);
      hoverMat.opacity = hoverState.opacity;
    }
  }

  function cancelSweep() {
    if (sweepTimer) {
      clearTimeout(sweepTimer);
      sweepTimer = 0;
    }
    sweepActive = false;
    sweepElapsed = 0;
    sweepUniforms.uKeyDir.value.set(-2.8, 4.2, 5.8).normalize();
    sweepUniforms.uKeyInt.value = 1.45;
  }

  function scheduleNextSweep() {
    if (sweepTimer || destroyed || paused || reduceMotion || isTouch || !visible || hidden) return;
    const delay = firstSweep ? 3000 : 8000;
    sweepTimer = setTimeout(function () {
      sweepTimer = 0;
      if (destroyed || paused || reduceMotion || isTouch || !visible || hidden || sim.grab) return;
      firstSweep = false;
      sweepActive = true;
      sweepElapsed = 0;
      wakeLoop();
    }, delay);
  }

  function updateSweep(dt) {
    if (!sweepActive) return;
    sweepElapsed += dt;
    const t = sweepElapsed / SWEEP_DURATION;
    if (t >= 1) {
      sweepActive = false;
      sweepUniforms.uKeyDir.value.set(-2.8, 4.2, 5.8).normalize();
      sweepUniforms.uKeyInt.value = 1.45;
      scheduleNextSweep();
      return;
    }
    const env = Math.sin(t * Math.PI);
    const env2 = env * env;
    sweepUniforms.uKeyDir.value.set(
      -2.8 + (-5.0 + t * 10.0 + 2.8) * env2,
      4.2 + (4.5 - t * 8.0 - 4.2) * env2,
      5.8 + (4.6 - 5.8) * env2
    ).normalize();
    sweepUniforms.uKeyInt.value = 1.45 + 1.15 * env2;
  }

  function cancelActiveDrag(releaseCapture) {
    const hadGrab = !!sim.grab;
    const pid = dragPointerId;
    sim.grab = null;
    press = null;
    dragPointerId = null;
    if (releaseCapture && pid != null) {
      emit({ type: 'release', pointerId: pid });
    }
    if (hadGrab) emit({ type: 'dragging', active: false });
    setHoveredPlatform(null, 0, 0);
    reportHoverTarget(null);
    setCursor('default');
  }

  function flipCard(hitPoint) {
    ensureBackPainted();
    cancelSweep();
    setHoveredPlatform(null, 0, 0);
    reportHoverTarget(null);
    const body = sim.body;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(body.quaternion);
    const curStep = Math.round(sim.turn / Math.PI);
    const isBack = Math.abs(curStep) % 2 === 1;
    let dir = curStep > 0 ? -1 : 1;
    if (!isBack && hitPoint) {
      const away = hitPoint.clone().sub(camera.position).normalize();
      dir = hitPoint.clone().sub(body.position).cross(away).dot(up) < 0 ? -1 : 1;
    }
    sim.turn = (curStep + dir) * Math.PI;
    const curSpin = body.angular.dot(up);
    body.angular.addScaledVector(up, FLIP_SPIN * dir - curSpin);
    emit({ type: 'announce', msg: isBack ? '名片已翻回正面' : '名片已翻至背面查看社交入口' });
    wakeLoop();
  }

  function resetCard() {
    cancelSweep();
    cancelActiveDrag(true);
    sim.turn = 0;
    sim.hover.targetRx = 0;
    sim.hover.targetRy = 0;
    sim.body.velocity.multiplyScalar(0.15);
    sim.body.angular.multiplyScalar(0.15);
    emit({ type: 'announce', msg: '名片已归位至正面' });
    wakeLoop();
  }

  function nudgeCard() {
    ensureBackPainted();
    cancelSweep();
    setHoveredPlatform(null, 0, 0);
    reportHoverTarget(null);
    const dir = Math.random() > 0.5 ? 1 : -1;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(sim.body.quaternion);
    sim.body.velocity.x += dir * 6.0;
    sim.body.velocity.z += 1.8;
    sim.body.angular.addScaledVector(up, dir * 7.2);
    emit({ type: 'announce', msg: '已轻拨名片' });
    wakeLoop();
  }

  function beginGrabFromPress() {
    if (!press || sim.grab) return;
    cancelSweep();
    const spineWorld = press.spineLocal.clone().applyQuaternion(sim.body.quaternion).add(sim.body.position);
    const grabOffset = spineWorld.clone().sub(press.point);
    sim.grab = {
      local: press.spineLocal.clone(),
      offset: grabOffset,
      targetRot: sim.body.quaternion.clone(),
      smoothRot: sim.body.quaternion.clone(),
      reach: press.reach,
      from: spineWorld.clone(),
      rawTarget: spineWorld.clone(),
      smoothTarget: spineWorld.clone()
    };
    emit({ type: 'dragging', active: true });
    setCursor('grabbing');
    wakeLoop();
  }

  function handlePointerDown(ev) {
    if (ev.button > 0 || sim.grab || press) return;
    updateRay(ev.x, ev.y);
    const hit = pickCard(true);
    if (!hit) return;

    emit({ type: 'interacted' });
    ensureBackPainted();
    setHoveredPlatform(null, 0, 0);
    const invQ = sim.body.quaternion.clone().invert();
    const rawLocal = hit.point.clone().sub(sim.body.position).applyQuaternion(invQ);
    const isBack = hit.object === backMesh;
    const uv = hit.uv ? hit.uv.clone() : null;
    press = {
      x: ev.x,
      y: ev.y,
      time: performance.now(),
      point: hit.point.clone(),
      reach: hit.distance,
      spineLocal: new THREE.Vector3(0, rawLocal.y, 0),
      isBack,
      uv
    };
    lastClientX = ev.x;
    dragPointerId = ev.pointerId;
    emit({ type: 'capture', pointerId: ev.pointerId });
    if (isBack && uv) {
      const tgt = resolveBackTarget(uv);
      if (tgt && (tgt.kind === 'link' || tgt.kind === 'email')) {
        emit({ type: 'pressTarget', pointerId: ev.pointerId, target: tgt });
      }
    }
  }

  function handlePointerMove(ev) {
    // 鼠标在画布外松手但未触发 pointerup 时，借助 buttons===0 兜底解除拖拽
    if (ev.pointerType === 'mouse' && ev.buttons === 0 && (sim.grab || press)) {
      handlePointerUp({
        eventType: 'pointercancel',
        x: ev.x,
        y: ev.y,
        pointerId: dragPointerId,
        pointerType: ev.pointerType
      });
    }

    if (press && !sim.grab) {
      if (dragPointerId != null && ev.pointerId != null && ev.pointerId !== dragPointerId) return;
      if (Math.hypot(ev.x - press.x, ev.y - press.y) > 5) {
        beginGrabFromPress();
        press = null;
      } else {
        return;
      }
    }

    if (sim.grab) {
      if (dragPointerId != null && ev.pointerId != null && ev.pointerId !== dragPointerId) return;
      updateRay(ev.x, ev.y);
      const dx = ev.x - lastClientX;
      lastClientX = ev.x;
      if (dx !== 0) {
        qSpinDelta.setFromAxisAngle(worldUp, dx * 0.011);
        sim.grab.targetRot.premultiply(qSpinDelta).normalize();
      }
      raycaster.ray.at(sim.grab.reach, sim.grab.rawTarget);
      sim.grab.rawTarget.add(sim.grab.offset);
      wakeLoop();
      return;
    }

    if (ev.pointerType === 'touch') return;

    // 桌面悬停 ±6° 微倾（不拖拽时也立刻感受到 3D 立体与雕刻字扫光）
    updateRay(ev.x, ev.y);
    const hit = pickCard(false);
    if (!hit) {
      sim.hover.targetRx = 0;
      sim.hover.targetRy = 0;
      setCursor('default');
      setHoveredPlatform(null, 0, 0);
      reportHoverTarget(null);
      wakeLoop();
      return;
    }

    if (!reduceMotion && !paused) {
      const nx = Math.max(-1, Math.min(1, (ev.x / width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, (ev.y / height) * 2 - 1));
      const MAX_TILT = 6 * (Math.PI / 180); // ±6°
      sim.hover.targetRy = nx * MAX_TILT * 1.35;
      sim.hover.targetRx = ny * MAX_TILT * 1.25;
      sim.hover.targetRy = Math.max(-MAX_TILT, Math.min(MAX_TILT, sim.hover.targetRy));
      sim.hover.targetRx = Math.max(-MAX_TILT, Math.min(MAX_TILT, sim.hover.targetRx));
    } else {
      sim.hover.targetRx = 0;
      sim.hover.targetRy = 0;
    }

    if (hit.object === backMesh && hit.uv) {
      const info = hitBadge(backRects, hit.uv);
      if (info) {
        setCursor(info.hasUrl ? 'pointer' : 'default');
        setHoveredPlatform(info, ev.x, ev.y);
        reportHoverTarget(resolveBackTarget(hit.uv));
        return;
      }
      const hitMail = hitEmail(backEmailRect, hit.uv);
      if (hitMail) {
        setHoveredPlatform(null, 0, 0, true);
        setCursor('pointer');
        setTip('点击复制 · ' + hitMail, ev.x, ev.y);
        reportHoverTarget({ kind: 'email', email: hitMail });
        return;
      }
    }
    setHoveredPlatform(null, 0, 0);
    reportHoverTarget(null);
    setCursor('grab');
    wakeLoop();
  }

  function handlePointerUp(ev) {
    if (dragPointerId != null && ev.pointerId != null && ev.pointerId !== dragPointerId) return;
    const wasGrab = !!sim.grab;
    const activePress = press;
    if (!wasGrab && !activePress) return;

    sim.grab = null;
    press = null;

    if (wasGrab) {
      sim.turn = Math.round(sim.twist / Math.PI) * Math.PI;
    } else if (activePress && ev.eventType === 'pointerup' && performance.now() - activePress.time < 420) {
      if (activePress.isBack && activePress.uv) {
        const info = hitBadge(backRects, activePress.uv);
        const hitMail = info ? null : hitEmail(backEmailRect, activePress.uv);
        if (info) {
          if (info.hasUrl) {
            if (!ev.handledOnMain) {
              const p = platforms.find(function (x) { return x.key === info.key; });
              if (p && p.url) emit({ type: 'openLink', url: p.url, name: p.name, internal: p.key === 'blog' });
            }
          } else {
            const msgText = info.handle
              ? ((info.name || '平台') + ' · ' + info.handle)
              : ((info.name || '平台') + ' · 待配置');
            setTip(msgText, activePress.x, activePress.y);
            emit({ type: 'announce', msg: info.handle ? ((info.name || '平台') + '账号 ' + info.handle) : ((info.name || '平台') + '链接尚未配置') });
          }
        } else if (hitMail) {
          if (!ev.handledOnMain) emit({ type: 'copyEmail', email: hitMail });
        } else {
          flipCard(activePress.point);
        }
      } else {
        flipCard(activePress.point);
      }
    }

    if (dragPointerId != null) {
      emit({ type: 'release', pointerId: dragPointerId });
    }
    dragPointerId = null;
    emit({ type: 'dragging', active: false });
    setCursor(ev.pointerType === 'touch' ? 'default' : 'grab');
    wakeLoop();
  }

  function handlePointerLeave() {
    if (sim.grab) return;
    if (press) {
      if (dragPointerId != null) emit({ type: 'release', pointerId: dragPointerId });
      press = null;
      dragPointerId = null;
    }
    sim.hover.targetRx = 0;
    sim.hover.targetRy = 0;
    setHoveredPlatform(null, 0, 0);
    reportHoverTarget(null);
    setCursor('default');
    wakeLoop();
  }

  function handleAction(action) {
    if (action === 'flip') {
      emit({ type: 'interacted' });
      flipCard(null);
    } else if (action === 'reset') {
      emit({ type: 'interacted' });
      resetCard();
    } else if (action === 'nudge') {
      emit({ type: 'interacted' });
      nudgeCard();
    } else if (action === 'pause') {
      paused = !paused;
      if (paused) {
        cancelSweep();
        sim.hover.targetRx = 0;
        sim.hover.targetRy = 0;
      } else {
        sim.body.velocity.x += 0.65;
        scheduleNextSweep();
        wakeLoop();
      }
      emit({ type: 'pausedState', paused });
      const resumeMsg = reduceMotion ? '已恢复名片物理阻尼' : '已恢复名片轻摆与光带';
      emit({ type: 'announce', msg: paused ? '已暂停名片轻摆与光带' : resumeMsg });
    } else if (action === 'keyLeft') {
      emit({ type: 'interacted' });
      ensureBackPainted();
      cancelSweep();
      setHoveredPlatform(null, 0, 0);
      reportHoverTarget(null);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(sim.body.quaternion);
      sim.body.angular.addScaledVector(up, -9.2);
      sim.body.velocity.x -= 2.0;
      wakeLoop();
    } else if (action === 'keyRight') {
      emit({ type: 'interacted' });
      ensureBackPainted();
      cancelSweep();
      setHoveredPlatform(null, 0, 0);
      reportHoverTarget(null);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(sim.body.quaternion);
      sim.body.angular.addScaledVector(up, 9.2);
      sim.body.velocity.x += 2.0;
      wakeLoop();
    }
  }

  // 主渲染循环（纯 rAF 时钟 + 静止真 0fps 休眠）
  let lastTime = 0;
  let elapsed = 0;

  function renderFrame() {
    if (destroyed || contextLost) return;
    cardGroup.position.copy(sim.body.position);
    cardGroup.quaternion.copy(sim.body.quaternion);
    const curBack = (Math.abs(Math.round(sim.twist / Math.PI)) % 2) === 1;
    if (curBack !== lastReportedBack) {
      lastReportedBack = curBack;
      emit({ type: 'faceState', back: curBack });
    }
    updateSoftShadow();
    lanyardRig.update(sim, camera);
    renderer.render(scene, camera);
  }

  function tick(now) {
    raf = 0;
    if (destroyed || contextLost || pageScrolling || !visible || hidden) return;
    const ts = typeof now === 'number' ? now : performance.now();
    const dt = lastTime > 0 ? Math.min(1 / 30, Math.max(1 / 240, (ts - lastTime) / 1000)) : (1 / 120);
    lastTime = ts;
    elapsed += dt;

    const phys = getPhysicsParams(paused, isTouch, lite, reduceMotion);
    stepSimulation(sim, dt, phys, elapsed);
    updateHoverOverlay(dt);
    updateSweep(dt);

    if (!isSimulationFinite(sim)) {
      cancelActiveDrag(true);
      placeHanging(sim, false);
    }

    renderFrame();

    const hoverSettled =
      Math.abs(hoverState.opacity - hoverState.targetOpacity) < 0.004 &&
      Math.abs(hoverState.x - hoverState.targetX) < 0.0004 &&
      Math.abs(hoverState.y - hoverState.targetY) < 0.0004 &&
      Math.abs(sim.hover.rx - sim.hover.targetRx) < 0.0015 &&
      Math.abs(sim.hover.ry - sim.hover.targetRy) < 0.0015;
    const resting = sim.calm > 0.9 && !sim.grab && !sweepActive && hoverSettled && !phys.breathing;
    if (!resting) {
      raf = requestAnimationFrame(tick);
    } else if (!paused && !reduceMotion && !isTouch) {
      scheduleNextSweep();
    }
  }

  function wakeLoop() {
    if (destroyed || contextLost || raf || !visible || hidden || pageScrolling) return;
    sim.calm = 0;
    lastTime = 0;
    raf = requestAnimationFrame(tick);
  }

  function scheduleBackIdlePaint() {
    if (destroyed || backPainted || backIdleTimer || hidden || !visible) return;
    backIdleTimer = setTimeout(function () {
      backIdleTimer = 0;
      if (destroyed || hidden || !visible) return;
      ensureBackPainted();
    }, 1500);
  }

  function setVisibilityState(st) {
    if (typeof st.visible === 'boolean') visible = st.visible;
    if (typeof st.hidden === 'boolean') hidden = st.hidden;
    if (typeof st.scrolling === 'boolean') pageScrolling = st.scrolling;
    if (!visible || hidden || pageScrolling) {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (hidden || !visible) {
        cancelSweep();
        if (backIdleTimer) { clearTimeout(backIdleTimer); backIdleTimer = 0; }
      }
    } else {
      wakeLoop();
      scheduleBackIdlePaint();
      if (!paused && !reduceMotion && !isTouch) scheduleNextSweep();
    }
  }

  function onContextLost(ev) {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    contextLost = true;
    cancelSweep();
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  function onContextRestored() {
    if (destroyed) return;
    contextLost = false;
    renderFrame();
    wakeLoop();
    if (!paused && !reduceMotion && !isTouch) scheduleNextSweep();
  }

  if (canvas && typeof canvas.addEventListener === 'function') {
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelSweep();
    if (backIdleTimer) { clearTimeout(backIdleTimer); backIdleTimer = 0; }
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (canvas && typeof canvas.removeEventListener === 'function') {
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
    }
    disposeGpuResources();
  }

  // 极速异步预编译（紧凑解析式 PBR 着色器，无 CubeUV 耗时）→ 立即渲染首帧并淡入
  cardGroup.position.copy(sim.body.position);
  cardGroup.quaternion.copy(sim.body.quaternion);
  updateSoftShadow();
  lanyardRig.update(sim, camera);

  if (hasParallelCompile && typeof renderer.compileAsync === 'function' && !contextLost) {
    backHoverMesh.visible = true;
    try {
      await Promise.race([
        renderer.compileAsync(scene, camera),
        new Promise(function (resolve) { setTimeout(resolve, 1500); })
      ]);
    } catch (e) { /* ignore */ }
  }
  backHoverMesh.visible = false;
  if (destroyed || isAborted()) {
    destroy();
    return null;
  }

  renderFrame();
  emit({ type: 'ready' });
  lastTime = 0;
  wakeLoop();
  if (!paused && !reduceMotion && !isTouch) scheduleNextSweep();

  // 待进场轻摆完全平息后再静默绘制背面贴图（零 Shader 重编译，仅耗时 ~3ms）
  scheduleBackIdlePaint();

  return {
    resize: function (w, h, nextDpr) {
      if (frameView(w, h, nextDpr)) wakeLoop();
    },
    pointerDown: handlePointerDown,
    pointerMove: handlePointerMove,
    pointerUp: handlePointerUp,
    pointerLeave: handlePointerLeave,
    action: handleAction,
    setVisibility: setVisibilityState,
    destroy
  };
}
