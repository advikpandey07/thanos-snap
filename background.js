// Puts the AI library into a page, only when that page actually opens the camera.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg !== 'snap-inject') return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, frameIds: [sender.frameId] },
    world: 'MAIN',
    files: ['vendor/vision_bundle.js', 'vendor/vision_wasm.js'],
  }).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e) }));
  return true;
});
