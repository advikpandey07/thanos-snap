const $ = (id) => document.getElementById(id);
let tabId;

const send = (cmd) => chrome.tabs.sendMessage(tabId, { cmd }).catch(() => null);

async function refresh() {
  const s = await send('status');
  let text = 'No camera found on this tab. Open a call, or reload the tab if you just installed.';
  if (s) {
    if (s.error) text = 'Could not start: ' + s.error;
    else if (!s.ready) text = 'Loading, wait a few seconds...';
    else text = `Ready. You are ${s.state.toUpperCase()}.<br>Room photo: ${s.room ? 'saved ✅' : 'not yet. Move out of the camera for 3 seconds'}`;
  }
  $('status').innerHTML = text;
}

(async () => {
  [{ id: tabId }] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { enabled = true, finger = true } = await chrome.storage.local.get(['enabled', 'finger']);
  $('enabled').checked = enabled;
  $('finger').checked = finger;
  refresh();
  setInterval(refresh, 700);
})();

$('enabled').onchange = (e) => chrome.storage.local.set({ enabled: e.target.checked });
$('finger').onchange = (e) => chrome.storage.local.set({ finger: e.target.checked });
$('snap').onclick = () => send('snap');
