/*!
 * Crystal · idcard/worker.js  (v9 · OffscreenCanvas WebGL Module Worker)
 * 将 Three.js 模块解析、WebGL 着色器编译、OffscreenCanvas 双贴图绘制与 480Hz 物理循环全部移出主线程。
 * 初始化异步窗口期内的 resize / visibility / action / destroy 消息通过队列缓冲，杜绝早期丢包。
 */
import { createCardEngine } from './engine.js';

let engine = null;
let initializing = false;
let destroyedBeforeInit = false;
const pendingQueue = [];

function dispatch(msg) {
  if (!engine || !msg) return;
  if (msg.type === 'resize') {
    engine.resize(msg.width, msg.height, msg.dpr);
  } else if (msg.type === 'pointerDown') {
    engine.pointerDown(msg);
  } else if (msg.type === 'pointerMove') {
    engine.pointerMove(msg);
  } else if (msg.type === 'pointerUp') {
    engine.pointerUp(msg);
  } else if (msg.type === 'pointerLeave') {
    engine.pointerLeave();
  } else if (msg.type === 'action') {
    engine.action(msg.action);
  } else if (msg.type === 'visibility') {
    engine.setVisibility(msg);
  } else if (msg.type === 'destroy') {
    engine.destroy();
    engine = null;
  }
}

function enqueuePending(msg) {
  if (msg.type === 'destroy') {
    destroyedBeforeInit = true;
    pendingQueue.length = 0;
    return;
  }
  if (msg.type === 'resize' || msg.type === 'pointerMove') {
    for (let i = pendingQueue.length - 1; i >= 0; i--) {
      if (pendingQueue[i].type === msg.type) pendingQueue.splice(i, 1);
    }
    pendingQueue.push(msg);
    return;
  }
  if (msg.type === 'visibility') {
    for (let i = pendingQueue.length - 1; i >= 0; i--) {
      if (pendingQueue[i].type === 'visibility') {
        Object.assign(pendingQueue[i], msg);
        return;
      }
    }
    pendingQueue.push(Object.assign({}, msg));
    return;
  }
  pendingQueue.push(msg);
}

self.onmessage = async function (ev) {
  const msg = ev.data || {};
  try {
    if (msg.type === 'init') {
      if (engine) {
        engine.destroy();
        engine = null;
      }
      initializing = true;
      destroyedBeforeInit = false;
      pendingQueue.length = 0;
      const created = await createCardEngine({
        canvas: msg.canvas,
        width: msg.width,
        height: msg.height,
        dpr: msg.dpr,
        card: msg.card,
        platforms: msg.platforms,
        brandText: msg.brandText,
        strapText: msg.strapText,
        avatarUrl: msg.avatarUrl || '',
        reduceMotion: msg.reduceMotion,
        lite: msg.lite,
        isTouch: msg.isTouch,
        hidden: msg.hidden,
        sliceUploads: false,
        isAborted: function () { return destroyedBeforeInit; },
        emit: function (out) {
          self.postMessage(out);
        }
      });
      initializing = false;
      if (destroyedBeforeInit) {
        if (created) created.destroy();
        engine = null;
        pendingQueue.length = 0;
        return;
      }
      engine = created;
      while (pendingQueue.length && engine) {
        dispatch(pendingQueue.shift());
      }
      pendingQueue.length = 0;
    } else if (initializing) {
      enqueuePending(msg);
    } else {
      dispatch(msg);
    }
  } catch (err) {
    initializing = false;
    pendingQueue.length = 0;
    self.postMessage({
      type: 'error',
      message: (err && err.message) ? err.message : String(err)
    });
  }
};
