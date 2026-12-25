const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
let REMOTE_PIN = hashParams.get('pin') || '';
if (REMOTE_PIN) {
  window.history.replaceState(null, '', window.location.pathname);
}

const statusEl = document.getElementById('rStatus');

function setFeedback(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.style.color = isError ? '#fca5a5' : '#86efac';
}

async function remoteCall(endpoint, payload) {
  if (!REMOTE_PIN) {
    REMOTE_PIN = window.prompt('أدخل رمز PIN المكون من 6 أرقام المعروض على الحاسوب:') || '';
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Remote-Pin': REMOTE_PIN.trim(),
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 403) {
    REMOTE_PIN = '';
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function sendKey(key) {
  try {
    await remoteCall('/remote-api/key', { key });
    setFeedback(`تم إرسال: ${key}`);
  } catch (err) {
    setFeedback(err.message, true);
  }
}

for (const btn of document.querySelectorAll('[data-key]')) {
  btn.addEventListener('click', () => sendKey(btn.getAttribute('data-key')));
}

// Swipe gestures on Apple TV Touchpad
let startX = 0;
let startY = 0;
const pad = document.getElementById('touchpad');
pad.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1) return;
  startX = e.touches[0].clientX;
  startY = e.touches[0].clientY;
}, { passive: true });

pad.addEventListener('touchend', (e) => {
  if (e.changedTouches.length !== 1) return;
  const dx = e.changedTouches[0].clientX - startX;
  const dy = e.changedTouches[0].clientY - startY;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.max(absX, absY) < 42) return;
  if (absX > absY) {
    sendKey(dx > 0 ? 'RIGHT' : 'LEFT');
  } else {
    sendKey(dy > 0 ? 'DOWN' : 'UP');
  }
}, { passive: true });

document.getElementById('sendTextBtn').addEventListener('click', async () => {
  const input = document.getElementById('kbInput');
  const text = input.value.trim();
  if (!text) return;
  try {
    await remoteCall('/remote-api/text', { text });
    input.value = '';
    setFeedback('تم إرسال النص إلى التلفاز');
  } catch (err) {
    setFeedback(err.message, true);
  }
});

document.getElementById('castUrlBtn').addEventListener('click', async () => {
  const input = document.getElementById('urlInput');
  const url = input.value.trim();
  if (!url) return;
  try {
    await remoteCall('/remote-api/cast-url', { url });
    input.value = '';
    setFeedback('تم فتح الرابط على شاشة التلفاز');
  } catch (err) {
    setFeedback(err.message, true);
  }
});
