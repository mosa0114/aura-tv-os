// Read per-session token from URL fragment (#token=...) into memory and scrub the URL bar
const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
const SESSION_TOKEN = hashParams.get('token') || '';
if (SESSION_TOKEN) {
  window.history.replaceState(null, '', window.location.pathname);
}

let lang = 'ar';
let catalogEntries = [];
let lastProbe = null;
let lastLauncherPkg = null;

const I18N = {
  ar: {
    subtitle: 'محوّل ومسرّع تلفازات Android TV / Google TV بستايل Apple TV — آمن وقابل للاسترجاع',
    localOnly: '127.0.0.1 فقط · جلسة محمية',
    connectTitle: '1. الاتصال والفحص (قراءة فقط)',
    scanBtn: 'بحث تلقائي على الشبكة',
    probeBtn: 'فحص التلفاز الآن',
    pairSummary: 'إقران لاسلكي لأجهزة Android 11+ (Wireless Debugging Pairing)',
    pairBtn: 'إقران واتصال',
    catalogTitle: '2. الواجهة والتطبيقات (مثبّتة بـ SHA-256 وبصمة الشهادة)',
    extraAppsTitle: 'تطبيقات مفتوحة اختيارية (غير مؤشرة افتراضياً)',
    tierTitle: '3. مستوى التنظيف والتسريع الآمن',
    tierLight: 'خفيف (Light)',
    tierLightDesc: 'بدون تعطيل اللانشر الأصلي، 0 حزم معطّلة، أنيميشن 0.5x + تنظيف الكاش 999G.',
    tierBalanced: 'متوازن — موصى به (Balanced)',
    tierBalancedDesc: 'تعطيل اللانشر الأصلي + setupwraith مع تحقق keyevent 3 + حزم safe فقط + AOT.',
    tierMax: 'أقصى سرعة (Max Speed)',
    tierMaxDesc: 'المتوازن + تعطيل التوصيات + نوافذ 0.0x مع إبقاء حركة التركيز 0.5x ناعمة.',
    moderateSummary: 'خيارات متقدمة: حزم Moderate (لا تُعطَّل تلقائياً — تتطلب موافقة يدوية)',
    actionsTitle: '4. التنفيذ والتحقق والاسترجاع',
    dryRunBtn: 'معاينة الأوامر (Dry-Run)',
    transformBtn: 'تحويل وتسريع التلفاز الآن',
    verifyRebootBtn: 'فحص بعد إعادة التشغيل',
    restoreBtn: 'استرجاع التلفاز للوضع الأصلي',
    modalTitle: 'تم التحويل بنجاح — خطوة أمان مهمة',
    modalBody: 'بعد التأكد من عمل الواجهة الجديدة (وفحصها بعد إعادة تشغيل التلفاز)، يرجى الدخول إلى إعدادات التلفاز ← خيارات المطور وإيقاف تصحيح الشبكة / USB Debugging لحماية التلفاز على شبكتك المنزلية.',
    modalOk: 'فهمت، إغلاق',
    toggleLabel: 'English',
  },
  en: {
    subtitle: 'Safe, reversible Apple TV-style optimizer & launcher studio for Android TV / Google TV',
    localOnly: '127.0.0.1 only · Token Protected',
    connectTitle: '1. Connect & Read-Only Probe',
    scanBtn: 'Auto-Discover on LAN',
    probeBtn: 'Probe TV (Read-Only)',
    pairSummary: 'Android 11+ Wireless Debugging Pairing',
    pairBtn: 'Pair & Connect',
    catalogTitle: '2. Pinned Launcher & Apps (SHA-256 + Cert Verified)',
    extraAppsTitle: 'Optional Open-Source Apps (Unchecked by Default)',
    tierTitle: '3. Safe Optimization Tier',
    tierLight: 'Light',
    tierLightDesc: 'Stock launcher untouched, 0 packages disabled, 0.5x scales + trim-caches 999G.',
    tierBalanced: 'Balanced (Recommended)',
    tierBalancedDesc: 'Safe brand debloat + stock launcher & setupwraith disable with keyevent 3 check + AOT.',
    tierMax: 'Max Speed',
    tierMaxDesc: 'Balanced + recommendations disabled + 0.0x window/transition while keeping 0.5x focus animations.',
    moderateSummary: 'Advanced: Moderate Packages (Never Auto-Disabled — Explicit Opt-In)',
    actionsTitle: '4. Execute, Verify Reboot & Restore',
    dryRunBtn: 'Preview Commands (Dry-Run)',
    transformBtn: 'Transform & Optimize TV Now',
    verifyRebootBtn: 'Verify After Reboot',
    restoreBtn: 'Restore Original TV Baseline',
    modalTitle: 'Transformation Complete — Security Reminder',
    modalBody: 'After verifying your new launcher (including after a TV reboot), go to TV Settings -> Developer Options and turn OFF Network/USB Debugging.',
    modalOk: 'Understood, Close',
    toggleLabel: 'العربية',
  },
};

