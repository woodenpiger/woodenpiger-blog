/*!
 * Crystal · liquid-lens.js
 * 无框架 SDF 液态玻璃边缘折射引擎
 * - 按真实元素像素空间计算圆角与倒角 SDF（杜绝宽扁横栏纵横比拉伸畸变），内部阅读区 100% 零畸变清晰
 * - Chromium 桌面端启用 SVG feDisplacementMap，移动端 / Safari / Firefox / lite / 减弱透明度自动无感降级为纯 CSS 液态玻璃
 */
(function () {
  'use strict';

  var MAP_CACHE = new Map();
  var MAP_CACHE_MAX = 32;
  var LENS_CLEANUPS = new WeakMap();
  var MOUNTED_ELS = new Set();
  var mountSeq = 0;
  var seq = 0;

  function yieldToMain() {
    if (typeof window !== 'undefined' && window.scheduler && typeof window.scheduler.yield === 'function') {
      return window.scheduler.yield();
    }
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  function nextFrame() {
    return new Promise(function (resolve) { requestAnimationFrame(resolve); });
  }

  function canUseSvgBackdrop() {
    if (typeof window === 'undefined' || typeof CSS === 'undefined') return false;
    var ua = navigator.userAgent || '';
    var isChromium = /Chrome|Chromium|Edg\/|Electron\//.test(ua) && !/OPR\//.test(ua);
    if (!isChromium) return false;
    if (/Android|iPhone|iPad|iPod/i.test(ua)) return false;
    if (window.matchMedia && matchMedia('(pointer: coarse)').matches) return false;
    if (window.matchMedia && matchMedia('(prefers-reduced-transparency: reduce)').matches) return false;
    var root = document.documentElement;
    if (root && root.dataset && root.dataset.perf === 'lite') return false;
    if (root && root.getAttribute('data-theme') === 'dark') return false;
    return CSS.supports('backdrop-filter', 'blur(10px)');
  }

  var CRC32_TABLE = null;

  function getCrcTable() {
    if (CRC32_TABLE) return CRC32_TABLE;
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      t[n] = c >>> 0;
    }
    CRC32_TABLE = t;
    return t;
  }

  function crc32(bytes, start, len) {
    var table = getCrcTable();
    var c = 0xffffffff;
    var end = start + len;
    for (var i = start; i < end; i++) {
      c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function writeU32BE(buf, pos, val) {
    buf[pos] = (val >>> 24) & 0xff;
    buf[pos + 1] = (val >>> 16) & 0xff;
    buf[pos + 2] = (val >>> 8) & 0xff;
    buf[pos + 3] = val & 0xff;
  }

  function encodeRgbaPngDataUrl(w, h, rgba) {
    var rowStride = 1 + w * 4;
    var rawLen = h * rowStride;
    var raw = new Uint8Array(rawLen);
    var srcRowBytes = w * 4;
    for (var y = 0; y < h; y++) {
      var dst = y * rowStride;
      raw[dst] = 0;
      raw.set(rgba.subarray(y * srcRowBytes, (y + 1) * srcRowBytes), dst + 1);
    }

    // Adler-32 over raw scanlines
    var s1 = 1;
    var s2 = 0;
    var i = 0;
    while (i < rawLen) {
      var end = Math.min(rawLen, i + 5552);
      for (; i < end; i++) {
        s1 += raw[i];
        s2 += s1;
      }
      s1 %= 65521;
      s2 %= 65521;
    }
    var adler = ((s2 << 16) | s1) >>> 0;

    // Zlib stream with stored (uncompressed) DEFLATE blocks (max 65535 bytes per block)
    var blockCount = Math.max(1, Math.ceil(rawLen / 65535));
    var zlibLen = 2 + blockCount * 5 + rawLen + 4;
    var idatData = new Uint8Array(zlibLen);
    idatData[0] = 0x78;
    idatData[1] = 0x01;
    var zp = 2;
    var offset = 0;
    while (offset < rawLen || (rawLen === 0 && offset === 0)) {
      var blkLen = Math.min(65535, rawLen - offset);
      var isLast = offset + blkLen >= rawLen;
      idatData[zp++] = isLast ? 0x01 : 0x00;
      idatData[zp++] = blkLen & 0xff;
      idatData[zp++] = (blkLen >>> 8) & 0xff;
      idatData[zp++] = (~blkLen) & 0xff;
      idatData[zp++] = ((~blkLen) >>> 8) & 0xff;
      if (blkLen > 0) {
        idatData.set(raw.subarray(offset, offset + blkLen), zp);
        zp += blkLen;
      }
      offset += blkLen;
      if (rawLen === 0) break;
    }
    writeU32BE(idatData, zp, adler);

    // Total PNG size: 8 sig + (12 + 13 IHDR) + (12 + zlibLen IDAT) + 12 IEND
    var png = new Uint8Array(8 + 25 + 12 + zlibLen + 12);
    png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
    var p = 8;

    // IHDR
    writeU32BE(png, p, 13);
    png[p + 4] = 73; png[p + 5] = 72; png[p + 6] = 68; png[p + 7] = 82;
    writeU32BE(png, p + 8, w);
    writeU32BE(png, p + 12, h);
    png[p + 16] = 8;
    png[p + 17] = 6;
    png[p + 18] = 0;
    png[p + 19] = 0;
    png[p + 20] = 0;
    writeU32BE(png, p + 21, crc32(png, p + 4, 17));
    p += 25;

    // IDAT
    writeU32BE(png, p, zlibLen);
    png[p + 4] = 73; png[p + 5] = 68; png[p + 6] = 65; png[p + 7] = 84;
    png.set(idatData, p + 8);
    writeU32BE(png, p + 8 + zlibLen, crc32(png, p + 4, 4 + zlibLen));
    p += 12 + zlibLen;

    // IEND
    writeU32BE(png, p, 0);
    png[p + 4] = 73; png[p + 5] = 69; png[p + 6] = 78; png[p + 7] = 68;
    writeU32BE(png, p + 8, crc32(png, p + 4, 4));

    var bin = '';
    for (var j = 0; j < png.length; j += 8192) {
      bin += String.fromCharCode.apply(null, png.subarray(j, j + 8192));
    }
    return 'data:image/png;base64,' + btoa(bin);
  }

  function buildBezelMap(realW, realH, radius, bezelPx) {
    var rw = Math.max(24, Math.round(realW));
    var rh = Math.max(24, Math.round(realH));
    var r = Math.max(4, Math.min(Math.floor(Math.min(rw, rh) * 0.49), Math.round(radius)));
    var b = Math.max(6, Math.min(Math.floor(Math.min(rw, rh) * 0.35), Math.round(bezelPx)));

    var ratio = Math.min(1, 160 / Math.max(rw, rh));
    var w = Math.max(40, Math.min(160, Math.round(rw * ratio)));
    var h = Math.max(28, Math.min(160, Math.round(rh * ratio)));

    // 量化缓存键（宽/高 8px、圆角 4px、倒角 2px）：避免胶囊高度微调 1-2px 击穿缓存
    var qW = Math.round(rw / 8) * 8;
    var qH = Math.round(rh / 8) * 8;
    var qR = Math.round(r / 4) * 4;
    var qB = Math.round(b / 2) * 2;
    var key = qW + 'x' + qH + 'r' + qR + 'b' + qB;
    if (MAP_CACHE.has(key)) return MAP_CACHE.get(key);

    var d = new Uint8Array(w * h * 4);
    var hw = rw * 0.5;
    var hh = rh * 0.5;
    var ihw = Math.max(0, hw - r);
    var ihh = Math.max(0, hh - r);

    for (var y = 0; y < h; y++) {
      var py = ((y + 0.5) / h) * rh - hh;
      var qy = Math.abs(py) - ihh;
      var oy = Math.max(qy, 0);
      for (var x = 0; x < w; x++) {
        var px = ((x + 0.5) / w) * rw - hw;
        var qx = Math.abs(px) - ihw;
        var ox = Math.max(qx, 0);
        var out = Math.hypot(ox, oy);
        var ins = Math.min(Math.max(qx, qy), 0);
        var sdf = out + ins - r;

        var dx = 0;
        var dy = 0;
        if (sdf < 0 && sdf > -b) {
          var t = 1 + sdf / b;
          var slope = t * t * Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
          var nx = 0;
          var ny = 0;
          if (out > 0.0001) {
            nx = (ox / out) * Math.sign(px);
            ny = (oy / out) * Math.sign(py);
          } else if (qx > qy) {
            nx = Math.sign(px);
          } else {
            ny = Math.sign(py);
          }
          dx = -nx * slope;
          dy = -ny * slope;
        }

        var idx = (y * w + x) * 4;
        d[idx] = Math.max(0, Math.min(255, Math.round(128 + dx * 127)));
        d[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy * 127)));
        d[idx + 2] = 128;
        d[idx + 3] = 255;
      }
    }

    var url = encodeRgbaPngDataUrl(w, h, d);
    if (MAP_CACHE.size >= MAP_CACHE_MAX) {
      var oldest = MAP_CACHE.keys().next().value;
      if (oldest !== undefined) MAP_CACHE.delete(oldest);
    }
    MAP_CACHE.set(key, url);
    return url;
  }

  function getDefs() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.getElementById('crystal-svg-defs');
    if (!svg) {
      svg = document.createElementNS(ns, 'svg');
      svg.id = 'crystal-svg-defs';
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.setAttribute('class', 'lens-defs');
      svg.appendChild(document.createElementNS(ns, 'defs'));
      (document.body || document.documentElement).appendChild(svg);
    }
    return svg.querySelector('defs');
  }

  function detachLiquidLens(el) {
    if (!el) return;
    var fn = LENS_CLEANUPS.get(el);
    if (fn) {
      LENS_CLEANUPS.delete(el);
      fn();
    }
  }

  function attachLiquidLens(el, opts, preMeasured) {
    if (!el || !canUseSvgBackdrop()) return function () {};
    detachLiquidLens(el);
    opts = opts || {};
    var bezelPx = opts.bezelPx != null ? opts.bezelPx : 20;
    var scale = opts.scale != null ? opts.scale : 18;
    var blur = Math.min(20, opts.blur != null ? opts.blur : 18);
    var saturate = opts.saturate != null ? opts.saturate : 175;
    var brightness = opts.brightness != null ? opts.brightness : 1.03;

    var ns = 'http://www.w3.org/2000/svg';
    var id = 'crystal-lens-' + (++seq);
    var filter = null;
    var feImg = null;
    var lastW = 0;
    var lastH = 0;
    var lastUrl = '';
    var filterApplied = false;
    var resizeTimer = 0;
    var resizeRaf = 0;
    var filterVal = 'url(#' + id + ') blur(' + blur + 'px) saturate(' + saturate + '%) brightness(' + brightness + ')';

    function ensureFilter() {
      if (filter) return;
      var defs = getDefs();
      filter = document.createElementNS(ns, 'filter');
      filter.id = id;
      filter.setAttribute('x', '0%');
      filter.setAttribute('y', '0%');
      filter.setAttribute('width', '100%');
      filter.setAttribute('height', '100%');
      filter.setAttribute('color-interpolation-filters', 'sRGB');

      feImg = document.createElementNS(ns, 'feImage');
      feImg.setAttribute('preserveAspectRatio', 'none');
      feImg.setAttribute('result', 'disp-map');
      filter.appendChild(feImg);

      var disp = document.createElementNS(ns, 'feDisplacementMap');
      disp.setAttribute('in', 'SourceGraphic');
      disp.setAttribute('in2', 'disp-map');
      disp.setAttribute('scale', String(scale));
      disp.setAttribute('xChannelSelector', 'R');
      disp.setAttribute('yChannelSelector', 'G');
      filter.appendChild(disp);

      defs.appendChild(filter);
    }

    function applyGeometry(w, h, rad) {
      if (w < 24 || h < 24 || (w === lastW && h === lastH)) return false;
      lastW = w;
      lastH = h;
      var url = buildBezelMap(w, h, rad, bezelPx);
      if (url) {
        ensureFilter();
        if (url !== lastUrl) {
          lastUrl = url;
          feImg.setAttribute('href', url);
        }
        if (!filterApplied) {
          el.style.backdropFilter = filterVal;
          el.style.webkitBackdropFilter = filterVal;
          filterApplied = true;
        }
        return true;
      }
      return false;
    }

    function update() {
      if (!el.isConnected) {
        cleanup();
        return false;
      }
      var rect = el.getBoundingClientRect();
      var w = Math.round(rect.width);
      var h = Math.round(rect.height);
      if (w < 24 || h < 24 || (w === lastW && h === lastH)) return false;
      var cs = getComputedStyle(el);
      var rad = parseFloat(cs.borderTopLeftRadius) || 20;
      return applyGeometry(w, h, rad);
    }

    function scheduleUpdate() {
      if (!el.isConnected) {
        cleanup();
        return;
      }
      if (!filterApplied) {
        if (!resizeRaf) {
          resizeRaf = requestAnimationFrame(function () {
            resizeRaf = 0;
            update();
          });
        }
        return;
      }
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        resizeTimer = 0;
        update();
      }, 120);
    }

    var ro = null;
    var cleanup = function () {
      clearTimeout(resizeTimer);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      if (ro) ro.disconnect();
      if (filter) {
        filter.remove();
        filter = null;
        feImg = null;
      }
      if (filterApplied) {
        el.style.removeProperty('backdrop-filter');
        el.style.removeProperty('-webkit-backdrop-filter');
        filterApplied = false;
      }
      if (LENS_CLEANUPS.get(el) === cleanup) LENS_CLEANUPS.delete(el);
      MOUNTED_ELS.delete(el);
    };

    if (preMeasured) {
      if (preMeasured.w >= 24 && preMeasured.h >= 24) {
        applyGeometry(preMeasured.w, preMeasured.h, preMeasured.rad);
      }
    } else {
      update();
    }
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleUpdate);
      ro.observe(el);
    }
    LENS_CLEANUPS.set(el, cleanup);
    MOUNTED_ELS.add(el);
    return cleanup;
  }

  function readLensOpts(el) {
    var bezel = el.dataset.liquidBezel != null ? Number(el.dataset.liquidBezel) : null;
    var sc = el.dataset.liquidScale != null ? Number(el.dataset.liquidScale) : null;
    var bl = el.dataset.liquidBlur != null ? Number(el.dataset.liquidBlur) : null;
    var sat = el.dataset.liquidSaturate != null ? Number(el.dataset.liquidSaturate) : null;
    var bri = el.dataset.liquidBrightness != null ? Number(el.dataset.liquidBrightness) : null;
    return {
      bezelPx: bezel != null && !isNaN(bezel) ? bezel : 20,
      scale: sc != null && !isNaN(sc) ? sc : 18,
      blur: bl != null && !isNaN(bl) ? bl : 18,
      saturate: sat != null && !isNaN(sat) ? sat : 175,
      brightness: bri != null && !isNaN(bri) ? bri : 1.03
    };
  }

  // 供分类筛选切回「全部」等 DOM 重挂载场景恢复透镜
  window.crystalAttachLiquidLens = function (el, opts) {
    if (!el || !el.isConnected || !canUseSvgBackdrop()) return null;
    if (LENS_CLEANUPS.has(el)) return LENS_CLEANUPS.get(el);
    return attachLiquidLens(el, opts || readLensOpts(el));
  };

  function detachAll() {
    mountSeq++;
    var list = Array.from(MOUNTED_ELS);
    for (var i = 0; i < list.length; i++) {
      detachLiquidLens(list[i]);
    }
  }
  window.crystalDetachLiquidLensAll = detachAll;

  async function mountAll() {
    detachAll();
    var myMount = mountSeq;
    if (!canUseSvgBackdrop()) return;
    await nextFrame();
    if (myMount !== mountSeq || !canUseSvgBackdrop()) return;
    await yieldToMain();
    if (myMount !== mountSeq || !canUseSvgBackdrop()) return;

    var els = Array.prototype.slice.call(document.querySelectorAll('[data-liquid-lens]')).filter(function (el) {
      if (el.closest('dialog:not([open])')) return false;
      return getComputedStyle(el).position !== 'sticky';
    });
    if (!els.length) return;

    // 统一先批量读取几何尺寸与圆角，杜绝读写交替导致的同步强制回流（Layout Thrashing）
    var items = els.map(function (el) {
      var rect = el.getBoundingClientRect();
      var w = Math.round(rect.width);
      var h = Math.round(rect.height);
      var rad = (w >= 24 && h >= 24) ? (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20) : 20;
      return { el: el, w: w, h: h, rad: rad };
    });

    for (var i = 0; i < items.length; i++) {
      if (myMount !== mountSeq || !canUseSvgBackdrop()) {
        detachAll();
        return;
      }
      var item = items[i];
      var el = item.el;
      if (!el.isConnected) continue;
      attachLiquidLens(el, readLensOpts(el), { w: item.w, h: item.h, rad: item.rad });

      if (item.w >= 24 && item.h >= 24 && i < items.length - 1) {
        await yieldToMain();
      }
    }
  }

  function scheduleMount() {
    var vt = window.__crystalActiveVT;
    var run = function () {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(mountAll, { timeout: 260 });
      else setTimeout(mountAll, 32);
    };
    if (vt && vt.finished) vt.finished.finally(run);
    else run();
  }

  var deferredMountTimer = 0;

  function init() {
    window.addEventListener('crystal-theme-change', function (e) {
      if (deferredMountTimer) {
        clearTimeout(deferredMountTimer);
        deferredMountTimer = 0;
      }
      if (e && e.detail && e.detail.theme === 'dark') {
        detachAll();
        return;
      }
      var busyUntil = window.__crystalThemeSwitchUntil || 0;
      var waitMs = Math.ceil(busyUntil - performance.now());
      if (waitMs > 0) {
        deferredMountTimer = setTimeout(function () {
          deferredMountTimer = 0;
          if (document.documentElement.getAttribute('data-theme') !== 'dark') {
            scheduleMount();
          }
        }, Math.max(40, waitMs));
      } else {
        scheduleMount();
      }
    });
    if (document.prerendering) {
      document.addEventListener('prerenderingchange', scheduleMount, { once: true });
      return;
    }
    scheduleMount();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
