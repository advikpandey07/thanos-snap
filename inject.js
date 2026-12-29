// Runs inside the web page. It swaps the real camera for our "snappable" camera.
(() => {
  'use strict';
  const md = window.MediaDevices && MediaDevices.prototype;
  if (!md || !md.getUserMedia || !window.MediaStreamTrackProcessor || !window.MediaStreamTrackGenerator) return;

  const EFFECT = 2.4;          // seconds the dust animation takes
  const LIFE = 0.8;            // seconds one dust grain lives
  const realGUM = md.getUserMedia;

  let enabled = true;
  let fingerSnap = true;
  let ai = null;               // { hands, segmenter }
  let aiError = '';
  let loading = false;
  let active = null;           // the camera that is currently being processed
  let lastTs = 0;              // shared by all cameras: the AI needs time to only move forward
  const cameras = new Set();
  let room = null;             // real photo of your empty room
  let hiddenNow = false;       // true while you are invisible

  const post = (type, data) => window.postMessage({ snapFrom: 'page', type, ...data }, '*');

  // ---------- load the AI models ----------
  function loadAI() {
    if (ai || loading) return;
    loading = true;
    post('load');
  }

  async function startAI({ wasm, hand, seg }) {
    try {
      const { HandLandmarker, ImageSegmenter } = window.__SnapVision;
      const factory = window.ModuleFactory;
      // hand MediaPipe the .wasm bytes directly, so the website's security rules can't block a download
      const fileset = { wasmLoaderPath: '', wasmBinaryPath: 'vision_wasm.wasm' };
      const create = (Task, options) => {
        window.ModuleFactory = (mod) => factory({ ...mod, wasmBinary: wasm });
        return Task.createFromOptions(fileset, options);
      };
      const hands = await create(HandLandmarker, {
        baseOptions: { modelAssetBuffer: new Uint8Array(hand), delegate: 'CPU' },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4,
      });
      const segmenter = await create(ImageSegmenter, {
        baseOptions: { modelAssetBuffer: new Uint8Array(seg), delegate: 'CPU' },
        runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
      });
      ai = { hands, segmenter };
    } catch (err) {
      aiError = String(err && err.message || err);
      console.warn('[Thanos Snap] could not start:', err);
    }
  }

  // ---------- one processed camera ----------
  class SnapCamera {
    constructor(realTrack) {
      this.real = realTrack;
      this.state = hiddenNow ? 'gone' : 'here';  // here -> vanishing -> gone -> returning -> here
      this.since = 0;
      this.cooldownUntil = 0;
      this.frameNo = 0;
      this.mask = null;
      this.emptySince = 0;
      this.previous = null;    // tiny copy of the last look, to check nothing is moving
      this.saveAt = 0;
      this.canvas = new OffscreenCanvas(2, 2);
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
      this.small = document.createElement('canvas');
      this.sctx = this.small.getContext('2d', { willReadFrequently: true });
      this.track = new MediaStreamTrackGenerator({ kind: 'video' });
      this.disguise(this.track);
      this.run();
    }

    // make our track look like the real camera, so Meet/Zoom are happy
    disguise(track) {
      const real = this.real;
      for (const name of ['getSettings', 'getCapabilities', 'getConstraints', 'applyConstraints']) {
        if (real[name]) Object.defineProperty(track, name, { configurable: true, value: real[name].bind(real) });
      }
      Object.defineProperty(track, 'label', { configurable: true, get: () => real.label });
      const clone = track.clone.bind(track);
      Object.defineProperty(track, 'clone', {
        configurable: true, value: () => { const c = clone(); this.disguise(c); return c; },
      });
    }

    async run() {
      const reader = new MediaStreamTrackProcessor({ track: this.real }).readable.getReader();
      const writer = this.track.writable.getWriter();
      cameras.add(this);
      active = this;
      writer.closed.catch(() => {}).finally(() => { this.real.stop(); reader.cancel().catch(() => {}); });
      try {
        for (;;) {
          const { value: frame, done } = await reader.read();
          if (done) break;
          let out = frame;
          try {
            if (enabled && ai) out = this.process(frame) || frame;
          } catch (err) {
            console.warn('[Thanos Snap]', err);
            // never show you by accident while you are supposed to be invisible
            if (hiddenNow && room) out = this.showRoom(frame);
          }
          if (out !== frame) frame.close();
          await writer.write(out);
        }
      } catch (_) { /* camera was turned off */ }
      this.real.stop();
      writer.close().catch(() => {});
      cameras.delete(this);
      if (active === this) active = [...cameras].pop() || null;
    }

    // returns a new frame, or null to send the real camera picture unchanged
    process(frame) {
      const W = frame.displayWidth, H = frame.displayHeight;
      const now = performance.now() / 1000;
      this.frameNo++;
      if (this.canvas.width !== W || this.canvas.height !== H) {
        this.canvas.width = W; this.canvas.height = H;
        this.small.width = Math.min(W, 640);
        this.small.height = Math.round(H * this.small.width / W);
        this.mask = null;
      }
      this.sctx.drawImage(frame, 0, 0, this.small.width, this.small.height);
      const ts = lastTs = Math.max(lastTs + 1, Math.round(performance.now()));
      const moving = this.state === 'vanishing' || this.state === 'returning';

      if (!moving && this.detectSnap(ts, now)) this.snap();

      if (this.saveAt && now >= this.saveAt) this.saveRoom(frame); // Alt+Shift+B

      // invisible: send the saved photo of the room. Nothing of you can leak through.
      if (this.state === 'gone') return this.showRoom(frame);

      if (this.state === 'here') {
        if (this.frameNo % 6 === 0) this.watchForEmptyRoom(frame, ts, now);
        return null;
      }

      let t = now - this.since;
      if (t >= EFFECT) {
        this.state = this.state === 'vanishing' ? 'gone' : 'here';
        hiddenNow = this.state === 'gone';
        this.cooldownUntil = now + 1;
        this.report();
        return this.state === 'gone' ? this.showRoom(frame) : null;
      }
      if (this.state === 'returning') t = EFFECT - t; // same animation, played backwards
      this.segment(ts);
      this.ctx.drawImage(frame, 0, 0, W, H);
      const img = this.ctx.getImageData(0, 0, W, H);
      return this.emit(this.dust(img, this.roomImage(W, H), t), frame);
    }

    // the saved photo, stretched to the video size Meet is using right now (it changes sometimes)
    roomImage(W, H) {
      if (this.cacheOf !== room || this.cache.width !== W || this.cache.height !== H) {
        const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
        const scale = Math.max(W / room.width, H / room.height); // fill the picture without squashing
        x.drawImage(room, (W - room.width * scale) / 2, (H - room.height * scale) / 2, room.width * scale, room.height * scale);
        this.cache = x.getImageData(0, 0, W, H);
        this.cacheOf = room;
      }
      return this.cache;
    }

    showRoom(frame) {
      return this.emit(this.roomImage(this.canvas.width, this.canvas.height), frame);
    }

    saveRoom(frame) {
      const first = !room;
      const photo = new OffscreenCanvas(this.canvas.width, this.canvas.height);
      photo.getContext('2d').drawImage(frame, 0, 0, photo.width, photo.height);
      room = photo;
      if (first || this.saveAt) badge('✅ Room saved. Come back and snap!', 4);
      this.saveAt = 0;
      this.report();
    }

    // Saves the room by itself when: nobody is there, no hands, and nothing is moving.
    watchForEmptyRoom(frame, ts, now) {
      this.segment(ts);
      const tiny = this.tinyCtx || (this.tinyCtx = new OffscreenCanvas(32, 18).getContext('2d', { willReadFrequently: true }));
      tiny.drawImage(this.small, 0, 0, 32, 18);
      const look = tiny.getImageData(0, 0, 32, 18).data;
      let change = 0;
      if (this.previous) for (let i = 0; i < look.length; i += 4) change += Math.abs(look[i + 1] - this.previous[i + 1]);
      const still = this.previous && change / (look.length / 4) < 16;
      this.previous = look;
      if (this.mask.coverage > 0.01 || this.handPoints.length || !still) { this.emptySince = 0; return; }
      if (!this.emptySince) this.emptySince = now;
      if (now - this.emptySince >= 1.5) { this.saveRoom(frame); this.emptySince = now + 3; }
    }

    emit(img, frame) {
      this.ctx.putImageData(img, 0, 0);
      return new VideoFrame(this.canvas, { timestamp: frame.timestamp });
    }

    snap() {
      const now = performance.now() / 1000;
      if (!ai || now < this.cooldownUntil) return;
      if (this.state === 'here') {
        if (!room) {
          badge('First move fully OUT of the camera for 3 seconds, then come back and snap', 6);
          return;
        }
        this.state = 'vanishing';
      } else if (this.state === 'gone') { this.state = 'returning'; hiddenNow = false; }
      else return;
      this.since = now;
      this.report();
    }

    // A snap = the real snap shape (thumb on middle finger, ring and little finger folded),
    // held still for a moment, then the middle finger flicks down to the palm.
    // Fixing your hair or waving does not match all of this.
    detectSnap(ts, now) {
      const result = ai.hands.detectForVideo(this.small, ts);
      this.handPoints = result.landmarks || [];
      if (!fingerSnap || now < this.cooldownUntil) { this.pinches = []; return false; }
      const aspect = this.small.height / this.small.width;
      this.pinches = (this.pinches || []).filter((p) => now - p.last < 0.4);
      let posing = false;
      for (const hand of this.handPoints) {
        const d = (a, b) => Math.hypot(hand[a].x - hand[b].x, (hand[a].y - hand[b].y) * aspect);
        const palm = d(0, 9) || 1;
        const pinch = d(4, 12) / palm;   // thumb tip to middle tip
        const reach = d(0, 12) / palm;   // wrist to middle tip
        const folded = d(0, 16) / palm < 1.45 && d(0, 20) / palm < 1.4; // ring and little finger
        const { x, y } = hand[0];        // where this hand's wrist is
        let mine = this.pinches.find((p) => Math.hypot(p.x - x, p.y - y) < 0.2);
        if (pinch < 0.4 && reach > 0.9 && folded) {
          posing = true;
          // a moving hand starts counting again from zero
          if (mine && Math.hypot(mine.x - x, mine.y - y) > 0.05) Object.assign(mine, { seen: 0, start: now });
          if (!mine) this.pinches.push(mine = { seen: 0, start: now });
          Object.assign(mine, { seen: mine.seen + 1, last: now, reach, x, y });
          // only while invisible: holding the pose still for 1 second also brings you back
          if (this.state === 'gone' && !this.locked && mine.seen >= 5 && now - mine.start >= 1) {
            this.pinches = []; this.locked = true; return true;
          }
        } else if (mine) {
          const flicked = pinch > 0.6 && reach < mine.reach - 0.2;
          if (mine.seen >= 3 && flicked) { this.pinches = []; return true; }
        }
      }
      if (!posing) this.locked = false;
      return false;
    }

    // find which pixels are "you" (body from one AI model, hands from the other)
    segment(ts) {
      const res = ai.segmenter.segmentForVideo(this.small, ts);
      const m = res.confidenceMasks[res.confidenceMasks.length - 1];
      const conf = m.getAsFloat32Array();
      const w = m.width, h = m.height;
      const body = new Uint8Array(w * h);
      let count = 0;
      for (let i = 0; i < body.length; i++) {
        if (conf[i] >= 0.2) body[i] = 1;
        if (conf[i] >= 0.6) count++;
      }
      res.close();

      for (const hand of this.handPoints || []) {
        const palm = Math.hypot((hand[0].x - hand[9].x) * w, (hand[0].y - hand[9].y) * h);
        const r = Math.max(2, Math.round(palm * 0.35));
        for (const pt of hand) {
          const cx = Math.round(pt.x * w), cy = Math.round(pt.y * h);
          for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++)
            for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) body[y * w + x] = 1;
        }
      }

      const data = new Uint8Array(w * h), R = Math.max(1, Math.round(w / 100));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!body[y * w + x]) continue;
        for (let yy = Math.max(0, y - R); yy <= Math.min(h - 1, y + R); yy++)
          data.fill(255, yy * w + Math.max(0, x - R), yy * w + Math.min(w, x + R + 1));
      }
      this.mask = { data, w, h, coverage: count / (w * h) };
    }

    // draw the "turning to dust" picture at time t (0 = fully here, EFFECT = fully gone)
    dust(img, behind, t) {
      const W = img.width, H = img.height;
      const src = img.data, plate = behind.data;
      const out = new ImageData(new Uint8ClampedArray(src), W, H), o = out.data;
      const { data: mask, w, h } = this.mask;
      const noise = (x, y) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); };
      const cell = Math.max(8, W >> 6);
      // when each spot starts to crumble: left side first, with rough clumpy edges
      const delay = (x, y) => (x / W) * 0.9 + noise((x / cell) | 0, (y / cell) | 0) * 0.35 + noise(x >> 1, y >> 1) * 0.12;
      // anything the body cut-out missed (like a moving hand) fades away in the second half
      const end = Math.min(1, Math.max(0, (t - EFFECT * 0.5) / (EFFECT * 0.45)));

      for (let y = 0, p = 0; y < H; y++) {
        const row = ((y * h / H) | 0) * w;
        for (let x = 0; x < W; x++, p++) {
          let f = end;
          if (mask[row + ((x * w / W) | 0)] && t > delay(x, y)) f = 1;
          if (!f) continue;
          const i = p * 4;
          o[i] += (plate[i] - o[i]) * f;
          o[i + 1] += (plate[i + 1] - o[i + 1]) * f;
          o[i + 2] += (plate[i + 2] - o[i + 2]) * f;
        }
      }

      const step = Math.max(3, Math.round(W / 240));
      for (let y = 0; y < H; y += step) {
        for (let x = 0; x < W; x += step) {
          if (!mask[((y * h / H) | 0) * w + ((x * w / W) | 0)]) continue;
          const age = t - delay(x, y);
          if (age <= 0 || age >= LIFE) continue;
          const a = age / LIFE, n1 = noise(x, y), n2 = noise(y, x);
          const px = (x - W * (0.08 + 0.3 * n1) * a * a - step * 4 * a * n2) | 0;
          const py = (y - H * 0.14 * (n2 - 0.25) * a + Math.sin(a * 7 + n1 * 6) * step * a) | 0;
          const size = Math.max(1, Math.round(step * (1 - a * 0.7)));
          const s = (y * W + x) * 4, alpha = 1 - a;
          // tint the grains a little towards sandy brown
          const r = src[s] * 0.75 + 45, g = src[s + 1] * 0.7 + 30, b = src[s + 2] * 0.65 + 18;
          for (let dy = 0; dy < size; dy++) {
            for (let dx = 0; dx < size; dx++) {
              const qx = px + dx, qy = py + dy;
              if (qx < 0 || qy < 0 || qx >= W || qy >= H) continue;
              const i = (qy * W + qx) * 4;
              o[i] += (r - o[i]) * alpha;
              o[i + 1] += (g - o[i + 1]) * alpha;
              o[i + 2] += (b - o[i + 2]) * alpha;
            }
          }
        }
      }
      return out;
    }

    report() {
      post('status', { status: this.status() });
    }

    status() {
      return { state: this.state, ready: !!ai, error: aiError, room: !!room };
    }
  }

  // small message on the page. Only you see it (it is not part of your video).
  let box = null, boxTimer = 0;
  function badge(text, seconds) {
    if (!document.body) return;
    if (!box) {
      box = document.createElement('div');
      box.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483647;' +
        'background:#2b1650;color:#fff;font:600 15px system-ui,sans-serif;padding:10px 18px;border-radius:10px;pointer-events:none';
    }
    box.textContent = text;
    if (!box.isConnected) document.body.appendChild(box);
    clearTimeout(boxTimer);
    boxTimer = setTimeout(() => box.remove(), seconds * 1000);
  }

  // ---------- hook the camera ----------
  md.getUserMedia = async function (constraints) {
    const stream = await realGUM.call(this, constraints);
    const video = stream.getVideoTracks()[0];
    // leave microphones and screen sharing alone
    if (!constraints || !constraints.video || !video || video.getSettings().displaySurface) return stream;
    loadAI();
    const cam = new SnapCamera(video);
    setTimeout(() => cam.report(), 0);
    setTimeout(() => { if (!room) badge('Thanos Snap: move OUT of the camera for 3 seconds so it can save your room', 8); }, 2500);
    return new MediaStream([cam.track, ...stream.getAudioTracks()]);
  };

  window.addEventListener('message', async (e) => {
    const m = e.data;
    if (e.source !== window || !m || m.snapFrom !== 'ext') return;
    if (m.type === 'files') { await startAI(m); if (active) active.report(); }
    if (m.type === 'enabled') { enabled = m.enabled; fingerSnap = m.finger; }
    if (m.type === 'snap') cameras.forEach((c) => c.snap());
  });

  // keep the popup's numbers fresh
  setInterval(() => { if (active) active.report(); }, 1000);

  // keyboard shortcuts, in case the finger snap is not picked up
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && e.code === 'KeyS') cameras.forEach((c) => c.snap());
    // backup if the room is not saved by itself: save it 3 seconds after pressing
    if (e.altKey && e.shiftKey && e.code === 'KeyB' && active) {
      active.saveAt = performance.now() / 1000 + 3;
      badge('Move OUT of the camera now... saving in 3 seconds', 3);
    }
  }, true);
})();
