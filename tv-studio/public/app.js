// Read per-session token from URL fragment (#token=...) into memory and scrub the URL bar
const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
const SESSION_TOKEN = hashParams.get('token') || '';
if (SESSION_TOKEN) {
  window.history.replaceState(null, '', window.location.pathname);
}

let lang = 'ar';
let editionsList = [];
let catalogEntries = [];
let selectedEditionId = 'medium';
let recommendedEditionId = null;
let selectedLauncherOverride = null;
const selectedExtraAppIds = new Set();
const selectedModeratePkgs = new Set();
let lastProbe = null;
let lastLauncherPkg = null;
let logPollTimer = null;

const I18N = {
  ar: {
    subtitle: 'تحويل وتسريع تلفازات Android TV / Google TV بستايل Apple TV — 3 نسخ موحّدة + عرض كامل لشاشة iPhone و Android بضغطة زر',
    statusReady: 'جاهز للفحص',
    statusBusy: 'جارٍ التنفيذ...',
    statusOk: 'تم بنجاح',
    statusError: 'تنبيه / خطأ',
    localOnly: '127.0.0.1 فقط · جلسة محمية',
    settingsBtn: '⚙ الإعدادات والتحديثات',
    updModalTitle: 'إعدادات التحديثات (تلقائي ويدوي)',
    closeBtn: 'إغلاق',
    autoCheckTitle: 'فحص تلقائي للتحديثات عند فتح المنصة',
    autoCheckDesc: 'يتحقق بصمت من مستودع GitHub الرسمي ويعلمك فور توفر إصدار جديد.',
    autoApplyTitle: 'تحديث تلقائي آمن (Fast-Forward فقط)',
    autoApplyDesc: 'يجلب التحديثات الموقّعة من main تلقائياً فقط إذا كانت ملفاتك نظيفة بدون تعديلات محلية.',
    manualCheckBtn: 'فحص التحديثات يدوياً الآن',
    applyUpdateBtn: 'تحديث المنصة الآن',
    connectTitle: 'الاتصال وفحص التلفاز (قراءة فقط)',
    connectSub: 'يفحص الرام والنظام وجاهزية عكس الشاشة ويقترح لك النسخة الأنسب تلقائياً بدون أي تعديل.',
    scanBtn: 'بحث تلقائي على الشبكة',
    probeBtn: 'فحص التلفاز الآن',
    tvGuideSummary: 'كيف أفعّل تصحيح الشبكة / ADB على التلفاز؟ (3 خطوات سريعة)',
    guide1: 'على التلفاز افتح: الإعدادات ← النظام ← حول (About) ← اضغط OK سبع مرات على رقم الإصدار (Build) حتى يظهر "أصبحت الآن مطوّراً".',
    guide2: 'ارجع إلى الإعدادات ← خيارات المطور ← فعّل "تصحيح USB" و "تصحيح الشبكة / Wireless Debugging".',
    guide3: 'تأكد أن التلفاز والحاسوب على نفس شبكة Wi-Fi، ثم اضغط "بحث تلقائي" أو أدخل عنوان IP التلفاز واضغط "فحص التلفاز" ووافق على نافذة السماح.',
    pairSummary: 'إقران لاسلكي لأجهزة Android 11+ (Wireless Debugging Pairing)',
    pairBtn: 'إقران واتصال',
    editionsTitle: 'اختر نسختك (3 نسخ موحّدة فقط — مُعتنى بالتصميم والسرعة)',
    editionsSub: 'كل نسخة تدمج الواجهة والتنظيف وحجب الإعلانات ومستقبل عرض شاشة الهاتف (iPhone و Android) تلقائياً حسب معمارية تلفازك.',
    pinnedTag: 'كل المصادر مثبّتة بـ SHA-256 + شهادة التوقيع',
    advancedSummary: 'تخصيص متقدم (اختياري للمحترفين: SmartTube / لانشر بديل / DNS / حزم Moderate)',
    optAppsTitle: 'تطبيقات إضافية اختيارية (مثبّتة ببصمة SHA-256 — غير مؤشرة افتراضياً)',
    launcherOverrideTitle: 'استبدال اللانشر (افتراضياً لانشر Apple TV مفتوح المصدر)',
    dnsOverrideTitle: 'تخصيص DNS لحجب الإعلانات (اختياري — افتراضي حسب النسخة المختارة)',
    dnsAuto: 'تلقائي حسب النسخة',
    dnsAutoDesc: 'AdGuard DNS في القياسية والمتوسطة، وإبقاء الافتراضي في الأقل فئة.',
    dnsAdguard: 'AdGuard DNS',
    dnsAdguardDesc: 'حجب إعلانات شامل عبر dns.adguard-dns.com (مع تراجع تلقائي إن حُجب المنفذ 853).',
    dnsMullvad: 'Mullvad AdBlock DNS',
    dnsMullvadDesc: 'خادم خصوصية مفتوح عبر adblock.dns.mullvad.net (Android 9+).',
    dnsNone: 'بدون تعديل DNS',
    dnsNoneDesc: 'مناسب إذا كنت تستخدم VPN على التلفاز.',
    moderateSummary: 'حزم Moderate (لا تُعطَّل تلقائياً — تتطلب موافقة يدوية)',
    actionsTitle: 'التنصيب والتحويل بضغطة زر + الاسترجاع الآمن',
    actionsSub: 'يأخذ نسخة أصلية غير قابلة للكتابة قبل أي تعديل ويتحقق من زر Home تلقائياً مع تراجع فوري عند أي خطأ.',
    clearLogBtn: 'مسح السجل',
    transformBtn: 'تنصيب وتحويل التلفاز بضغطة زر',
    dryRunBtn: 'معاينة الأوامر (Dry-Run)',
    verifyRebootBtn: 'فحص بعد إعادة التشغيل',
    restoreBtn: 'استرجاع التلفاز للوضع الأصلي',
    mirrorHubTitle: 'عرض شاشة الهاتف بالكامل على التلفاز (iPhone و Android) + ريموت QR',
    mirrorHubSub: 'تغطية شاملة لكل الحالات: iPhone عبر AirPlay (بدون تطبيق على الهاتف) + Android عبر Google Cast / Miracast / DLNA + ريموت لمس فوري.',
    launchMirrorBtn: 'افتح مستقبل عكس الشاشة على التلفاز',
    fixCastBtn: 'تفعيل Google Cast للأندرويد',
    iosMirrorTitle: 'عكس الشاشة الكامل بالصوت (AirPlay)',
    iosStep1: 'يُثبّت تلقائياً مع النسخة: CastBay (لـ Android 6+) أو LiteCast (للأقل فئة / Android 5+) مع تفعيل البث التلقائي في الخلفية.',
    iosStep2: 'تأكد أن الآيفون والتلفاز على نفس شبكة Wi-Fi، ثم اسحب مركز التحكم (Control Center) في الآيفون.',
    iosStep3: 'اضغط انعكاس الشاشة (Screen Mirroring) واختر اسم تلفازك — ستظهر شاشة الآيفون كاملة مع الصوت فوراً بدون أي تطبيق إضافي.',
    andMirrorTitle: 'عكس الشاشة الكامل بالصوت (Cast / Miracast / DLNA)',
    andStep1: 'تلفازات Android TV / Google TV: نحمي ونفعّل Chromecast built-in تلقائياً — اسحب شريط الإشعارات في هاتفك واضغط بث الشاشة (Cast / Smart View / Google Home).',
    andStep2: 'تلفازات AOSP بـ Miracast: اضغط زر افتح مستقبل عكس الشاشة أو افتحه مباشرة من مركز التحكم داخل اللانشر.',
    andStep3: 'بث الفيديو والملفات على أي تلفاز: زر البث (DLNA) يعمل فوراً عبر CastBay/LiteCast، ومع النسخة القياسية يتوفر LocalSend لنقل أي ملف بضغطة زر.',
    phoneTitle: 'ريموت الهاتف باللمس والكيبورد وإرسال روابط YouTube (QR فوري)',
    phoneDesc: 'امسح رمز QR بكاميرا هاتفك للتحكم بستايل Apple TV Siri Remote — مع خيار Protocol v2 الذي يعمل حتى بعد إطفاء ADB للأبد.',
    startRemoteBtn: 'تشغيل ريموت QR (ADB)',
    startRemoteV2Btn: 'ريموت بدون ADB (Protocol v2)',
    stopRemoteBtn: 'إيقاف الريموت',
    v2PairSummary: 'إقران لمرة واحدة ببروتوكول Google TV v2 (يعمل بدون خيارات المطور للأبد)',
    v2PairStartBtn: 'إظهار كود الإقران على التلفاز',
    v2PairConfirmBtn: 'تأكيد الإقران',
    modalTitle: 'تم التحويل بنجاح — خطوة أمان مهمة',
    modalBody: 'بعد التأكد من عمل الواجهة الجديدة ومستقبل عكس الشاشة (وفحصهما بعد إعادة تشغيل التلفاز)، يرجى الدخول إلى إعدادات التلفاز ← خيارات المطور وإيقاف تصحيح الشبكة / USB Debugging لحماية التلفاز على شبكتك المنزلية.',
    modalOk: 'فهمت، إغلاق',
    toggleLabel: 'English',
  },
  en: {
    subtitle: 'Safe Apple TV-style optimizer for Android TV / Google TV — 3 Unified Editions + Full iPhone & Android Screen Mirroring in 1 Click',
    statusReady: 'Ready to Probe',
    statusBusy: 'Working...',
    statusOk: 'Completed',
    statusError: 'Attention / Error',
    localOnly: '127.0.0.1 only · Token Protected',
    settingsBtn: '⚙ Settings & Updates',
    updModalTitle: 'Update Settings (Auto & Manual)',
    closeBtn: 'Close',
    autoCheckTitle: 'Automatically check for updates on startup',
    autoCheckDesc: 'Silently checks the official GitHub repository and notifies you when a new version is available.',
    autoApplyTitle: 'Auto-apply safe fast-forward updates',
    autoApplyDesc: 'Applies verified main updates automatically only when your working directory is clean.',
    manualCheckBtn: 'Check for Updates Manually',
    applyUpdateBtn: 'Apply Update Now',
    connectTitle: 'Connect & Read-Only Probe',
    connectSub: 'Reads RAM, Android version, and mirroring readiness to auto-recommend the ideal edition without modifying anything.',
    scanBtn: 'Auto-Discover on LAN',
    probeBtn: 'Probe TV Now',
    tvGuideSummary: 'How to enable ADB / Wireless Debugging on your TV (3 quick steps)',
    guide1: 'On your TV open Settings -> System -> About -> press OK 7 times on Build until Developer Mode is enabled.',
    guide2: 'Go back to Settings -> Developer Options -> enable USB Debugging and/or Wireless Debugging.',
    guide3: 'Ensure TV and PC share the same Wi-Fi, click Auto-Discover or enter TV IP, press Probe TV, and accept the Allow prompt.',
    pairSummary: 'Android 11+ Wireless Debugging Pairing',
    pairBtn: 'Pair & Connect',
    editionsTitle: 'Choose Your Edition (3 Unified Tiers Only — Curated Design & Speed)',
    editionsSub: 'Each edition bundles the launcher profile, debloat, ad-blocking, and iPhone/Android mirroring receiver automatically for your TV.',
    pinnedTag: 'All sources pinned by SHA-256 + Cert Fingerprint',
    advancedSummary: 'Advanced Customization (Optional: SmartTube / Alternate Launcher / DNS / Moderate Packages)',
    optAppsTitle: 'Optional Extra Apps (SHA-256 Pinned — Unchecked by Default)',
    launcherOverrideTitle: 'Override Launcher (Defaults to Open-Source Apple TV Launcher)',
    dnsOverrideTitle: 'Custom Ad-Block Private DNS (Defaults to Edition Preset)',
    dnsAuto: 'Auto by Edition',
    dnsAutoDesc: 'AdGuard DNS on Standard & Medium, stock DNS on Lite.',
    dnsAdguard: 'AdGuard DNS',
    dnsAdguardDesc: 'System-wide ad-blocking via dns.adguard-dns.com (auto-reverts if port 853 is blocked).',
    dnsMullvad: 'Mullvad AdBlock DNS',
    dnsMullvadDesc: 'Open privacy DNS via adblock.dns.mullvad.net (Android 9+).',
    dnsNone: 'Keep TV Default DNS',
    dnsNoneDesc: 'Best if you use a VPN on your TV.',
    moderateSummary: 'Moderate Packages (Never Auto-Disabled — Explicit Opt-In)',
    actionsTitle: '1-Click Install, Transform & Safe Restore',
    actionsSub: 'Saves an immutable baseline before any change and verifies HOME automatically with instant rollback on error.',
    clearLogBtn: 'Clear Log',
    transformBtn: 'Install & Transform TV in 1 Click',
    dryRunBtn: 'Preview Commands (Dry-Run)',
    verifyRebootBtn: 'Verify After Reboot',
    restoreBtn: 'Restore Original TV Baseline',
    mirrorHubTitle: 'Full Phone Screen Mirroring (iPhone & Android) + QR Touch Remote',
    mirrorHubSub: 'Every case covered: iPhone AirPlay (zero phone app) + Android Google Cast / Miracast / DLNA + instant touchpad remote.',
    launchMirrorBtn: 'Open Mirroring Receiver on TV',
    fixCastBtn: 'Enable Android Google Cast',
    iosMirrorTitle: 'Full Screen + Audio Mirroring (AirPlay)',
    iosStep1: 'Installed automatically: CastBay (Android 6+) or LiteCast (Lite / Android 5+) with auto-popup overlay enabled.',
    iosStep2: 'Connect iPhone and TV to the same Wi-Fi, then swipe down Control Center on iPhone.',
    iosStep3: 'Tap Screen Mirroring and select your TV — full iPhone display and audio stream instantly with zero iPhone app.',
    andMirrorTitle: 'Full Screen + Audio Mirroring (Cast / Miracast / DLNA)',
    andStep1: 'Android TV / Google TV: Chromecast built-in is protected and auto-enabled — swipe Quick Settings and tap Cast / Smart View / Google Home.',
    andStep2: 'AOSP TVs with Miracast: click Open Mirroring Receiver or launch it directly from the Launcher Control Center.',
    andStep3: 'Video & File Casting on any TV: DLNA works out of the box via CastBay/LiteCast, and Standard edition includes LocalSend.',
    phoneTitle: 'Instant Touchpad Remote, Keyboard & YouTube Cast (QR)',
    phoneDesc: 'Scan the QR code for an Apple TV Siri Remote experience — with Zero-ADB Protocol v2 support.',
    startRemoteBtn: 'Start QR Remote (ADB)',
    startRemoteV2Btn: 'Zero-ADB Remote (Protocol v2)',
    stopRemoteBtn: 'Stop Remote',
    v2PairSummary: 'One-Time Google TV v2 Pairing (Works with ADB OFF)',
    v2PairStartBtn: 'Show Pairing Code on TV',
    v2PairConfirmBtn: 'Confirm Pairing',
    modalTitle: 'Transformation Complete — Security Reminder',
    modalBody: 'After verifying your new launcher and screen mirroring (including after a TV reboot), go to TV Settings -> Developer Options and turn OFF Network/USB Debugging.',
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
  for (const id of ['scanBtn', 'pairBtn', 'probeBtn', 'dryRunBtn', 'transformBtn', 'verifyRebootBtn', 'restoreBtn', 'launchMirrorBtn', 'fixCastBtn']) {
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
  renderEditions();
  renderAdvancedCatalog();
  if (lastProbe) renderProbe(lastProbe);
}

function renderEditions() {
  const grid = document.getElementById('editionsGrid');
  grid.replaceChildren();

  for (const ed of editionsList) {
    const card = document.createElement('label');
    card.className = `edition-card${selectedEditionId === ed.id ? ' selected' : ''}`;
    card.setAttribute('data-edition', ed.id);

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'edition';
    radio.value = ed.id;
    radio.checked = selectedEditionId === ed.id;
    radio.addEventListener('change', () => {
      if (radio.checked) {
        selectedEditionId = ed.id;
        renderEditions();
      }
    });

    const top = document.createElement('div');
    top.className = 'edition-top';
    const badge = document.createElement('span');
    badge.className = `edition-badge ${ed.id}`;
    badge.textContent = lang === 'ar' ? ed.badgeAr : ed.badgeEn;
    top.append(badge);

    if (recommendedEditionId === ed.id) {
      const rec = document.createElement('span');
      rec.className = 'auto-rec-badge';
      rec.textContent = lang === 'ar' ? '✓ الأنسب لتلفازك' : '✓ Best for your TV';
      top.append(rec);
    }

    const title = document.createElement('h3');
    title.className = 'edition-title';
    title.textContent = lang === 'ar' ? ed.titleAr : ed.titleEn;

    const ram = document.createElement('div');
    ram.className = 'edition-ram';
    ram.textContent = lang === 'ar' ? ed.ramTargetAr : ed.ramTargetEn;

    const sub = document.createElement('p');
    sub.className = 'edition-sub';
    sub.textContent = lang === 'ar' ? ed.subtitleAr : ed.subtitleEn;

    const list = document.createElement('ul');
    list.className = 'edition-list';
    const highlights = lang === 'ar' ? ed.highlightsAr : ed.highlightsEn;
    for (const h of highlights) {
      const li = document.createElement('li');
      const chk = document.createElement('span');
      chk.className = 'edition-check';
      chk.textContent = '✓';
      const txt = document.createElement('span');
      txt.textContent = h;
      li.append(chk, txt);
      list.append(li);
    }

    const footer = document.createElement('div');
    footer.className = 'edition-select-indicator';
    const leftTxt = document.createElement('span');
    leftTxt.textContent = selectedEditionId === ed.id
      ? (lang === 'ar' ? '● النسخة المحددة للتنصيب' : '● Selected for 1-Click Install')
      : (lang === 'ar' ? '○ اضغط لاختيار هذه النسخة' : '○ Click to select');
    const colTxt = document.createElement('span');
    colTxt.textContent = lang === 'ar' ? `شبكة ${ed.gridColumns} أعمدة` : `${ed.gridColumns}-Col Grid`;
    footer.append(leftTxt, colTxt);

    card.append(radio, top, title, ram, sub, list, footer);
    grid.append(card);
  }
}

function renderAdvancedCatalog() {
  const launchersEl = document.getElementById('launchersList');
  const appsEl = document.getElementById('extraAppsList');
  launchersEl.replaceChildren();
  appsEl.replaceChildren();

  for (const e of catalogEntries) {
    // Mirroring receivers (castbay/litecast) are automatically managed by the 3 editions
    if (e.id === 'castbay' || e.id === 'litecast') continue;

    const label = document.createElement('label');
    label.className = 'catalog-item';
    const input = document.createElement('input');
    input.type = e.kind === 'launcher' ? 'radio' : 'checkbox';
    input.name = e.kind === 'launcher' ? 'launcherOverride' : 'extraApp';
    input.value = e.id;

    if (e.kind === 'launcher') {
      input.checked = selectedLauncherOverride ? selectedLauncherOverride === e.id : Boolean(e.defaultSelected);
      if (input.checked && !selectedLauncherOverride) selectedLauncherOverride = e.id;
      input.addEventListener('change', () => {
        if (input.checked) selectedLauncherOverride = e.id;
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
    pin.textContent = 'SHA-256 + Cert';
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
    makeProbeKv(lang === 'ar' ? 'حزم Safe مطابقة' : 'Matched Safe Bloat', String(report.matchedSafePackages.length)),
  );

  // Mirroring Readiness Strip
  const strip = document.getElementById('mirrorStatusStrip');
  if (report.mirroring) {
    strip.classList.remove('hidden');
    const makePill = (text, ok) => {
      const p = document.createElement('span');
      p.className = `mirror-pill ${ok ? 'ok' : 'warn'}`;
      p.textContent = text;
      return p;
    };
    const iosReady = Boolean(report.mirroring.airPlayReceiverPackage);
    const castReady = report.mirroring.googleCastEnabled;
    const miraReady = Boolean(report.mirroring.miracastPackage);
    strip.replaceChildren(
      makePill(
        iosReady
          ? (lang === 'ar' ? `iPhone AirPlay: جاهز (${report.mirroring.airPlayReceiverPackage})` : `iPhone AirPlay: Ready (${report.mirroring.airPlayReceiverPackage})`)
          : (lang === 'ar' ? 'iPhone AirPlay: سيُثبّت تلقائياً عند التنصيب' : 'iPhone AirPlay: Will auto-install on 1-Click'),
        iosReady,
      ),
      makePill(
        castReady
          ? (lang === 'ar' ? 'Android Google Cast: مفعّل وجاهز' : 'Android Google Cast: Active')
          : report.mirroring.googleCastInstalled
            ? (lang === 'ar' ? 'Android Google Cast: معطّل (سيُفعّل تلقائياً)' : 'Android Google Cast: Disabled (will auto-enable)')
            : (lang === 'ar' ? 'Android Cast: تلفاز AOSP (يدعم DLNA/Miracast)' : 'Android Cast: AOSP TV (DLNA/Miracast ready)'),
        castReady,
      ),
      makePill(
        miraReady
          ? (lang === 'ar' ? `Miracast: متوفر (${report.mirroring.miracastPackage})` : `Miracast: Available (${report.mirroring.miracastPackage})`)
          : (lang === 'ar' ? 'Miracast: غير مدمج بالنظام' : 'Miracast: Not built-in'),
        miraReady,
      ),
    );

    recommendedEditionId = report.mirroring.recommendedEdition;
    selectedEditionId = recommendedEditionId;
    renderEditions();
  }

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
  const dnsChoice = document.querySelector('input[name="dnsOverride"]:checked')?.value || 'auto';
  return {
    target,
    edition: selectedEditionId,
    launcherId: selectedLauncherOverride || undefined,
    adblockDns: dnsChoice === 'auto' ? undefined : dnsChoice,
    includeMirroring: true,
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
    logLine(`Probe complete: ${res.report.manufacturer} ${res.report.model} -> recommended edition: ${res.report.mirroring?.recommendedEdition ?? 'medium'}`);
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
    logLine(`${dryRun ? '[DRY-RUN]' : '[1-CLICK INSTALL]'} Running edition=${vals.edition}...`);
    const res = await api('/api/transform', 'POST', { ...vals, dryRun });
    lastProbe = res.probe;
    renderProbe(res.probe);
    const chosen = catalogEntries.find((e) => e.id === (vals.launcherId || 'margantcovka-tv'));
    lastLauncherPkg = chosen?.packageName || null;
    logLine(JSON.stringify({
      edition: vals.edition,
      dryRun: res.dryRun,
      deviceId: res.deviceId,
      homeVerified: res.homeVerified,
      rolledBack: res.rolledBack,
      installedApps: res.installedApps,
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

document.getElementById('launchMirrorBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    const res = await api('/api/mirror/launch', 'POST', { target, kind: 'airplay' });
    logLine(`Mirroring receiver opened on TV: ${res.packageName}`);
    setStatus('ok');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setStatus('error');
  } finally {
    setBusy(false);
  }
});

document.getElementById('fixCastBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    const res = await api('/api/mirror/fix-google-cast', 'POST', { target });
    logLine(`Android Google Cast enabled: ${res.ok ? 'OK' : 'Check device'}`);
    setStatus(res.ok ? 'ok' : 'error');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setStatus('error');
  } finally {
    setBusy(false);
  }
});

document.getElementById('verifyRebootBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const { target, launcherId } = selectedValues();
    const chosen = catalogEntries.find((e) => e.id === (launcherId || 'margantcovka-tv'));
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
    logLine(`Zero-ADB Remote v2 paired with ${res.host}! You can now click "Zero-ADB Remote (Protocol v2)" anytime.`);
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

function renderUpdateStatusBox(info) {
  const box = document.getElementById('updateStatusBox');
  if (!box) return;
  box.replaceChildren(
    makeProbeKv(lang === 'ar' ? 'الإصدار الحالي' : 'Current Version', `v${info.currentVersion || '4.0.0'} (${info.localSha || 'local'})`, true),
    makeProbeKv(
      lang === 'ar' ? 'حالة التحديث' : 'Update Status',
      info.updateAvailable
        ? (lang === 'ar' ? `يتوفر تحديث جديد (${info.remoteSha})` : `Update available (${info.remoteSha})`)
        : (lang === 'ar' ? 'محدّث لآخر إصدار' : 'Up to date'),
    ),
    makeProbeKv(
      lang === 'ar' ? 'آخر فحص' : 'Last Checked',
      info.checkedAt || info.lastCheckedAt || (lang === 'ar' ? 'لم يُفحص بعد' : 'Not checked yet'),
      true,
    ),
  );
}

async function loadUpdateSettingsUi() {
  try {
    const data = await api('/api/updates/settings');
    const autoCheckEl = document.getElementById('autoCheckToggle');
    const autoApplyEl = document.getElementById('autoApplyToggle');
    if (autoCheckEl) autoCheckEl.checked = Boolean(data.settings.autoCheckOnStartup);
    if (autoApplyEl) autoApplyEl.checked = Boolean(data.settings.autoApplySafeUpdates);
    renderUpdateStatusBox({
      currentVersion: data.currentVersion,
      localSha: data.localSha,
      lastCheckedAt: data.settings.lastCheckedAt,
      updateAvailable: false,
    });
    if (data.settings.autoCheckOnStartup) {
      const check = await api('/api/updates/check', 'POST', {});
      renderUpdateStatusBox(check);
      if (check.updateAvailable) {
        logLine(`[AUTO-UPDATE] New version detected (${check.localSha} -> ${check.remoteSha}).`);
        if (data.settings.autoApplySafeUpdates) {
          const applied = await api('/api/updates/apply', 'POST', {});
          logLine(`[AUTO-UPDATE] ${applied.message}`);
        }
      }
    }
  } catch {
    // Non-fatal when offline
  }
}

document.getElementById('openSettingsBtn').addEventListener('click', () => {
  document.getElementById('settingsModal').classList.remove('hidden');
});

document.getElementById('closeSettingsBtn').addEventListener('click', () => {
  document.getElementById('settingsModal').classList.add('hidden');
});

async function persistUpdateToggles() {
  try {
    const autoCheckOnStartup = document.getElementById('autoCheckToggle').checked;
    const autoApplySafeUpdates = document.getElementById('autoApplyToggle').checked;
    await api('/api/updates/settings', 'POST', { autoCheckOnStartup, autoApplySafeUpdates });
    logLine(`Saved update settings (autoCheck=${autoCheckOnStartup}, autoApply=${autoApplySafeUpdates}).`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
}

document.getElementById('autoCheckToggle').addEventListener('change', persistUpdateToggles);
document.getElementById('autoApplyToggle').addEventListener('change', persistUpdateToggles);

document.getElementById('manualCheckBtn').addEventListener('click', async () => {
  try {
    logLine('Checking GitHub for updates manually...');
    const res = await api('/api/updates/check', 'POST', {});
    renderUpdateStatusBox(res);
    logLine(res.updateAvailable ? `Update available: ${res.remoteSha} (${res.remoteMessage})` : `Up to date (${res.localSha}).`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('applyUpdateBtn').addEventListener('click', async () => {
  try {
    logLine('Applying safe fast-forward update...');
    const res = await api('/api/updates/apply', 'POST', {});
    logLine(res.message);
    await loadUpdateSettingsUi();
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

(async () => {
  try {
    const [edData, catData] = await Promise.all([api('/api/editions'), api('/api/catalog')]);
    editionsList = edData.editions || [];
    catalogEntries = catData.entries || [];
    applyI18n();
    setStatus('ready');
    logLine(`Loaded ${editionsList.length} unified editions (Standard / Medium / Lite) and ${catalogEntries.length} SHA-256 pinned packages.`);
    loadUpdateSettingsUi();
  } catch (err) {
    setStatus('error');
    logLine(`[ERROR] ${err.message}`);
  }
})();
