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
let selectedLauncherId = null;
const selectedExtraAppIds = new Set();
const selectedModeratePkgs = new Set();
let logPollTimer = null;

const I18N = {
  ar: {
    subtitle: 'محوّل ومسرّع تلفازات Android TV / Google TV بستايل Apple TV — آمن وقابل للاسترجاع',
    statusReady: 'جاهز للفحص',
    statusBusy: 'جارٍ التنفيذ...',
    statusOk: 'تم بنجاح',
    statusError: 'تنبيه / خطأ',
    localOnly: '127.0.0.1 فقط · جلسة محمية',
    connectTitle: 'الاتصال والفحص (قراءة فقط)',
    scanBtn: 'بحث تلقائي على الشبكة',
    probeBtn: 'فحص التلفاز الآن',
    tvGuideSummary: 'كيف أفعّل تصحيح الشبكة / ADB على التلفاز؟ (خطوات سريعة)',
    guide1: 'على التلفاز افتح: الإعدادات ← النظام ← حول (About) ← اضغط OK سبع مرات على رقم الإصدار (Build) حتى يظهر "أصبحت الآن مطوّراً".',
    guide2: 'ارجع إلى الإعدادات ← خيارات المطور ← فعّل "تصحيح USB" و "تصحيح الشبكة / Wireless Debugging".',
    guide3: 'تأكد أن التلفاز والحاسوب على نفس شبكة Wi-Fi، ثم اضغط "بحث تلقائي" أو أدخل عنوان IP التلفاز واضغط "فحص التلفاز" ووافق على نافذة السماح على شاشة التلفاز.',
    pairSummary: 'إقران لاسلكي لأجهزة Android 11+ (Wireless Debugging Pairing)',
    pairBtn: 'إقران واتصال',
    catalogTitle: 'الواجهة والتطبيقات (مثبّتة بـ SHA-256 وبصمة الشهادة)',
    extraAppsTitle: 'تطبيقات مفتوحة اختيارية (غير مؤشرة افتراضياً)',
    tierTitle: 'مستوى التنظيف والتسريع الآمن',
    tierLight: 'خفيف (Light)',
    tierLightDesc: 'بدون تعطيل اللانشر الأصلي، 0 حزم معطّلة، أنيميشن 0.5x + تنظيف الكاش 999G.',
    tierBalanced: 'متوازن — موصى به (Balanced)',
    tierBalancedDesc: 'تعطيل اللانشر الأصلي + setupwraith مع تحقق keyevent 3 + حزم safe فقط + AOT.',
    tierMax: 'أقصى سرعة (Max Speed)',
    tierMaxDesc: 'المتوازن + تعطيل التوصيات + نوافذ 0.0x مع إبقاء حركة التركيز 0.5x ناعمة.',
    dnsTitle: 'حجب الإعلانات على مستوى النظام (Private DNS — بدون استهلاك رام وقابل للاسترجاع)',
    dnsNone: 'إبقاء DNS التلفاز الأصلي',
    dnsNoneDesc: 'بدون تعديل إعدادات DNS (مناسب إذا كنت تستخدم VPN).',
    dnsAdguard: 'AdGuard DNS (موصى به — حجب الإعلانات)',
    dnsAdguardDesc: 'يحجب الإعلانات والتتبع داخل التطبيقات والمتصفح عبر dns.adguard-dns.com (Android 9+).',
    dnsMullvad: 'Mullvad AdBlock DNS (خصوصية عالية)',
    dnsMullvadDesc: 'خادم DNS مفتوح ومضاد للإعلانات والتتبع عبر adblock.dns.mullvad.net (Android 9+).',
    phoneTitle: 'ربط الهاتف السريع بالتلفاز (QR فوري + Protocol v2 بدون ADB + ريموت باللمس)',
    phoneDesc: 'امسح رمز QR بكاميرا iPhone أو Android على نفس الواي فاي للتحكم باللمس والكتابة وإرسال روابط YouTube (مع خيار الإقران ببروتوكول Google TV v2 الذي يعمل حتى بعد إطفاء خيارات المطور).',
    startRemoteBtn: 'تفعيل ربط الهاتف (ADB)',
    startRemoteV2Btn: 'ربط بدون ADB (Protocol v2)',
    stopRemoteBtn: 'إيقاف الربط',
    v2PairSummary: 'إقران لمرة واحدة ببروتوكول Google TV v2 (يعمل بدون ADB للأبد)',
    v2PairStartBtn: 'إظهار كود الإقران على التلفاز',
    v2PairConfirmBtn: 'تأكيد الإقران',
    moderateSummary: 'خيارات متقدمة: حزم Moderate (لا تُعطَّل تلقائياً — تتطلب موافقة يدوية)',
    actionsTitle: 'التنفيذ والتحقق والاسترجاع',
    clearLogBtn: 'مسح السجل',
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
    statusReady: 'Ready to Probe',
    statusBusy: 'Working...',
    statusOk: 'Completed',
    statusError: 'Attention / Error',
    localOnly: '127.0.0.1 only · Token Protected',
    connectTitle: 'Connect & Read-Only Probe',
    scanBtn: 'Auto-Discover on LAN',
    probeBtn: 'Probe TV (Read-Only)',
    tvGuideSummary: 'How to enable ADB / Wireless Debugging on your TV (3 quick steps)',
    guide1: 'On your TV open Settings -> System -> About -> press OK 7 times on Build until Developer Mode is enabled.',
    guide2: 'Go back to Settings -> Developer Options -> enable USB Debugging and/or Wireless Debugging.',
    guide3: 'Ensure TV and PC share the same Wi-Fi, click Auto-Discover or enter TV IP, press Probe TV, and accept the Allow prompt on your TV.',
    pairSummary: 'Android 11+ Wireless Debugging Pairing',
    pairBtn: 'Pair & Connect',
    catalogTitle: 'Pinned Launcher & Apps (SHA-256 + Cert Verified)',
    extraAppsTitle: 'Optional Open-Source Apps (Unchecked by Default)',
    tierTitle: 'Safe Optimization Tier',
    tierLight: 'Light',
    tierLightDesc: 'Stock launcher untouched, 0 packages disabled, 0.5x scales + trim-caches 999G.',
    tierBalanced: 'Balanced (Recommended)',
    tierBalancedDesc: 'Safe brand debloat + stock launcher & setupwraith disable with keyevent 3 check + AOT.',
    tierMax: 'Max Speed',
    tierMaxDesc: 'Balanced + recommendations disabled + 0.0x window/transition while keeping 0.5x focus animations.',
    dnsTitle: 'System-Wide Ad-Blocking (Reversible Private DNS — Zero RAM)',
    dnsNone: 'Keep TV Default DNS',
    dnsNoneDesc: 'Leave DNS untouched (recommended if you run a VPN).',
    dnsAdguard: 'AdGuard DNS (Recommended Ad-Block)',
    dnsAdguardDesc: 'Blocks in-app ads and trackers via dns.adguard-dns.com (Android 9+).',
    dnsMullvad: 'Mullvad AdBlock DNS (Privacy-First)',
    dnsMullvadDesc: 'Open ad-blocking DNS-over-TLS via adblock.dns.mullvad.net (Android 9+).',
    phoneTitle: 'Instant Phone-to-TV Hub (QR + Zero-ADB Protocol v2 + Touchpad Remote)',
    phoneDesc: 'Scan the QR code with iPhone/Android on your Wi-Fi for instant touchpad remote & YouTube casting — with optional Google TV Protocol v2 that works even after ADB is disabled.',
    startRemoteBtn: 'Start Phone Remote (ADB)',
    startRemoteV2Btn: 'Start Zero-ADB (Protocol v2)',
    stopRemoteBtn: 'Stop Remote',
    v2PairSummary: 'One-Time Google TV Remote v2 Pairing (Works with ADB OFF)',
    v2PairStartBtn: 'Show Pairing Code on TV',
    v2PairConfirmBtn: 'Confirm Pairing',
    moderateSummary: 'Advanced: Moderate Packages (Never Auto-Disabled — Explicit Opt-In)',
    actionsTitle: 'Execute, Verify Reboot & Restore',
    clearLogBtn: 'Clear Log',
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
const statusBadgeEl = document.getElementById('statusBadge');

function setStatus(state) {
  const dict = I18N[lang];
  statusBadgeEl.className = `pill ${
    state === 'busy' ? 'busy-pill' : state === 'error' ? 'error-pill' : state === 'ok' ? 'secure-pill' : 'idle-pill'
  }`;
  statusBadgeEl.textContent =
    state === 'busy' ? dict.statusBusy : state === 'error' ? dict.statusError : state === 'ok' ? dict.statusOk : dict.statusReady;
}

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

function startLogPolling() {
  stopLogPolling();
  let seenCount = 0;
  logPollTimer = window.setInterval(async () => {
    try {
      const data = await api('/api/logs');
      const logs = Array.isArray(data.logs) ? data.logs : [];
      if (logs.length > seenCount) {
        for (const line of logs.slice(seenCount)) {
          logLine(line);
        }
        seenCount = logs.length;
      }
    } catch {
      // ignore transient poll errors
    }
  }, 900);
}

function stopLogPolling() {
  if (logPollTimer !== null) {
    window.clearInterval(logPollTimer);
    logPollTimer = null;
  }
}

function setBusy(busy) {
  for (const id of ['scanBtn', 'pairBtn', 'probeBtn', 'dryRunBtn', 'transformBtn', 'verifyRebootBtn', 'restoreBtn']) {
    const el = document.getElementById(id);
    if (el) el.disabled = busy;
  }
  if (busy) {
    setStatus('busy');
    startLogPolling();
  } else {
    stopLogPolling();
  }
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
  launchersEl.replaceChildren();
  appsEl.replaceChildren();

  for (const e of catalogEntries) {
    const label = document.createElement('label');
    label.className = 'catalog-item';
    const input = document.createElement('input');
    input.type = e.kind === 'launcher' ? 'radio' : 'checkbox';
    input.name = e.kind === 'launcher' ? 'launcher' : 'extraApp';
    input.value = e.id;

    if (e.kind === 'launcher') {
      input.checked = selectedLauncherId ? selectedLauncherId === e.id : Boolean(e.defaultSelected);
      if (input.checked) selectedLauncherId = e.id;
      input.addEventListener('change', () => {
        if (input.checked) selectedLauncherId = e.id;
      });
    } else {
      input.checked = selectedExtraAppIds.has(e.id);
      input.addEventListener('change', () => {
        if (input.checked) selectedExtraAppIds.add(e.id);
        else selectedExtraAppIds.delete(e.id);
      });
    }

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
    pin.textContent = 'SHA-256 + Cert Pinned';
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
      cb.checked = selectedModeratePkgs.has(m.packageName);
      cb.addEventListener('change', () => {
        if (cb.checked) selectedModeratePkgs.add(m.packageName);
        else selectedModeratePkgs.delete(m.packageName);
      });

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

function selectedValues() {
  const target = document.getElementById('tvTarget').value.trim();
  const tier = document.querySelector('input[name="tier"]:checked')?.value || 'balanced';
  const adblockDns = document.querySelector('input[name="adblockDns"]:checked')?.value || 'none';
  const launcherId = selectedLauncherId || document.querySelector('input[name="launcher"]:checked')?.value;
  return {
    target,
    tier,
    adblockDns,
    launcherId,
    extraAppIds: [...selectedExtraAppIds],
    moderateOptInPackages: [...selectedModeratePkgs],
  };
}

document.getElementById('langToggle').addEventListener('click', () => {
  lang = lang === 'ar' ? 'en' : 'ar';
  applyI18n();
});

document.getElementById('clearLogBtn').addEventListener('click', () => {
  consoleEl.textContent = 'Log cleared.';
});

document.getElementById('scanBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    logLine('Scanning LAN & mDNS services...');
    const res = await api('/api/discover', 'POST', {});
    const list = document.getElementById('discoveredList');
    list.replaceChildren();
    const hits = [
      ...res.mdns.filter((m) => m.serviceType === '_adb-tls-connect._tcp').map((m) => `${m.host}:${m.port}`),
      ...res.port5555,
    ];
    if (hits.length === 0) {
      logLine('No ADB devices discovered automatically. Enter TV IP manually or pair below.');
      setStatus('ready');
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
    setStatus('ok');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setStatus('error');
  } finally {
    setBusy(false);
  }
});

document.getElementById('pairBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const pairTarget = document.getElementById('pairTarget').value.trim();
    const pairCode = document.getElementById('pairCode').value.trim();
    logLine(`Pairing with ${pairTarget}...`);
    const res = await api('/api/pair', 'POST', { pairTarget, pairCode });
    document.getElementById('tvTarget').value = res.target;
    logLine(`Paired & connected to ${res.target}`);
    setStatus('ok');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setStatus('error');
  } finally {
    setBusy(false);
  }
});

function renderVitalsAndAccess(vitals, accessAudit) {
  const vitalsEl = document.getElementById('vitalsCard');
  if (vitals) {
    vitalsEl.classList.remove('hidden');
    const makeRing = (pctText, tone, title, sub) => {
      const card = document.createElement('div');
      card.className = 'vital-ring-card';
      const ring = document.createElement('span');
      ring.className = `ring-badge ${tone}`;
      ring.textContent = pctText;
      const meta = document.createElement('div');
      meta.className = 'probe-kv';
      const s = document.createElement('span');
      s.textContent = title;
      const b = document.createElement('strong');
      b.textContent = sub;
      meta.append(s, b);
      card.append(ring, meta);
      return card;
    };
    const ramTone = vitals.ramUsedPercent >= 85 ? 'danger' : vitals.ramUsedPercent >= 70 ? 'warn' : 'ok';
    const stTone = vitals.storageUsedPercent >= 85 ? 'danger' : vitals.storageUsedPercent >= 70 ? 'warn' : 'ok';
    vitalsEl.replaceChildren(
      makeRing(`${vitals.ramUsedPercent}%`, ramTone, lang === 'ar' ? 'الرام المستخدم' : 'RAM Used', `${vitals.ramUsedMb} / ${vitals.ramTotalMb} MB`),
      makeRing(`${vitals.storageUsedPercent}%`, stTone, lang === 'ar' ? 'التخزين المستخدم' : 'Storage Used', `${vitals.storageAvailableGb} GB ${lang === 'ar' ? 'متاح' : 'free'}`),
      makeRing(vitals.cpuTempC ? `${vitals.cpuTempC}°` : 'CPU', 'ok', lang === 'ar' ? 'حمل المعالج' : 'CPU Load', vitals.cpuLoad1m !== null ? `Load ${vitals.cpuLoad1m}` : 'N/A'),
    );
  }

  const accessEl = document.getElementById('accessCard');
  if (accessAudit) {
    accessEl.classList.remove('hidden');
    const hostsText = accessAudit.authorizedHosts.length > 0
      ? accessAudit.authorizedHosts.join(', ')
      : (lang === 'ar' ? 'غير متاح للقراءة بدون Root (طبيعي)' : 'Not readable without root (normal)');
    accessEl.textContent = lang === 'ar'
      ? `فحص الأمان (من يملك الوصول): تصحيح الشبكة ${accessAudit.networkExposed ? 'مفتوح حالياً — يُنصح بإطفائه بعد الانتهاء' : 'مغلق'} · الأجهزة المفوّضة: ${hostsText}`
      : `Access Audit (Who Has Access): Network ADB ${accessAudit.networkExposed ? 'EXPOSED — turn off after setup' : 'Closed'} · Authorized keys: ${hostsText}`;
  }
}

document.getElementById('probeBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    logLine(`Probing ${target} (read-only)...`);
    const res = await api('/api/probe', 'POST', { target });
    lastProbe = res.report;
    renderProbe(res.report);
    renderVitalsAndAccess(res.vitals, res.accessAudit);
    logLine(`Probe complete: ${res.report.manufacturer} ${res.report.model} (${res.report.deviceId})`);
    setStatus('ok');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setStatus('error');
  } finally {
    setBusy(false);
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
    setStatus(res.rolledBack ? 'error' : 'ok');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setStatus('error');
  } finally {
    setBusy(false);
  }
}

