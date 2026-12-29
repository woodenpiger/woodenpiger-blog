/*!
 * Crystal · idcard.js  (v9 · Ultra-Light Main-Thread Controller)
 * 主线程零 Three.js 静态依赖（< 9KB）：
 *   - 优先走方案 B：OffscreenCanvas + Web Worker 独立线程渲染，主线程零长任务
 *   - 自动回退方案 A：动态 import('./idcard/engine.js') + 逐张贴图切片上传
 *   - 兼容 BFCache 恢复、同步用户手势打开外链/复制邮箱、window 兜底松手与 WebGL 不可用降级展示
 */

const STAGE = document.getElementById('idcard-canvas');
const DATA_EL = document.getElementById('idcard-data');
const ANNOUNCE_EL = document.getElementById('idcard-live');
const TIP_EL = document.getElementById('idcard-hover-tip');

if (STAGE && DATA_EL) {
  let DATA = { card: {}, platforms: [], brandText: document.title || 'Blog', strapText: 'WOODENPIGER' };
  try { DATA = JSON.parse(DATA_EL.textContent || '{}') || DATA; } catch (e) { /* default */ }

  const reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const lite = document.documentElement.getAttribute('data-perf') === 'lite';
  const isTouch = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  let tBoot = performance.now();

  window.__idcardDiag = { mode: 'pending', readyMs: -1, error: null };

  let paused = reduceMotion;
  let interacted = false;
  let ready = false;
  let destroyed = false;
  let fallbackAttempted = false;
  let bootToken = 0;

  let cachedRect = null;
  let stageW = 680;
  let stageH = 660;
  let lastSentW = 0;
  let lastSentH = 0;
  let lastSentDpr = 0;
  let controller = null; // { post, destroy }
  let activeCanvas = null;
  let pendingMove = null;
  let moveRaf = 0;

  // 用于保持同步用户手势激活（解决 Safari 下跨 Worker window.open / execCommand 失效）
  let hoveredTarget = null;
  let pressedTarget = null;
  let activePress = null;
  let activePointerId = null;

  let lastAnnounced = '';
  let announceTimer = 0;
  let toastTimer = 0;
  let copyBtnTimer = 0;
  let scrollTimer = 0;
  let roTimer = 0;

  function flushPendingMove() {
    if (moveRaf) { cancelAnimationFrame(moveRaf); moveRaf = 0; }
    if (!pendingMove || !controller) { pendingMove = null; return; }
    const msg = pendingMove;
    pendingMove = null;
    controller.post(msg);
  }

  function announce(msg) {
    if (!ANNOUNCE_EL || !msg) return;
    let out = String(msg);
    if (out === lastAnnounced) out += '\u00A0';
    lastAnnounced = out;
    clearTimeout(announceTimer);
    ANNOUNCE_EL.textContent = '';
    announceTimer = setTimeout(function () {
      announceTimer = 0;
      ANNOUNCE_EL.textContent = out;
    }, 30);
  }

  function showToast(msg) {
    if (!msg) return false;
    if (typeof window.crystalToast === 'function') {
      window.crystalToast(msg);
      return true;
    }
    const toast = document.getElementById('crystal-toast');
    if (!toast) return false;
    const textEl = toast.querySelector('.toast__text');
    if (textEl) textEl.textContent = msg;
    toast.classList.add('is-shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove('is-shown');
    }, 2200);
    return true;
  }

  function legacyCopy(text) {
    const prevFocus = document.activeElement;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try {
      return document.execCommand('copy');
    } catch (e) {
      return false;
    } finally {
      ta.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }
    }
  }

  function finishCopyFeedback(email, ok) {
    const copyBtn = document.querySelector('[data-idcard-action="copy-email"]');
    if (copyBtn) {
      clearTimeout(copyBtnTimer);
      copyBtn.removeAttribute('data-copied');
      if (ok) {
        copyBtn.setAttribute('data-copied', '');
        copyBtnTimer = setTimeout(function () {
          copyBtn.removeAttribute('data-copied');
        }, 2000);
      }
    }
    const feedback = ok ? ('已复制邮箱：' + email) : '复制失败，请手动复制邮箱';
    // #crystal-toast 本身已是 role="status" aria-live="polite"，避免与 #idcard-live 双重播报
    if (!showToast(feedback)) announce(feedback);
  }

  function copyEmailAddress(rawEmail) {
    const email = String(rawEmail || (DATA.card && DATA.card.email) || '').trim();
    if (!email) return;

    if (window.isSecureContext && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(email).then(
        function () { finishCopyFeedback(email, true); },
        function () { finishCopyFeedback(email, legacyCopy(email)); }
      );
      return;
    }
    finishCopyFeedback(email, legacyCopy(email));
  }

  function updatePauseButton() {
    const btn = document.querySelector('[data-idcard-action="pause"]');
    if (!btn) return;
    btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
  }
  updatePauseButton();

  function measureRect() {
    cachedRect = STAGE.getBoundingClientRect();
    stageW = Math.max(260, Math.round(cachedRect.width || STAGE.clientWidth || 680));
    stageH = Math.max(380, Math.round(cachedRect.height || STAGE.clientHeight || 660));
  }

  function resolveSafeUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    try {
      const u = new URL(s, window.location.origin);
      if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:') {
        return u.href;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function openSafeLink(info) {
    const safeUrl = resolveSafeUrl(info && info.url);
    if (!safeUrl) return false;
    if (info.internal) {
      window.location.href = safeUrl;
      announce('正在打开 ' + (info.name || '链接'));
      return true;
    }
    const win = window.open(safeUrl, '_blank', 'noopener,noreferrer');
    if (win) {
      announce('正在打开 ' + (info.name || '链接'));
      return true;
    }
    const blockedMsg = '外链窗口被浏览器拦截，请允许弹窗或使用下方无障碍链接访问';
    if (!showToast(blockedMsg)) announce(blockedMsg);
    return false;
  }

  function clearTransientUi() {
    STAGE.classList.remove('is-dragging');
    STAGE.dataset.cursor = 'default';
    if (TIP_EL) TIP_EL.classList.remove('is-shown');
    hoveredTarget = null;
    pressedTarget = null;
    activePress = null;
    activePointerId = null;
  }

  function renderWebglFallback(reason) {
    window.__idcardDiag.mode = 'failed';
    window.__idcardDiag.error = reason || 'webgl_unavailable';
    clearTransientUi();
    STAGE.classList.add('is-fallback');
    if (activeCanvas && activeCanvas.parentNode) {
      activeCanvas.parentNode.removeChild(activeCanvas);
      activeCanvas = null;
    }
    if (!STAGE.querySelector('.idcard-fallback--runtime')) {
      const p = document.createElement('p');
      p.className = 'idcard-fallback idcard-fallback--runtime';
      p.textContent = '当前环境暂不支持 WebGL 3D 渲染，已为你展开文字名片信息。';
      STAGE.appendChild(p);
    }
    const a11yCard = document.querySelector('.idcard-a11y-card');
    if (a11yCard) a11yCard.classList.remove('visually-hidden');
    dockButtons.forEach(function (btn) {
      if (btn.getAttribute('data-idcard-action') !== 'copy-email') {
        btn.disabled = true;
      }
    });
  }

  function handleEngineEvent(msg) {
    if (!msg || destroyed) return;
    if (msg.type === 'ready') {
      if (ready) return;
      ready = true;
      window.__idcardDiag.readyMs = Math.round(performance.now() - tBoot);
      STAGE.classList.add('is-ready');
    } else if (msg.type === 'cursor') {
      if (STAGE.dataset.cursor !== msg.mode) STAGE.dataset.cursor = msg.mode;
    } else if (msg.type === 'dragging') {
      STAGE.classList.toggle('is-dragging', !!msg.active);
    } else if (msg.type === 'interacted') {
      if (!interacted) {
        interacted = true;
        STAGE.classList.add('has-interacted');
      }
    } else if (msg.type === 'capture') {
      try { if (activeCanvas) activeCanvas.setPointerCapture(msg.pointerId); } catch (e) { /* ignore */ }
    } else if (msg.type === 'release') {
      try { if (activeCanvas) activeCanvas.releasePointerCapture(msg.pointerId); } catch (e) { /* ignore */ }
    } else if (msg.type === 'hoverTarget') {
      hoveredTarget = msg.target || null;
    } else if (msg.type === 'pressTarget') {
      if (activePress && msg.pointerId === activePress.pointerId) {
        pressedTarget = msg.target || null;
      }
    } else if (msg.type === 'tip') {
      if (!TIP_EL) return;
      if (msg.text) {
        TIP_EL.textContent = msg.text;
        TIP_EL.classList.add('is-shown');
        const tipW = TIP_EL.offsetWidth || 120;
        const tipH = TIP_EL.offsetHeight || 28;
        const tx = Math.max(8, Math.min(stageW - tipW - 8, Math.round(msg.x + 12)));
        const ty = Math.max(8, Math.min(stageH - tipH - 8, Math.round(msg.y - 34)));
        TIP_EL.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0)';
      } else {
        TIP_EL.classList.remove('is-shown');
      }
    } else if (msg.type === 'openLink') {
      openSafeLink(msg);
    } else if (msg.type === 'copyEmail') {
      copyEmailAddress(msg.email);
    } else if (msg.type === 'faceState') {
      const isBack = !!msg.back;
      STAGE.dataset.face = isBack ? 'back' : 'front';
      const faceEl = document.getElementById('idcard-face-label');
      if (faceEl) faceEl.textContent = isBack ? 'FACE B · 背面社交' : 'FACE A · 正面名片';
    } else if (msg.type === 'announce') {
      announce(msg.msg);
    } else if (msg.type === 'pausedState') {
      paused = !!msg.paused;
      updatePauseButton();
    }
  }

  function createStageCanvas() {
    if (activeCanvas && activeCanvas.parentNode) {
      activeCanvas.parentNode.removeChild(activeCanvas);
    }
    const c = document.createElement('canvas');
    c.className = 'idcard-gl-canvas';
    c.width = stageW;
    c.height = stageH;
    bindCanvasEvents(c);
    STAGE.appendChild(c);
    activeCanvas = c;
    return c;
  }

  function localCoords(clientX, clientY) {
    const r = cachedRect || STAGE.getBoundingClientRect();
    cachedRect = r;
    return { x: clientX - r.left, y: clientY - r.top };
  }

  function finishPointerInteraction(ev, eventType) {
    if (!controller) return;
    if (activePointerId != null && ev.pointerId != null && ev.pointerId !== activePointerId) return;
    if (activePointerId == null && !activePress) return;

    flushPendingMove();
    const pt = localCoords(ev.clientX || 0, ev.clientY || 0);
    let handledOnMain = false;

    if (
      eventType === 'pointerup' &&
      activePress &&
      (ev.pointerId == null || ev.pointerId === activePress.pointerId) &&
      !activePress.moved &&
      performance.now() - activePress.time < 420 &&
      pressedTarget
    ) {
      if (pressedTarget.kind === 'link') {
        openSafeLink(pressedTarget);
        handledOnMain = true;
      } else if (pressedTarget.kind === 'email') {
        copyEmailAddress(pressedTarget.email);
        handledOnMain = true;
      }
    }

    const pid = ev.pointerId != null ? ev.pointerId : activePointerId;
    activePointerId = null;
    activePress = null;
    pressedTarget = null;

    controller.post({
      type: 'pointerUp',
      eventType: eventType,
      x: pt.x,
      y: pt.y,
      pointerId: pid,
      pointerType: ev.pointerType || 'mouse',
      handledOnMain: handledOnMain
    });
  }

  function bindCanvasEvents(canvas) {
    canvas.addEventListener('pointerdown', function (ev) {
      if (ev.button > 0 || !controller || activePointerId != null) return;
      measureRect();
      const pt = localCoords(ev.clientX, ev.clientY);
      activePointerId = ev.pointerId;
      activePress = {
        pointerId: ev.pointerId,
        x: pt.x,
        y: pt.y,
        time: performance.now(),
        moved: false
      };
      pressedTarget = ev.pointerType === 'touch' ? null : hoveredTarget;
      controller.post({
        type: 'pointerDown',
        x: pt.x,
        y: pt.y,
        button: ev.button,
        pointerId: ev.pointerId,
        pointerType: ev.pointerType
      });
    });

    canvas.addEventListener('pointermove', function (ev) {
      if (!controller) return;
      const pt = localCoords(ev.clientX, ev.clientY);
      if (activePress && ev.pointerId === activePress.pointerId && !activePress.moved) {
        if (Math.hypot(pt.x - activePress.x, pt.y - activePress.y) > 5) {
          activePress.moved = true;
          pressedTarget = null;
        }
      }
      pendingMove = {
        type: 'pointerMove',
        x: pt.x,
        y: pt.y,
        buttons: ev.buttons,
        pointerId: ev.pointerId,
        pointerType: ev.pointerType
      };
      if (!moveRaf) {
        moveRaf = requestAnimationFrame(flushPendingMove);
      }
    }, { passive: true });

    canvas.addEventListener('pointerup', function (ev) {
      finishPointerInteraction(ev, 'pointerup');
    });
    canvas.addEventListener('pointercancel', function (ev) {
      finishPointerInteraction(ev, 'pointercancel');
    });
    canvas.addEventListener('lostpointercapture', function (ev) {
      finishPointerInteraction(ev, 'lostpointercapture');
    });

    canvas.addEventListener('pointerleave', function () {
      if (!controller) return;
      if (moveRaf) { cancelAnimationFrame(moveRaf); moveRaf = 0; }
      pendingMove = null;
      if (!STAGE.classList.contains('is-dragging')) {
        activePress = null;
        pressedTarget = null;
        activePointerId = null;
      }
      controller.post({ type: 'pointerLeave' });
    });

    // 移动端单指仅在命中卡片居中范围时阻止纵向滚动，其余区域自由滚屏
    canvas.addEventListener('touchstart', function (ev) {
      if (ev.touches.length !== 1) return;
      measureRect();
      const t = ev.touches[0];
      const pt = localCoords(t.clientX, t.clientY);
      const cardHApprox = stageH * 0.615;
      const cardHalfW = Math.min(stageW * 0.44, (cardHApprox / 1.618) * 0.52);
      if (
        pt.x >= stageW * 0.5 - cardHalfW &&
        pt.x <= stageW * 0.5 + cardHalfW &&
        pt.y >= stageH * 0.27 &&
        pt.y <= stageH * 0.91
      ) {
        ev.preventDefault();
      }
    }, { passive: false });
  }

  // window 兜底松手/失焦监听，彻底防止跨线程 setPointerCapture 失败导致拖拽卡死
  window.addEventListener('pointerup', function (ev) {
    if (activePointerId != null && ev.pointerId === activePointerId) {
      finishPointerInteraction(ev, 'pointerup');
    }
  });
  window.addEventListener('pointercancel', function (ev) {
    if (activePointerId != null && ev.pointerId === activePointerId) {
      finishPointerInteraction(ev, 'pointercancel');
    }
  });
  window.addEventListener('blur', function () {
    if (activePointerId != null) {
      finishPointerInteraction({ pointerId: activePointerId, pointerType: 'mouse' }, 'pointercancel');
    }
  });

  async function loadAvatarBitmap(url) {
    if (!url) return null;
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
        } catch (e) { /* SVG 等尝试 Image 回退 */ }
      }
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
    } catch (e) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function closeBitmapSafe(bmp) {
    if (bmp && typeof bmp.close === 'function') {
      try { bmp.close(); } catch (e) { /* ignore */ }
    }
  }

  async function startFallback(avatarUrl, token) {
    if (destroyed || token !== bootToken) return false;
    fallbackAttempted = true;
    window.__idcardDiag.mode = 'fallback-main';
    measureRect();
    const initW = stageW;
    const initH = stageH;
    const initDpr = window.devicePixelRatio || 1;
    const canvas = createStageCanvas();
    const avatarBitmap = await loadAvatarBitmap(avatarUrl);
    if (destroyed || token !== bootToken) {
      closeBitmapSafe(avatarBitmap);
      return false;
    }

    let engine = null;
    try {
      const mod = await import('./idcard/engine.js');
      if (destroyed || token !== bootToken) {
        closeBitmapSafe(avatarBitmap);
        return false;
      }

      engine = await mod.createCardEngine({
        canvas,
        width: initW,
        height: initH,
        dpr: initDpr,
        card: DATA.card || {},
        platforms: DATA.platforms || [],
        brandText: DATA.brandText || document.title || 'Blog',
        strapText: DATA.strapText || 'WOODENPIGER',
        avatarBitmap,
        reduceMotion,
        lite,
        isTouch,
        hidden: document.hidden,
        sliceUploads: true,
        isAborted: function () { return destroyed || token !== bootToken; },
        emit: handleEngineEvent
      });
    } catch (err) {
      closeBitmapSafe(avatarBitmap);
      throw err;
    }

    if (!engine) return false;
    if (destroyed || token !== bootToken) {
      engine.destroy();
      return false;
    }

    lastSentW = initW;
    lastSentH = initH;
    lastSentDpr = initDpr;

    controller = {
      post: function (msg) {
        if (!engine) return;
        if (msg.type === 'resize') engine.resize(msg.width, msg.height, msg.dpr);
        else if (msg.type === 'pointerDown') engine.pointerDown(msg);
        else if (msg.type === 'pointerMove') engine.pointerMove(msg);
        else if (msg.type === 'pointerUp') engine.pointerUp(msg);
        else if (msg.type === 'pointerLeave') engine.pointerLeave();
        else if (msg.type === 'action') engine.action(msg.action);
        else if (msg.type === 'visibility') engine.setVisibility(msg);
      },
      destroy: function () {
        if (engine) { engine.destroy(); engine = null; }
      }
    };

    syncResizeIfChanged();
    return true;
  }

  function recoverWorkerRuntimeCrash(token, reason) {
    if (destroyed || token !== bootToken) return;
    clearTransientUi();
    ready = false;
    STAGE.classList.remove('is-ready');
    if (controller) {
      controller.destroy();
      controller = null;
    }
    if (!fallbackAttempted) {
      startFallback((DATA.card && DATA.card.avatar) || '', token).catch(function (err) {
        renderWebglFallback((err && err.message) ? err.message : reason);
      });
    } else {
      renderWebglFallback(reason);
    }
  }

  function startWorker(token) {
    const canOffscreen = typeof Worker === 'function' &&
      typeof OffscreenCanvas === 'function' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function';

    if (!canOffscreen) return Promise.resolve(false);

    const canvas = createStageCanvas();
    let offscreen = null;
    try {
      offscreen = canvas.transferControlToOffscreen();
    } catch (e) {
      return Promise.resolve(false);
    }

    let worker = null;
    try {
      worker = new Worker(new URL('./idcard/worker.js', import.meta.url), { type: 'module' });
    } catch (e) {
      return Promise.resolve(false);
    }

    let avatarUrl = (DATA.card && DATA.card.avatar) || '';
    if (avatarUrl) {
      try { avatarUrl = new URL(avatarUrl, window.location.href).href; } catch (e) { /* keep raw */ }
    }

    window.__idcardDiag.mode = 'worker';

    return new Promise(function (resolveInit) {
      let settled = false;
      let terminateTimer = 0;
      const fallbackTimer = setTimeout(function () {
        if (settled || ready) return;
        settled = true;
        window.__idcardDiag.error = 'worker_timeout';
        try { worker.terminate(); } catch (e) { /* ignore */ }
        controller = null;
        resolveInit(false);
      }, 4500);

      function failWorker(reason) {
        window.__idcardDiag.error = reason;
        if (!ready && !settled) {
          settled = true;
          clearTimeout(fallbackTimer);
          try { worker.terminate(); } catch (e) { /* ignore */ }
          controller = null;
          resolveInit(false);
        } else if (ready) {
          recoverWorkerRuntimeCrash(token, reason);
        }
      }

      worker.onmessage = function (ev) {
        if (destroyed || token !== bootToken) return;
        const msg = ev.data || {};
        if (msg.type === 'error') {
          failWorker(msg.message || 'worker_error');
          return;
        }
        if (msg.type === 'ready' && !settled) {
          settled = true;
          clearTimeout(fallbackTimer);
          resolveInit(true);
        }
        handleEngineEvent(msg);
      };

      worker.onerror = function (err) {
        failWorker((err && err.message) ? err.message : 'worker_runtime_error');
      };

      worker.onmessageerror = function () {
        failWorker('worker_message_error');
      };

      controller = {
        post: function (msg) {
          worker.postMessage(msg);
        },
        destroy: function () {
          clearTimeout(fallbackTimer);
          if (terminateTimer) { clearTimeout(terminateTimer); terminateTimer = 0; }
          try { worker.postMessage({ type: 'destroy' }); } catch (e) { /* ignore */ }
          terminateTimer = setTimeout(function () {
            terminateTimer = 0;
            try { worker.terminate(); } catch (e) { /* ignore */ }
          }, 50);
        }
      };

      const initDpr = window.devicePixelRatio || 1;
      lastSentW = stageW;
      lastSentH = stageH;
      lastSentDpr = initDpr;
      worker.postMessage({
        type: 'init',
        canvas: offscreen,
        width: stageW,
        height: stageH,
        dpr: initDpr,
        card: DATA.card || {},
        platforms: DATA.platforms || [],
        brandText: DATA.brandText || document.title || 'Blog',
        strapText: DATA.strapText || 'WOODENPIGER',
        avatarUrl,
        reduceMotion,
        lite,
        isTouch,
        hidden: document.hidden
      }, [offscreen]);
    });
  }

  // 全局悬浮控制坞、roving-tabindex 回退与键盘监听
  const toolbarEl = document.getElementById('idcard-toolbar');
  const dockButtons = Array.prototype.slice.call(document.querySelectorAll('[data-idcard-action]'));
  dockButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      const act = btn.getAttribute('data-idcard-action');
      if (act === 'copy-email') {
        copyEmailAddress(btn.getAttribute('data-email'));
        return;
      }
      if (controller) controller.post({ type: 'action', action: act });
    });
  });

  if (toolbarEl && dockButtons.length && !('focusGroup' in HTMLElement.prototype)) {
    dockButtons.forEach(function (b, idx) { b.tabIndex = idx === 0 ? 0 : -1; });
    toolbarEl.addEventListener('focusin', function (ev) {
      if (dockButtons.indexOf(ev.target) >= 0) {
        dockButtons.forEach(function (b) { b.tabIndex = b === ev.target ? 0 : -1; });
      }
    });
    toolbarEl.addEventListener('keydown', function (ev) {
      const cur = dockButtons.indexOf(document.activeElement);
      if (cur < 0) return;
      const rtl = getComputedStyle(toolbarEl).direction === 'rtl';
      let next = -1;
      if (ev.key === 'ArrowRight') next = (cur + (rtl ? -1 : 1) + dockButtons.length) % dockButtons.length;
      else if (ev.key === 'ArrowLeft') next = (cur + (rtl ? 1 : -1) + dockButtons.length) % dockButtons.length;
      else if (ev.key === 'Home') next = 0;
      else if (ev.key === 'End') next = dockButtons.length - 1;
      if (next >= 0) {
        ev.preventDefault();
        dockButtons.forEach(function (b, i) { b.tabIndex = i === next ? 0 : -1; });
        dockButtons[next].focus();
      }
    });
  }

  STAGE.addEventListener('keydown', function (ev) {
    if (!controller || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === 'ArrowLeft') { ev.preventDefault(); controller.post({ type: 'action', action: 'keyLeft' }); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); controller.post({ type: 'action', action: 'keyRight' }); }
    else if (ev.key === 'f' || ev.key === 'F' || ev.key === 'Enter') { ev.preventDefault(); controller.post({ type: 'action', action: 'flip' }); }
    else if (ev.key === 'r' || ev.key === 'R') { ev.preventDefault(); controller.post({ type: 'action', action: 'reset' }); }
    else if (ev.key === ' ') { ev.preventDefault(); }
  });
  STAGE.addEventListener('keyup', function (ev) {
    if (ev.key === ' ' && controller && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      controller.post({ type: 'action', action: 'nudge' });
    }
  });

  window.addEventListener('scroll', function () {
    cachedRect = null;
    if (lite && controller) controller.post({ type: 'visibility', scrolling: true });
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      cachedRect = STAGE.getBoundingClientRect();
      if (lite && controller) controller.post({ type: 'visibility', scrolling: false });
    }, 150);
  }, { passive: true });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      const vis = !!(entries[0] && entries[0].isIntersecting);
      if (controller) controller.post({ type: 'visibility', visible: vis });
    }, { threshold: 0.02 }).observe(STAGE);
  }

  document.addEventListener('visibilitychange', function () {
    if (controller) controller.post({ type: 'visibility', hidden: document.hidden });
  });

  function syncResizeIfChanged() {
    const prevW = lastSentW;
    const prevH = lastSentH;
    const prevDpr = lastSentDpr;
    measureRect();
    const curDpr = window.devicePixelRatio || 1;
    if (controller && (stageW !== prevW || stageH !== prevH || Math.abs(curDpr - prevDpr) > 0.01)) {
      lastSentW = stageW;
      lastSentH = stageH;
      lastSentDpr = curDpr;
      controller.post({ type: 'resize', width: stageW, height: stageH, dpr: curDpr });
    }
  }

  if ('ResizeObserver' in window) {
    new ResizeObserver(function () {
      clearTimeout(roTimer);
      roTimer = setTimeout(syncResizeIfChanged, 60);
    }).observe(STAGE);
  } else {
    window.addEventListener('resize', syncResizeIfChanged);
  }

  function teardownEngine() {
    destroyed = true;
    bootToken++;
    if (moveRaf) { cancelAnimationFrame(moveRaf); moveRaf = 0; }
    pendingMove = null;
    clearTimeout(scrollTimer);
    clearTimeout(roTimer);
    clearTimeout(announceTimer);
    clearTransientUi();
    ready = false;
    STAGE.classList.remove('is-ready');
    if (controller) {
      controller.destroy();
      controller = null;
    }
  }

  // 兼容 BFCache：离页销毁 WebGL / Worker，后退恢复时通过 pageshow 自动重启
  window.addEventListener('pagehide', teardownEngine);
  window.addEventListener('pageshow', function (ev) {
    if (ev.persisted && destroyed) {
      destroyed = false;
      fallbackAttempted = false;
      tBoot = performance.now();
      boot();
    }
  });

  function boot() {
    if (destroyed) return;
    const token = ++bootToken;
    measureRect();

    startWorker(token)
      .then(function (ok) {
        if (!ok && !destroyed && token === bootToken) {
          return startFallback((DATA.card && DATA.card.avatar) || '', token);
        }
        return ok;
      })
      .catch(function (err) {
        if (!destroyed && token === bootToken) {
          renderWebglFallback((err && err.message) ? err.message : 'webgl_init_failed');
        }
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { boot(); }, { once: true });
  } else {
    boot();
  }
}