const consoleEl = document.getElementById('outputConsole');
function logLine(msg) {
  consoleEl.textContent += `\n${msg}`;
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

async function api(path, method = 'GET', body) {
  if (!SESSION_TOKEN) {
    throw new Error('Missing session token. Open AuraTV Studio using the tokenized URL printed in the terminal.');
  }
  const res = await fetch(path, {
    method,
    headers: {
      'X-Aura-Token': SESSION_TOKEN,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function applyI18n() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const dict = I18N[lang];
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const k = el.getAttribute('data-i18n');
    if (dict[k]) el.textContent = dict[k];
  }
  document.getElementById('langToggle').textContent = dict.toggleLabel;
  renderCatalog();
  if (lastProbe) renderProbe(lastProbe);
}

function renderCatalog() {
  const launchersEl = document.getElementById('launchersList');
  const appsEl = document.getElementById('appsList');
  launchersEl.innerHTML = '';
  appsEl.innerHTML = '';

  for (const e of catalogEntries) {
    const label = document.createElement('label');
    label.className = 'catalog-item';
    const input = document.createElement('input');
    input.type = e.kind === 'launcher' ? 'radio' : 'checkbox';
    input.name = e.kind === 'launcher' ? 'launcher' : 'extraApp';
    input.value = e.id;
    input.checked = Boolean(e.defaultSelected);

    const top = document.createElement('div');
    top.className = 'catalog-top';
    top.append(input, document.createTextNode(`${e.name} (${e.version})`));

    const badges = document.createElement('div');
    badges.className = 'badges';
    const lic = document.createElement('span');
    lic.className = `badge ${e.openSource ? 'oss' : 'closed'}`;
    lic.textContent = e.openSource ? `Open Source · ${e.license}` : e.license;
    const pin = document.createElement('span');
    pin.className = 'badge verified';
    pin.textContent = `SHA-256 + Cert Pinned`;
    badges.append(lic, pin);

    const note = document.createElement('div');
    note.className = 'catalog-note';
    note.textContent = lang === 'ar' ? e.notesAr : e.notesEn;

    label.append(top, badges, note);
    (e.kind === 'launcher' ? launchersEl : appsEl).append(label);
  }
}

function makeProbeKv(labelText, valueText, ltr = false) {
  const box = document.createElement('div');
  box.className = 'probe-kv';
  const span = document.createElement('span');
  span.textContent = labelText;
  const strong = document.createElement('strong');
  if (ltr) strong.setAttribute('dir', 'ltr');
  strong.textContent = valueText;
  box.append(span, strong);
  return box;
}

function renderProbe(report) {
  const card = document.getElementById('probeCard');
  card.classList.remove('hidden');
  card.replaceChildren(
    makeProbeKv(lang === 'ar' ? 'الجهاز' : 'Device', `${report.manufacturer} ${report.model}`),
    makeProbeKv(`${lang === 'ar' ? 'المعرّف الثابت' : 'Stable ID'} (${report.serialSource})`, String(report.deviceId), true),
    makeProbeKv('Android / ABI', `Android ${report.androidRelease} (API ${report.apiLevel}) · ${report.abi}`),
    makeProbeKv('RAM', `${report.ramAvailableMb} MB / ${report.ramTotalMb} MB`),
    makeProbeKv(lang === 'ar' ? 'اللانشر الأصلي' : 'Stock Launcher', report.stockLauncher || 'None', true),
    makeProbeKv(
      'setupwraith',
      report.hasSetupWraith ? (report.setupWraithEnabled ? 'Detected (Enabled)' : 'Disabled') : 'Not Present',
    ),
    makeProbeKv(lang === 'ar' ? 'حزم Safe مطابقة' : 'Matched Safe Bloat', String(report.matchedSafePackages.length)),
  );

  const modList = document.getElementById('moderateList');
  modList.replaceChildren();
  if (report.matchedModeratePackages.length === 0) {
    modList.textContent = lang === 'ar' ? 'لا توجد حزم Moderate مطابقة على هذا الجهاز.' : 'No moderate packages matched on this device.';
  } else {
    for (const m of report.matchedModeratePackages) {
      const row = document.createElement('label');
      row.className = 'mod-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.name = 'moderatePkg';
      cb.value = m.packageName;

      const body = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = lang === 'ar' ? m.labelAr : m.labelEn;
      const code = document.createElement('code');
      code.setAttribute('dir', 'ltr');
      code.textContent = m.packageName;
      const note = document.createElement('div');
      note.className = 'catalog-note';
      note.textContent = lang === 'ar' ? (m.warningAr || '') : (m.warningEn || '');

      body.append(strong, document.createTextNode(' ('), code, document.createTextNode(')'), note);
      row.append(cb, body);
      modList.append(row);
    }
  }
}

function setBusy(busy) {
  for (const id of ['scanBtn', 'pairBtn', 'probeBtn', 'dryRunBtn', 'transformBtn', 'verifyRebootBtn', 'restoreBtn']) {
    const el = document.getElementById(id);
    if (el) el.disabled = busy;
  }
}

function selectedValues() {
  const target = document.getElementById('tvTarget').value.trim();
  const tier = document.querySelector('input[name="tier"]:checked')?.value || 'balanced';
  const launcherId = document.querySelector('input[name="launcher"]:checked')?.value;
  const extraAppIds = [...document.querySelectorAll('input[name="extraApp"]:checked')].map((i) => i.value);
  const moderateOptInPackages = [...document.querySelectorAll('input[name="moderatePkg"]:checked')].map((i) => i.value);
  return { target, tier, launcherId, extraAppIds, moderateOptInPackages };
}

document.getElementById('langToggle').addEventListener('click', () => {
  lang = lang === 'ar' ? 'en' : 'ar';
  applyI18n();
});

document.getElementById('scanBtn').addEventListener('click', async () => {
  try {
    logLine('Scanning LAN & mDNS services...');
    const res = await api('/api/discover', 'POST', {});
    const list = document.getElementById('discoveredList');
    list.innerHTML = '';
    const hits = [
      ...res.mdns.filter((m) => m.serviceType === '_adb-tls-connect._tcp').map((m) => `${m.host}:${m.port}`),
      ...res.port5555,
    ];
    if (hits.length === 0) {
      logLine('No ADB devices discovered automatically. Enter TV IP manually or pair below.');
      return;
    }
    for (const addr of [...new Set(hits)]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.textContent = addr;
      btn.onclick = () => { document.getElementById('tvTarget').value = addr; };
      list.append(btn);
    }
    logLine(`Discovered: ${hits.join(', ')}`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('pairBtn').addEventListener('click', async () => {
  try {
    const pairTarget = document.getElementById('pairTarget').value.trim();
    const pairCode = document.getElementById('pairCode').value.trim();
    logLine(`Pairing with ${pairTarget}...`);
    const res = await api('/api/pair', 'POST', { pairTarget, pairCode });
    document.getElementById('tvTarget').value = res.target;
    logLine(`Paired & connected to ${res.target}`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('probeBtn').addEventListener('click', async () => {
  try {
    const target = document.getElementById('tvTarget').value.trim();
    logLine(`Probing ${target} (read-only)...`);
    const res = await api('/api/probe', 'POST', { target });
    lastProbe = res.report;
    renderProbe(res.report);
    logLine(`Probe complete: ${res.report.manufacturer} ${res.report.model} (${res.report.deviceId})`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

async function runAction(dryRun) {
  setBusy(true);
  try {
    const vals = selectedValues();
    logLine(`${dryRun ? '[DRY-RUN]' : '[TRANSFORM]'} Running tier=${vals.tier} launcher=${vals.launcherId}...`);
    const res = await api('/api/transform', 'POST', { ...vals, dryRun });
    lastProbe = res.probe;
    renderProbe(res.probe);
    const chosen = catalogEntries.find((e) => e.id === vals.launcherId);
    lastLauncherPkg = chosen?.packageName || null;
    logLine(JSON.stringify({
      dryRun: res.dryRun,
      deviceId: res.deviceId,
      homeVerified: res.homeVerified,
      rolledBack: res.rolledBack,
      disabledCount: res.disabledPackages.length,
      plannedCommands: dryRun ? res.plannedCommands : undefined,
    }, null, 2));
    if (!dryRun && !res.rolledBack) {
      document.getElementById('securityModal').classList.remove('hidden');
    }
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  } finally {
    setBusy(false);
  }
}

document.getElementById('dryRunBtn').addEventListener('click', () => runAction(true));
document.getElementById('transformBtn').addEventListener('click', () => runAction(false));

document.getElementById('verifyRebootBtn').addEventListener('click', async () => {
  try {
    const { target, launcherId } = selectedValues();
    const chosen = catalogEntries.find((e) => e.id === launcherId);
    const pkg = lastLauncherPkg || chosen?.packageName;
    if (!lastProbe?.deviceId || !pkg) {
      throw new Error('Run Probe first so deviceId and launcher package are known.');
    }
    logLine(`Verifying post-reboot HOME persistence for ${pkg}...`);
    const res = await api('/api/verify-reboot', 'POST', {
      target,
      launcherPackageName: pkg,
      deviceId: lastProbe.deviceId,
    });
    logLine(JSON.stringify(res, null, 2));
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('restoreBtn').addEventListener('click', async () => {
  try {
    const target = document.getElementById('tvTarget').value.trim();
    if (!lastProbe?.deviceId) {
      throw new Error('Run Probe first to identify the device serial for baseline restore.');
    }
    logLine(`Restoring device ${lastProbe.deviceId} back to original baseline...`);
    const res = await api('/api/restore', 'POST', { target, deviceId: lastProbe.deviceId, dryRun: false });
    logLine(JSON.stringify(res, null, 2));
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('closeModalBtn').addEventListener('click', () => {
  document.getElementById('securityModal').classList.add('hidden');
});

(async () => {
  try {
    const data = await api('/api/catalog');
    catalogEntries = data.entries;
    applyI18n();
    logLine(`Loaded ${catalogEntries.length} pinned catalog entries.`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
})();