document.getElementById('dryRunBtn').addEventListener('click', () => runAction(true));
document.getElementById('transformBtn').addEventListener('click', () => runAction(false));

document.getElementById('verifyRebootBtn').addEventListener('click', async () => {
  setBusy(true);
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
    setStatus(res.ok ? 'ok' : 'error');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setStatus('error');
  } finally {
    setBusy(false);
  }
});

document.getElementById('restoreBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    if (!lastProbe?.deviceId) {
      throw new Error('Run Probe first to identify the device serial for baseline restore.');
    }
    logLine(`Restoring device ${lastProbe.deviceId} back to original baseline...`);
    const res = await api('/api/restore', 'POST', { target, deviceId: lastProbe.deviceId, dryRun: false });
    logLine(JSON.stringify(res, null, 2));
    setStatus(res.restored ? 'ok' : 'error');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setStatus('error');
  } finally {
    setBusy(false);
  }
});

async function startPhoneRemote(mode) {
  try {
    const target = document.getElementById('tvTarget').value.trim();
    const res = await api('/api/phone-remote/start', 'POST', { target, mode });
    const box = document.getElementById('phoneRemoteBox');
    box.classList.remove('hidden');
    const qrImg = document.createElement('img');
    qrImg.className = 'qr-img';
    qrImg.alt = 'Phone Remote QR Code';
    qrImg.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.qrSvg)}`;
    const info = document.createElement('div');
    info.style.display = 'grid';
    info.style.gap = '10px';
    info.append(
      makeProbeKv(lang === 'ar' ? 'رابط الهاتف (امسح QR أو افتحه مباشرة)' : 'Phone URL (Scan QR or open directly)', res.url, true),
      makeProbeKv(lang === 'ar' ? 'رمز الأمان (PIN)' : '6-Digit Security PIN', res.pin, true),
      makeProbeKv(lang === 'ar' ? 'التلفاز والوضع' : 'Linked TV & Mode', res.target, true),
    );
    box.replaceChildren(qrImg, info);
    document.getElementById('stopRemoteBtn').classList.remove('hidden');
    logLine(`Phone Remote (${res.mode}) active: ${res.url} (PIN ${res.pin})`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
}

document.getElementById('startRemoteBtn').addEventListener('click', () => startPhoneRemote('adb'));
document.getElementById('startRemoteV2Btn').addEventListener('click', () => startPhoneRemote('v2'));

document.getElementById('v2PairStartBtn').addEventListener('click', async () => {
  try {
    const host = document.getElementById('tvTarget').value.trim();
    const res = await api('/api/phone-remote/pair-v2-start', 'POST', { host });
    logLine(`Remote v2 pairing started for ${res.host} — enter the 6-character code shown on your TV.`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('v2PairConfirmBtn').addEventListener('click', async () => {
  try {
    const code = document.getElementById('v2PairCode').value.trim();
    const res = await api('/api/phone-remote/pair-v2-confirm', 'POST', { code });
    logLine(`Zero-ADB Remote v2 paired with ${res.host}! You can now click "Start Zero-ADB (Protocol v2)" anytime.`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('stopRemoteBtn').addEventListener('click', async () => {
  try {
    await api('/api/phone-remote/stop', 'POST', {});
    document.getElementById('phoneRemoteBox').classList.add('hidden');
    document.getElementById('stopRemoteBtn').classList.add('hidden');
    logLine('Phone Remote stopped.');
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
    setStatus('ready');
    logLine(`Loaded ${catalogEntries.length} pinned catalog entries.`);
  } catch (err) {
    setStatus('error');
    logLine(`[ERROR] ${err.message}`);
  }
})();
