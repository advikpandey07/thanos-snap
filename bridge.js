// Messenger between the web page (inject.js) and the extension (popup, files).
(() => {
  let status = null;
  const toPage = (type, data, transfer) =>
    window.postMessage({ snapFrom: 'ext', type, ...data }, '*', transfer || []);
  const file = async (path) => {
    const res = await fetch(chrome.runtime.getURL(path));
    return res.arrayBuffer();
  };
  const sendEnabled = async () => {
    const { enabled = true, finger = true } = await chrome.storage.local.get(['enabled', 'finger']);
    toPage('enabled', { enabled, finger });
  };

  window.addEventListener('message', async (e) => {
    const m = e.data;
    if (e.source !== window || !m || m.snapFrom !== 'page') return;
    if (m.type === 'status') status = m.status;
    if (m.type === 'load') {
      try {
        const r = await chrome.runtime.sendMessage('snap-inject');
        if (!r.ok) throw new Error(r.error);
        const [wasm, hand, seg] = await Promise.all([
          file('vendor/vision_wasm.wasm'),
          file('models/hand_landmarker.task'),
          file('models/selfie_segmentation.tflite'),
        ]);
        sendEnabled();
        toPage('files', { wasm, hand, seg }, [wasm, hand, seg]);
      } catch (err) {
        status = { error: String(err) };
      }
    }
  });

  chrome.storage.onChanged.addListener(sendEnabled);

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (msg.cmd !== 'status') { toPage(msg.cmd); return; }
    if (status) reply(status); // only the frame that owns the camera answers
  });
})();
