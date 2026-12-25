const GITHUB_COMMITS_API = 'https://api.github.com/repos/mosa0114/aura-tv-os/commits/main';
const STORAGE_KEY = 'auratv_web_prefs_v4';
const STRICT_LOCAL_BRIDGE_RE = /^http:\/\/127\.0\.0\.1:\d{1,5}$/;

// Read optional paired local bridge & token from URL fragment (#bridge=...&token=...) and scrub URL immediately
const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
let bridgeBaseUrl = '';
let bridgeToken = '';
const rawBridge = (hashParams.get('bridge') || '').trim().replace(/\/$/, '');
const rawToken = (hashParams.get('token') || '').trim();
if (STRICT_LOCAL_BRIDGE_RE.test(rawBridge) && /^[a-f0-9]{64}$/i.test(rawToken)) {
  bridgeBaseUrl = rawBridge;
  bridgeToken = rawToken;
  window.history.replaceState(null, '', window.location.pathname);
}

const EDITIONS = [
  {
    id: 'standard',
    badgeAr: 'الفئة القياسية · Pro',
    badgeEn: 'Standard · Pro',
    titleAr: 'النسخة القياسية (Pro)',
    titleEn: 'AuraTV Standard (Pro)',
    ramTargetAr: 'تلفازات قوية · رام 2.2 GB فأعلى · 4K / OLED',
    ramTargetEn: 'Flagship TVs · 2.2 GB+ RAM · 4K / OLED',
    subtitleAr: 'تجربة Apple TV الكاملة بالتصميم الزجاجي المزدوج وعكس شاشة الهاتف الكامل ونقل الملفات السريع.',
    subtitleEn: 'Full Apple TV Liquid Glass experience, complete iPhone & Android mirroring, and LocalSend file sharing.',
    highlightsAr: [
      'واجهة Apple TV الكاملة (5 أعمدة + Liquid Glass Dock + المجلدات + PIN + ساعة OLED)',
      'عكس شاشة iPhone كاملة بالصوت (CastBay AirPlay) + تفعيل Google Cast للأندرويد',
      'LocalSend تلقائي (32/64-bit) لنقل الصور والفيديو من الهاتف للتلفاز',
      'حجب الإعلانات AdGuard DNS + تنظيف متوازن + أنيميشن ناعم 0.5x',
    ],
    highlightsEn: [
      'Full Apple TV UI (5-column Liquid Glass Dock, Smart Folders, PIN Lock, OLED Clock)',
      'Full iPhone AirPlay mirroring (CastBay) + native Android Google Cast & DLNA',
      'Auto-ABI LocalSend (32/64-bit) for instant phone-to-TV media sharing',
      'Reversible AdGuard DNS ad-block + safe debloat + smooth 0.5x animations',
    ],
  },
  {
    id: 'medium',
    badgeAr: 'الأكثر توازناً · موصى بها',
    badgeEn: 'Balanced · Recommended',
    titleAr: 'النسخة المتوسطة (Balanced)',
    titleEn: 'AuraTV Medium (Balanced)',
    ramTargetAr: 'أغلب التلفازات · رام 1.5 – 2.2 GB',
    ramTargetEn: 'Most Smart TVs · 1.5 – 2.2 GB RAM',
    subtitleAr: 'أفضل توازن بين سرعة الإقلاع وجمال Apple TV وحجب الإعلانات وعكس شاشة الآيفون والأندرويد.',
    subtitleEn: 'Best balance of speed, Apple TV polish, system ad-blocking, and full iPhone & Android mirroring.',
    highlightsAr: [
      'واجهة Apple TV نظيفة وخفيفة (5 أعمدة + Dock زجاجي + المجلدات الذكية)',
      'عكس شاشة iPhone كاملة (CastBay / LiteCast تلقائياً) + Android Cast',
      'تنظيف متوازن + تعطيل اللانشر الثقيل وsetupwraith + AdGuard DNS',
      'ريموت هاتف باللمس بـ QR (يعمل بـ ADB أو بدون ADB للأبد)',
    ],
    highlightsEn: [
      'Clean Apple TV UI (5-column Glass Dock + Smart Folders + HDMI Aliases)',
      'Full iPhone AirPlay (auto CastBay/LiteCast by Android version) + Android Cast',
      'Safe debloat + stock launcher & setupwraith disable + AdGuard DNS',
      'Instant QR touchpad remote (ADB or Zero-ADB Protocol v2)',
    ],
  },
  {
    id: 'lite',
    badgeAr: 'الأقل فئة · أقصى سرعة',
    badgeEn: 'Lite · Ultra-Fast',
    titleAr: 'نسخة الأقل فئة (Lite)',
    titleEn: 'AuraTV Lite (Ultra-Light)',
    ramTargetAr: 'تلفازات قديمة أو ثقيلة · رام 1 – 1.5 GB',
    ramTargetEn: 'Legacy / Heavy TVs · 1 – 1.5 GB RAM',
    subtitleAr: 'مصممة خصيصاً للتلفازات القديمة والثقيلة جداً (1GB RAM / Android 5+) لسرعة فورية بلا تقطيع.',
    subtitleEn: 'Engineered for legacy & low-end TVs (1GB RAM / Android 5+) for instant lag-free response.',
    highlightsAr: [
      'واجهة خفيفة جداً (4 أعمدة كبيرة بدون مؤثرات Blur ثقيلة لاستهلاك رام أدنى)',
      'مستقبل LiteCast فائق الخفة (Android 5.0+) لعكس شاشة iPhone وبث Android',
      'أقصى تسريع: تعطيل التوصيات + نوافذ 0.0x مع تركيز 0.5x + تنظيف كاش 999G',
      'آمن 100% وقابل للاسترجاع بضغطة زر في أي وقت',
    ],
    highlightsEn: [
      'Ultra-light UI (4 large columns, zero heavy blur for 1GB RAM TVs)',
      'LiteCast receiver (works down to Android 5.0+) for iPhone AirPlay & Android DLNA',
      'Max speed: disables recommendations + 0.0x windows / 0.5x focus + 999G cache trim',
      '100% rootless & 1-click reversible back to stock',
    ],
  },
];

const I18N = {
  ar: {
    subtitle: 'فحص وتنصيب مباشر من الويب — 3 نسخ موحّدة بستايل Apple TV + عرض كامل لشاشة iPhone و Android + تحديث تلقائي ويدوي',
    bridgeWaiting: 'محرك التلفاز: بانتظار الربط',
    bridgeConnected: '✓ محرك التلفاز متصل وموثّق',
    statusChecking: 'جارٍ فحص التحديثات...',
    settingsBtn: '⚙ الإعدادات والتحديثات',
    bridgeBannerTitle: 'لتفعيل الفحص والتنصيب المباشر على تلفازك عبر Wi-Fi من هذه الصفحة:',
    bridgeBannerDesc: 'شغّل Start-AuraTV-Studio.bat أو انسخ هذا الأمر في PowerShell مرة واحدة — سيفتح لك هذا الموقع متصلاً وموثّقاً تلقائياً بـ Token محمي.',
    copyBtn: 'نسخ أمر التشغيل السريع',
    downloadZipBtn: 'تحميل الحزمة (ZIP)',
    manualBridgeSummary: 'أو أدخل رمز الجلسة يدوياً إذا كان الجسر يعمل مسبقاً على حاسوبك',
    connectBridgeBtn: 'ربط المحرك الآن',
    connectTitle: 'الاتصال والفحص المباشر للتلفاز (قراءة فقط)',
    connectSub: 'يبحث عن تلفازك على الواي فاي ويفحص الرام والنظام وجاهزية عكس الشاشة ويقترح لك النسخة المثالية تلقائياً.',
    scanBtn: 'بحث تلقائي على الشبكة',
    probeBtn: 'فحص التلفاز الآن',
    tvGuideSummary: 'كيف أفعّل تصحيح الشبكة / ADB على التلفاز؟ (3 خطوات سريعة)',
    guide1: 'على التلفاز افتح: الإعدادات ← النظام ← حول (About) ← اضغط OK سبع مرات على رقم الإصدار (Build) حتى يظهر "أصبحت الآن مطوّراً".',
    guide2: 'ارجع إلى الإعدادات ← خيارات المطور ← فعّل "تصحيح USB" و "تصحيح الشبكة / Wireless Debugging".',
    guide3: 'تأكد أن التلفاز والحاسوب على نفس شبكة Wi-Fi، ثم اضغط "بحث تلقائي" أو أدخل IP التلفاز واضغط "فحص التلفاز" ووافق على نافذة السماح.',
    pairSummary: 'إقران لاسلكي لأجهزة Android 11+ (Wireless Debugging Pairing)',
    pairBtn: 'إقران واتصال',
    editionsTitle: 'اختر نسختك (3 نسخ موحّدة فقط — القياسية · المتوسطة · الأقل فئة)',
    editionsSub: 'كل نسخة تدمج الواجهة والتنظيف وحجب الإعلانات ومستقبل عرض شاشة iPhone و Android تلقائياً حسب معمارية تلفازك.',
    ramLabel: 'رام التلفاز:',
    apiLabel: 'أندرويد:',
    advancedSummary: 'تخصيص متقدم وروابط تحميل الحزم المباشرة (SHA-256 + شهادة التوقيع)',
    optAppsTitle: 'تطبيقات إضافية اختيارية (مثل SmartTube — غير مؤشرة افتراضياً)',
    dnsOverrideTitle: 'تخصيص DNS لحجب الإعلانات (افتراضياً حسب النسخة)',
    dnsAuto: 'تلقائي حسب النسخة',
    dnsAutoDesc: 'AdGuard في القياسية والمتوسطة، والافتراضي في الأقل فئة.',
    dnsAdguardDesc: 'dns.adguard-dns.com مع تراجع تلقائي إن حُجب المنفذ 853.',
    dnsMullvadDesc: 'adblock.dns.mullvad.net (Android 9+).',
    dnsNone: 'بدون تعديل DNS',
    dnsNoneDesc: 'مناسب مع VPN.',
    moderateSummary: 'حزم Moderate المكتشفة (لا تُعطَّل تلقائياً — موافقة يدوية)',
    directApksTitle: 'تحميل مباشر لكل APK موثّق (SHA-256 + شهادة التوقيع)',
    ciApkBtn: 'أحدث بناء AuraTV Launcher APK (CI)',
    actionsTitle: 'التنصيب والتحويل المباشر بضغطة زر + الاسترجاع الآمن',
    actionsSub: 'يأخذ نسخة أصلية غير قابلة للكتابة قبل أي تعديل ويتحقق من زر Home تلقائياً مع تراجع فوري عند أي خطأ.',
    clearLogBtn: 'مسح السجل',
    transformBtn: 'تنصيب وتحويل التلفاز بضغطة زر',
    dryRunBtn: 'معاينة الأوامر (Dry-Run)',
    verifyRebootBtn: 'فحص بعد إعادة التشغيل',
    restoreBtn: 'استرجاع التلفاز للوضع الأصلي',
    mirrorHubTitle: 'عرض شاشة الهاتف بالكامل على التلفاز (iPhone و Android) + ريموت QR',
    mirrorHubSub: 'iPhone عبر AirPlay (بدون تطبيق على الهاتف) + Android عبر Google Cast / Miracast / DLNA + ريموت لمس فوري.',
    launchMirrorBtn: 'افتح مستقبل عكس الشاشة على التلفاز',
    fixCastBtn: 'تفعيل Google Cast للأندرويد',
    iosMirrorTitle: 'عكس شاشة الآيفون كاملة بالصوت (AirPlay)',
    iosStep1: 'يُثبّت تلقائياً مع النسخة: CastBay v1.15.1 (Android 6+) أو LiteCast v0.3.7 (الأقل فئة / Android 5+) مع تفعيل الظهور التلقائي.',
    iosStep2: 'لا تحتاج أي تطبيق على الآيفون: اسحب مركز التحكم (Control Center) ← اضغط انعكاس الشاشة (Screen Mirroring).',
    iosStep3: 'اختر اسم تلفازك وستنعكس شاشة الآيفون بالكامل مع الصوت فوراً.',
    andMirrorTitle: 'عكس شاشة الأندرويد كاملة بالصوت (Cast / Miracast / DLNA)',
    andStep1: 'Android TV / Google TV: نحمي ونفعّل Chromecast built-in تلقائياً — اضغط بث الشاشة (Cast / Smart View / Google Home) من هاتفك.',
    andStep2: 'تلفازات AOSP بـ Miracast: اختصار عكس الشاشة مدمج في مركز التحكم داخل اللانشر وزر فتح مباشر أعلاه.',
    andStep3: 'أي تلفاز آخر + نقل الملفات: DLNA جاهز في CastBay/LiteCast ومع القياسية يتوفر LocalSend بضغطة زر.',
    phoneTitle: 'ريموت الهاتف باللمس والكيبورد وإرسال روابط YouTube (QR فوري)',
    phoneDesc: 'امسح رمز QR بكاميرا هاتفك — مع خيار Protocol v2 الذي يعمل حتى بعد إطفاء خيارات المطور للأبد.',
    startRemoteBtn: 'تشغيل ريموت QR (ADB)',
    startRemoteV2Btn: 'ريموت بدون ADB (Protocol v2)',
    stopRemoteBtn: 'إيقاف الريموت',
    v2PairSummary: 'إقران لمرة واحدة ببروتوكول Google TV v2 (يعمل بدون خيارات المطور للأبد)',
    v2PairStartBtn: 'إظهار كود الإقران على التلفاز',
    v2PairConfirmBtn: 'تأكيد الإقران',
    updModalTitle: 'إعدادات المنصة والتحديثات (تلقائي ويدوي)',
    closeBtn: 'إغلاق',
    autoCheckTitle: 'فحص التحديثات تلقائياً عند فتح المنصة',
    autoCheckDesc: 'يتحقق مباشرة من GitHub API ويعرض أحدث إصدار ورقم commit تلقائياً.',
    autoApplyTitle: 'تحديث تلقائي آمن للمحرك المحلي (Fast-Forward فقط)',
    autoApplyDesc: 'عند ربط المحرك، يحدّث النسخة المحلية تلقائياً فقط إذا كانت نظيفة.',
    manualCheckBtn: 'فحص التحديثات يدوياً الآن',
    applyUpdateBtn: 'تحديث المحرك الآن',
    changelogBtn: 'سجل GitHub',
    modalTitle: 'تم التحويل بنجاح — خطوة أمان مهمة',
    modalBody: 'بعد التأكد من عمل الواجهة الجديدة ومستقبل عكس الشاشة (وفحصهما بعد إعادة تشغيل التلفاز)، يرجى الدخول إلى إعدادات التلفاز ← خيارات المطور وإيقاف تصحيح الشبكة / USB Debugging لحماية التلفاز.',
    modalOk: 'فهمت، إغلاق',
    toggleLabel: 'English',
  },
  en: {
    subtitle: 'Direct Live Web Probe & 1-Click Install — 3 Unified Apple TV Editions + Full iPhone & Android Mirroring + Auto/Manual Updates',
    bridgeWaiting: 'TV Bridge: Not Connected',
    bridgeConnected: '✓ TV Bridge Connected & Verified',
    statusChecking: 'Checking updates...',
    settingsBtn: '⚙ Settings & Updates',
    bridgeBannerTitle: 'Enable Direct Wi-Fi TV Probe & 1-Click Install from this Web Page:',
    bridgeBannerDesc: 'Run Start-AuraTV-Studio.bat or paste this PowerShell command once — it opens this web platform pre-paired with a secure session token.',
    copyBtn: 'Copy 1-Click Command',
    downloadZipBtn: 'Download Suite (ZIP)',
    manualBridgeSummary: 'Or enter your local session token manually if the bridge is already running',
    connectBridgeBtn: 'Connect Bridge Now',
    connectTitle: 'Connect & Live TV Probe (Read-Only)',
    connectSub: 'Discovers your TV on Wi-Fi, inspects RAM, Android version, and mirroring readiness, and auto-recommends the best edition.',
    scanBtn: 'Auto-Discover on LAN',
    probeBtn: 'Probe TV Now',
    tvGuideSummary: 'How to enable ADB / Wireless Debugging on your TV (3 quick steps)',
    guide1: 'On TV open Settings -> System -> About -> press OK 7 times on Build.',
    guide2: 'Open Settings -> Developer Options -> enable USB Debugging and Wireless Debugging.',
    guide3: 'Keep TV and PC on the same Wi-Fi, click Auto-Discover or enter TV IP, click Probe TV, and accept Allow.',
    pairSummary: 'Android 11+ Wireless Debugging Pairing',
    pairBtn: 'Pair & Connect',
    editionsTitle: 'Choose Your Edition (3 Unified Tiers Only — Standard · Medium · Lite)',
    editionsSub: 'Each edition bundles the Apple TV UI profile, debloat, ad-blocking, and iPhone/Android mirroring automatically.',
    ramLabel: 'TV RAM:',
    apiLabel: 'Android:',
    advancedSummary: 'Advanced Options & Direct SHA-256 Verified APK Downloads',
    optAppsTitle: 'Optional Extra Apps (e.g. SmartTube — Unchecked by Default)',
    dnsOverrideTitle: 'Custom Ad-Block DNS (Defaults to Edition Preset)',
    dnsAuto: 'Auto by Edition',
    dnsAutoDesc: 'AdGuard on Standard/Medium, stock DNS on Lite.',
    dnsAdguardDesc: 'dns.adguard-dns.com with auto-revert if port 853 is blocked.',
    dnsMullvadDesc: 'adblock.dns.mullvad.net (Android 9+).',
    dnsNone: 'Keep TV Default DNS',
    dnsNoneDesc: 'Best with VPN.',
    moderateSummary: 'Detected Moderate Packages (Never Auto-Disabled — Explicit Opt-In)',
    directApksTitle: 'Direct Verified APK Downloads (SHA-256 + Cert Pinned)',
    ciApkBtn: 'Latest AuraTV Launcher APK (CI)',
    actionsTitle: 'Direct 1-Click Install, Transform & Safe Restore',
    actionsSub: 'Saves an immutable baseline before any change and verifies HOME automatically with instant rollback on failure.',
    clearLogBtn: 'Clear Log',
    transformBtn: 'Install & Transform TV in 1 Click',
    dryRunBtn: 'Preview Commands (Dry-Run)',
    verifyRebootBtn: 'Verify After Reboot',
    restoreBtn: 'Restore Original TV Baseline',
    mirrorHubTitle: 'Full Phone Screen Mirroring (iPhone & Android) + QR Touch Remote',
    mirrorHubSub: 'iPhone AirPlay (zero phone app) + Android Google Cast / Miracast / DLNA + instant touchpad remote.',
    launchMirrorBtn: 'Open Mirroring Receiver on TV',
    fixCastBtn: 'Enable Android Google Cast',
    iosMirrorTitle: 'Full iPhone / iPad Mirroring with Audio (AirPlay)',
    iosStep1: 'Auto-installed: CastBay v1.15.1 (Android 6+) or LiteCast v0.3.7 (Lite / Android 5+) with auto-popup overlay.',
    iosStep2: 'Zero iPhone app needed: swipe Control Center -> Screen Mirroring.',
    iosStep3: 'Select your TV for full-screen + audio mirroring instantly.',
    andMirrorTitle: 'Full Android Mirroring with Audio (Cast / Miracast / DLNA)',
    andStep1: 'Android TV / Google TV: Chromecast built-in is protected & auto-enabled — tap Cast / Smart View / Google Home.',
    andStep2: 'AOSP TVs with Miracast: built-in launcher Control Center shortcut + launch button above.',
    andStep3: 'Any TV + Files: DLNA via CastBay/LiteCast plus LocalSend in Standard edition.',
    phoneTitle: 'Instant Touchpad Remote, Keyboard & YouTube Cast (QR)',
    phoneDesc: 'Scan the QR code — with Zero-ADB Protocol v2 support.',
    startRemoteBtn: 'Start QR Remote (ADB)',
    startRemoteV2Btn: 'Zero-ADB Remote (Protocol v2)',
    stopRemoteBtn: 'Stop Remote',
    v2PairSummary: 'One-Time Google TV v2 Pairing (Works with ADB OFF)',
    v2PairStartBtn: 'Show Pairing Code on TV',
    v2PairConfirmBtn: 'Confirm Pairing',
    updModalTitle: 'Platform Settings & Updates (Auto & Manual)',
    closeBtn: 'Close',
    autoCheckTitle: 'Automatically check for updates on load',
    autoCheckDesc: 'Queries GitHub API directly and displays the latest commit.',
    autoApplyTitle: 'Auto-apply safe fast-forward updates on local bridge',
    autoApplyDesc: 'Updates local bridge cleanly when working directory has no local edits.',
    manualCheckBtn: 'Check for Updates Manually',
    applyUpdateBtn: 'Update Local Bridge Now',
    changelogBtn: 'GitHub Log',
    modalTitle: 'Transformation Complete — Security Reminder',
    modalBody: 'After verifying your launcher and mirroring (including after a TV reboot), go to TV Settings -> Developer Options and turn OFF Network/USB Debugging.',
    modalOk: 'Understood, Close',
    toggleLabel: 'العربية',
  },
};

function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { return {}; }
}
function savePrefs(patch) {
  const next = { ...loadPrefs(), ...patch };
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
  return next;
}

const savedPrefs = loadPrefs();
let lang = savedPrefs.lang === 'en' ? 'en' : 'ar';
let autoCheck = savedPrefs.autoCheck !== false;
let selectedEditionId = savedPrefs.selectedEdition || 'medium';
let recommendedEditionId = 'medium';
let catalogEntries = [];
let bridgeConnected = false;
let lastProbe = null;
let lastLauncherPkg = null;
let lastUpdateInfo = null;
let logPollTimer = null;
const selectedExtraAppIds = new Set();
const selectedModeratePkgs = new Set();

const consoleEl = document.getElementById('outputConsole');
const bridgeBadgeEl = document.getElementById('bridgeBadge');

function logLine(msg) {
  consoleEl.textContent += `\n${msg}`;
  consoleEl.scrollTop = consoleEl.scrollHeight;
}

function setBridgeState(connected, busy = false, err = false) {
  bridgeConnected = connected;
  const dict = I18N[lang];
  const banner = document.getElementById('bridgeBanner');
  if (connected) banner.classList.add('hidden');
  else banner.classList.remove('hidden');

  if (busy) {
    bridgeBadgeEl.className = 'pill busy-pill';
    bridgeBadgeEl.textContent = lang === 'ar' ? 'جارٍ التنفيذ على التلفاز...' : 'Working on TV...';
  } else if (err) {
    bridgeBadgeEl.className = 'pill error-pill';
    bridgeBadgeEl.textContent = lang === 'ar' ? 'تنبيه / خطأ' : 'Attention / Error';
  } else if (connected) {
    bridgeBadgeEl.className = 'pill secure-pill';
    bridgeBadgeEl.textContent = dict.bridgeConnected;
  } else {
    bridgeBadgeEl.className = 'pill idle-pill';
    bridgeBadgeEl.textContent = dict.bridgeWaiting;
  }
}

async function bridgeApi(apiPath, method = 'GET', body) {
  if (!bridgeBaseUrl || !bridgeToken) {
    throw new Error(
      lang === 'ar'
        ? 'يرجى تشغيل Start-AuraTV-Studio.bat (أو لصق رمز الجلسة في الشريط العلوي) لربط محرك التلفاز بالويب.'
        : 'Run Start-AuraTV-Studio.bat (or enter your session token above) to connect the local TV bridge.',
    );
  }
  const res = await fetch(`${bridgeBaseUrl}${apiPath}`, {
    method,
    headers: {
      'X-Aura-Token': bridgeToken,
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
  let seen = 0;
  logPollTimer = window.setInterval(async () => {
    if (!bridgeConnected) return;
    try {
      const data = await bridgeApi('/api/logs');
      const logs = Array.isArray(data.logs) ? data.logs : [];
      if (logs.length > seen) {
        for (const l of logs.slice(seen)) logLine(l);
        seen = logs.length;
      }
    } catch {}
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
  setBridgeState(bridgeConnected, busy, false);
  if (busy) startLogPolling();
  else stopLogPolling();
}

function makeKv(labelText, valueText, ltr = false) {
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

function recommendEdition(ramMb, apiLevel) {
  if (ramMb <= 1536 || apiLevel < 23) return 'lite';
  if (ramMb >= 2200 && apiLevel >= 28) return 'standard';
  return 'medium';
}

function renderEditions() {
  const grid = document.getElementById('editionsGrid');
  grid.replaceChildren();
  for (const ed of EDITIONS) {
    const card = document.createElement('div');
    card.className = `edition-card${selectedEditionId === ed.id ? ' selected' : ''}`;
    card.setAttribute('data-edition', ed.id);
    card.addEventListener('click', () => {
      selectedEditionId = ed.id;
      savePrefs({ selectedEdition: ed.id });
      renderEditions();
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
      rec.textContent = lang === 'ar' ? '✓ الأنسب لتلفازك' : '✓ Best for Your TV';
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
    for (const h of lang === 'ar' ? ed.highlightsAr : ed.highlightsEn) {
      const li = document.createElement('li');
      const chk = document.createElement('span');
      chk.className = 'edition-check';
      chk.textContent = '✓';
      const txt = document.createElement('span');
      txt.textContent = h;
      li.append(chk, txt);
      list.append(li);
    }

    card.append(top, title, ram, sub, list);
    grid.append(card);
  }
}

function renderCatalogAndExtras() {
  const extraEl = document.getElementById('extraAppsList');
  const grid = document.getElementById('catalogGrid');
  extraEl.replaceChildren();
  grid.replaceChildren();

  for (const e of catalogEntries) {
    // Extra opt-in checkbox list (excluding auto-managed mirroring receivers)
    if (e.kind === 'app' && e.id !== 'castbay' && e.id !== 'litecast') {
      const lbl = document.createElement('label');
      lbl.className = 'tier-option';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = e.id;
      cb.checked = selectedExtraAppIds.has(e.id);
      cb.addEventListener('change', () => {
        if (cb.checked) selectedExtraAppIds.add(e.id);
        else selectedExtraAppIds.delete(e.id);
      });
      const st = document.createElement('strong');
      st.textContent = `${e.name} (v${e.version})`;
      const nt = document.createElement('span');
      nt.textContent = lang === 'ar' ? e.notesAr : e.notesEn;
      lbl.append(cb, st, nt);
      extraEl.append(lbl);
    }

    // Direct verified APK download card
    const card = document.createElement('div');
    card.className = 'catalog-card';
    const name = document.createElement('div');
    name.className = 'catalog-name';
    name.textContent = `${e.name} (v${e.version})`;
    const badges = document.createElement('div');
    badges.className = 'badges';
    const lic = document.createElement('span');
    lic.className = `badge ${e.openSource ? 'oss' : 'closed'}`;
    lic.textContent = e.openSource ? `Open Source · ${e.license}` : e.license;
    const pin = document.createElement('span');
    pin.className = 'badge verified';
    pin.textContent = 'SHA-256 + Cert';
    badges.append(lic, pin);
    const sha = document.createElement('div');
    sha.className = 'hash-code';
    sha.setAttribute('dir', 'ltr');
    sha.textContent = `SHA-256: ${e.sha256.slice(0, 24)}...`;
    const link = document.createElement('a');
    link.className = 'btn secondary small';
    link.href = e.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = lang === 'ar' ? 'تحميل APK الموثّق' : 'Download Verified APK';
    card.append(name, badges, sha, link);
    grid.append(card);
  }
}

function renderProbe(report) {
  const card = document.getElementById('probeCard');
  card.classList.remove('hidden');
  card.replaceChildren(
    makeKv(lang === 'ar' ? 'الجهاز' : 'Device', `${report.manufacturer} ${report.model}`),
    makeKv(`${lang === 'ar' ? 'المعرّف الثابت' : 'Stable ID'} (${report.serialSource})`, String(report.deviceId), true),
    makeKv('Android / ABI', `Android ${report.androidRelease} (API ${report.apiLevel}) · ${report.abi}`),
    makeKv('RAM', `${report.ramAvailableMb} MB / ${report.ramTotalMb} MB`),
    makeKv(lang === 'ar' ? 'اللانشر الأصلي' : 'Stock Launcher', report.stockLauncher || 'None', true),
    makeKv(lang === 'ar' ? 'حزم Safe' : 'Safe Bloat', String(report.matchedSafePackages.length)),
  );

  if (report.mirroring) {
    const strip = document.getElementById('mirrorStatusStrip');
    strip.classList.remove('hidden');
    const mk = (text, ok) => {
      const p = document.createElement('span');
      p.className = `mirror-pill ${ok ? 'ok' : 'warn'}`;
      p.textContent = text;
      return p;
    };
    const iosOk = Boolean(report.mirroring.airPlayReceiverPackage);
    const castOk = report.mirroring.googleCastEnabled;
    const miraOk = Boolean(report.mirroring.miracastPackage);
    strip.replaceChildren(
      mk(iosOk ? `iPhone AirPlay: ${report.mirroring.airPlayReceiverPackage}` : (lang === 'ar' ? 'iPhone AirPlay: سيُثبّت تلقائياً' : 'iPhone AirPlay: Auto-install ready'), iosOk),
      mk(castOk ? 'Android Google Cast: Active' : (lang === 'ar' ? 'Android Cast: سيُفعّل/DLNA جاهز' : 'Android Cast: Auto-enable / DLNA'), castOk),
      mk(miraOk ? `Miracast: ${report.mirroring.miracastPackage}` : 'Miracast: System dependent', miraOk),
    );
    recommendedEditionId = report.mirroring.recommendedEdition;
    selectedEditionId = recommendedEditionId;
    renderEditions();
  }

  const modList = document.getElementById('moderateList');
  modList.replaceChildren();
  if (!report.matchedModeratePackages.length) {
    modList.textContent = lang === 'ar' ? 'لا توجد حزم Moderate مطابقة على هذا الجهاز.' : 'No moderate packages matched.';
  } else {
    for (const m of report.matchedModeratePackages) {
      const row = document.createElement('label');
      row.className = 'mod-item';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = m.packageName;
      cb.checked = selectedModeratePkgs.has(m.packageName);
      cb.addEventListener('change', () => {
        if (cb.checked) selectedModeratePkgs.add(m.packageName);
        else selectedModeratePkgs.delete(m.packageName);
      });
      const body = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = `${lang === 'ar' ? m.labelAr : m.labelEn} (${m.packageName})`;
      body.append(strong);
      row.append(cb, body);
      modList.append(row);
    }
  }
}

function renderVitalsAndAccess(vitals, accessAudit) {
  const vitalsEl = document.getElementById('vitalsCard');
  if (vitals) {
    vitalsEl.classList.remove('hidden');
    const makeRing = (pct, tone, title, sub) => {
      const c = document.createElement('div');
      c.className = 'vital-ring-card';
      const r = document.createElement('span');
      r.className = `ring-badge ${tone}`;
      r.textContent = pct;
      c.append(r, makeKv(title, sub));
      return c;
    };
    const ramTone = vitals.ramUsedPercent >= 85 ? 'danger' : vitals.ramUsedPercent >= 70 ? 'warn' : 'ok';
    const stTone = vitals.storageUsedPercent >= 85 ? 'danger' : vitals.storageUsedPercent >= 70 ? 'warn' : 'ok';
    vitalsEl.replaceChildren(
      makeRing(`${vitals.ramUsedPercent}%`, ramTone, lang === 'ar' ? 'الرام المستخدم' : 'RAM Used', `${vitals.ramUsedMb} / ${vitals.ramTotalMb} MB`),
      makeRing(`${vitals.storageUsedPercent}%`, stTone, lang === 'ar' ? 'التخزين المستخدم' : 'Storage Used', `${vitals.storageAvailableGb} GB free`),
      makeRing(vitals.cpuTempC ? `${vitals.cpuTempC}°` : 'CPU', 'ok', lang === 'ar' ? 'حمل المعالج' : 'CPU Load', vitals.cpuLoad1m !== null ? `Load ${vitals.cpuLoad1m}` : 'N/A'),
    );
  }
  const accessEl = document.getElementById('accessCard');
  if (accessAudit) {
    accessEl.classList.remove('hidden');
    accessEl.textContent = lang === 'ar'
      ? `فحص الأمان: تصحيح الشبكة ${accessAudit.networkExposed ? 'مفتوح حالياً — يُنصح بإطفائه بعد التنصيب' : 'مغلق'}`
      : `Access Audit: Network ADB ${accessAudit.networkExposed ? 'EXPOSED — turn off after install' : 'Closed'}`;
  }
}

function renderUpdateStatus() {
  const box = document.getElementById('updateStatusBox');
  const badge = document.getElementById('liveUpdateBadge');
  if (!lastUpdateInfo) {
    box.replaceChildren(makeKv(lang === 'ar' ? 'الحالة' : 'Status', lang === 'ar' ? 'جاهز للفحص' : 'Ready'));
    badge.textContent = 'v4.0';
    return;
  }
  if (lastUpdateInfo.error) {
    box.replaceChildren(makeKv(lang === 'ar' ? 'تنبيه' : 'Notice', lastUpdateInfo.error));
    badge.textContent = 'v4.0';
    return;
  }
  box.replaceChildren(
    makeKv(lang === 'ar' ? 'الإصدار النشط' : 'Live Version', `v4.0.0 (${lastUpdateInfo.sha})`, true),
    makeKv(lang === 'ar' ? 'آخر تحديث على GitHub' : 'Latest Commit', lastUpdateInfo.message),
    makeKv(lang === 'ar' ? 'تاريخ التحديث' : 'Updated At', lastUpdateInfo.date || '-', true),
  );
  badge.textContent = lang === 'ar' ? `محدّث · ${lastUpdateInfo.sha}` : `Up to date · ${lastUpdateInfo.sha}`;
}

async function checkUpdatesLive() {
  const badge = document.getElementById('liveUpdateBadge');
  badge.textContent = lang === 'ar' ? 'جارٍ فحص التحديثات...' : 'Checking updates...';
  try {
    const res = await fetch(GITHUB_COMMITS_API, { headers: { Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    lastUpdateInfo = {
      sha: String(data.sha || '').slice(0, 7),
      message: String(data.commit?.message || '').split('\n')[0],
      date: data.commit?.committer?.date || '',
    };
  } catch (err) {
    lastUpdateInfo = { error: err.message };
  }
  renderUpdateStatus();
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
  setBridgeState(bridgeConnected);
  renderEditions();
  renderCatalogAndExtras();
  renderUpdateStatus();
  if (lastProbe) renderProbe(lastProbe);
}

async function verifyBridgeConnection() {
  if (!bridgeBaseUrl || !bridgeToken) {
    setBridgeState(false);
    return false;
  }
  try {
    const ping = await bridgeApi('/api/ping');
    if (ping.ok) {
      setBridgeState(true);
      logLine(`Connected directly from Web Platform to local AuraTV Bridge (v${ping.bridgeVersion} on 127.0.0.1:${ping.port}).`);
      try {
        const upd = await bridgeApi('/api/updates/settings');
        document.getElementById('autoApplyToggle').checked = Boolean(upd.settings?.autoApplySafeUpdates);
      } catch {}
      return true;
    }
  } catch (err) {
    logLine(`[BRIDGE] Could not reach local bridge: ${err.message}`);
  }
  setBridgeState(false);
  return false;
}

document.getElementById('connectBridgeBtn').addEventListener('click', async () => {
  const url = document.getElementById('bridgeUrlInput').value.trim().replace(/\/$/, '');
  const tok = document.getElementById('bridgeTokenInput').value.trim();
  if (!STRICT_LOCAL_BRIDGE_RE.test(url)) {
    logLine('[ERROR] Bridge URL must strictly be http://127.0.0.1:<port>');
    return;
  }
  bridgeBaseUrl = url;
  bridgeToken = tok;
  await verifyBridgeConnection();
});

document.getElementById('scanBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    logLine('Scanning LAN & mDNS for Android TVs...');
    const res = await bridgeApi('/api/discover', 'POST', {});
    const list = document.getElementById('discoveredList');
    list.replaceChildren();
    const hits = [
      ...res.mdns.filter((m) => m.serviceType === '_adb-tls-connect._tcp').map((m) => `${m.host}:${m.port}`),
      ...res.port5555,
    ];
    if (!hits.length) {
      logLine('No ADB TVs discovered automatically. Enter TV IP manually or use Wireless Pairing below.');
    } else {
      for (const addr of [...new Set(hits)]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip';
        btn.textContent = addr;
        btn.onclick = () => { document.getElementById('tvTarget').value = addr; };
        list.append(btn);
      }
      logLine(`Discovered TVs: ${hits.join(', ')}`);
    }
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
    setBridgeState(bridgeConnected, false, true);
  } finally {
    setBusy(false);
  }
});

document.getElementById('pairBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const pairTarget = document.getElementById('pairTarget').value.trim();
    const pairCode = document.getElementById('pairCode').value.trim();
    const res = await bridgeApi('/api/pair', 'POST', { pairTarget, pairCode });
    document.getElementById('tvTarget').value = res.target;
    logLine(`Paired & connected to ${res.target}`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  } finally {
    setBusy(false);
  }
});

document.getElementById('probeBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    logLine(`Probing ${target} directly from Web Platform (read-only)...`);
    const res = await bridgeApi('/api/probe', 'POST', { target });
    lastProbe = res.report;
    renderProbe(res.report);
    renderVitalsAndAccess(res.vitals, res.accessAudit);
    logLine(`Probe complete: ${res.report.manufacturer} ${res.report.model} -> recommended edition: ${res.report.mirroring?.recommendedEdition}`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  } finally {
    setBusy(false);
  }
});

async function runTransformAction(dryRun) {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    const dnsChoice = document.querySelector('input[name="dnsOverride"]:checked')?.value || 'auto';
    logLine(`${dryRun ? '[DRY-RUN]' : '[1-CLICK WEB INSTALL]'} Running edition=${selectedEditionId}...`);
    const res = await bridgeApi('/api/transform', 'POST', {
      target,
      edition: selectedEditionId,
      adblockDns: dnsChoice === 'auto' ? undefined : dnsChoice,
      includeMirroring: true,
      extraAppIds: [...selectedExtraAppIds],
      moderateOptInPackages: [...selectedModeratePkgs],
      dryRun,
    });
    lastProbe = res.probe;
    renderProbe(res.probe);
    lastLauncherPkg = 'io.github.margantcovka.tvlauncher';
    logLine(JSON.stringify({
      edition: selectedEditionId,
      dryRun: res.dryRun,
      deviceId: res.deviceId,
      homeVerified: res.homeVerified,
      rolledBack: res.rolledBack,
      installedApps: res.installedApps,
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

document.getElementById('dryRunBtn').addEventListener('click', () => runTransformAction(true));
document.getElementById('transformBtn').addEventListener('click', () => runTransformAction(false));

document.getElementById('verifyRebootBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    if (!lastProbe?.deviceId) throw new Error('Run Probe first.');
    const res = await bridgeApi('/api/verify-reboot', 'POST', {
      target,
      launcherPackageName: lastLauncherPkg || 'io.github.margantcovka.tvlauncher',
      deviceId: lastProbe.deviceId,
    });
    logLine(JSON.stringify(res, null, 2));
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  } finally {
    setBusy(false);
  }
});

document.getElementById('restoreBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    if (!lastProbe?.deviceId) throw new Error('Run Probe first.');
    const res = await bridgeApi('/api/restore', 'POST', { target, deviceId: lastProbe.deviceId, dryRun: false });
    logLine(JSON.stringify(res, null, 2));
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  } finally {
    setBusy(false);
  }
});

document.getElementById('launchMirrorBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    const res = await bridgeApi('/api/mirror/launch', 'POST', { target, kind: 'airplay' });
    logLine(`Mirroring receiver opened on TV: ${res.packageName}`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  } finally {
    setBusy(false);
  }
});

document.getElementById('fixCastBtn').addEventListener('click', async () => {
  setBusy(true);
  try {
    const target = document.getElementById('tvTarget').value.trim();
    const res = await bridgeApi('/api/mirror/fix-google-cast', 'POST', { target });
    logLine(`Android Google Cast enabled: ${res.ok ? 'OK' : 'Check TV'}`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  } finally {
    setBusy(false);
  }
});

async function startPhoneRemote(mode) {
  try {
    const target = document.getElementById('tvTarget').value.trim();
    const res = await bridgeApi('/api/phone-remote/start', 'POST', { target, mode });
    const box = document.getElementById('phoneRemoteBox');
    box.classList.remove('hidden');
    const qrImg = document.createElement('img');
    qrImg.className = 'qr-img';
    qrImg.alt = 'Phone Remote QR';
    qrImg.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.qrSvg)}`;
    const info = document.createElement('div');
    info.style.display = 'grid';
    info.style.gap = '10px';
    info.append(
      makeKv(lang === 'ar' ? 'رابط الهاتف (امسح QR)' : 'Phone URL', res.url, true),
      makeKv(lang === 'ar' ? 'رمز الأمان (PIN)' : '6-Digit PIN', res.pin, true),
      makeKv(lang === 'ar' ? 'التلفاز والوضع' : 'TV & Mode', res.target, true),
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
document.getElementById('stopRemoteBtn').addEventListener('click', async () => {
  try {
    await bridgeApi('/api/phone-remote/stop', 'POST', {});
    document.getElementById('phoneRemoteBox').classList.add('hidden');
    document.getElementById('stopRemoteBtn').classList.add('hidden');
    logLine('Phone Remote stopped.');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('v2PairStartBtn').addEventListener('click', async () => {
  try {
    const host = document.getElementById('tvTarget').value.trim();
    const res = await bridgeApi('/api/phone-remote/pair-v2-start', 'POST', { host });
    logLine(`Zero-ADB Remote v2 pairing started for ${res.host} — enter the 6-char code shown on TV.`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('v2PairConfirmBtn').addEventListener('click', async () => {
  try {
    const code = document.getElementById('v2PairCode').value.trim();
    const res = await bridgeApi('/api/phone-remote/pair-v2-confirm', 'POST', { code });
    logLine(`Zero-ADB Remote v2 paired with ${res.host}!`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('ramSelect').addEventListener('change', () => {
  recommendedEditionId = recommendEdition(Number(document.getElementById('ramSelect').value), Number(document.getElementById('apiSelect').value));
  selectedEditionId = recommendedEditionId;
  renderEditions();
});
document.getElementById('apiSelect').addEventListener('change', () => {
  recommendedEditionId = recommendEdition(Number(document.getElementById('ramSelect').value), Number(document.getElementById('apiSelect').value));
  selectedEditionId = recommendedEditionId;
  renderEditions();
});

document.getElementById('langToggle').addEventListener('click', () => {
  lang = lang === 'ar' ? 'en' : 'ar';
  savePrefs({ lang });
  applyI18n();
});
document.getElementById('clearLogBtn').addEventListener('click', () => { consoleEl.textContent = 'Log cleared.'; });
document.getElementById('openSettingsBtn').addEventListener('click', () => { document.getElementById('settingsModal').classList.remove('hidden'); });
document.getElementById('closeSettingsBtn').addEventListener('click', () => { document.getElementById('settingsModal').classList.add('hidden'); });
document.getElementById('closeModalBtn').addEventListener('click', () => { document.getElementById('securityModal').classList.add('hidden'); });

const autoToggle = document.getElementById('autoCheckToggle');
autoToggle.checked = autoCheck;
autoToggle.addEventListener('change', async () => {
  autoCheck = autoToggle.checked;
  savePrefs({ autoCheck });
  if (bridgeConnected) {
    try { await bridgeApi('/api/updates/settings', 'POST', { autoCheckOnStartup: autoCheck }); } catch {}
  }
});

document.getElementById('autoApplyToggle').addEventListener('change', async () => {
  if (!bridgeConnected) return;
  try {
    await bridgeApi('/api/updates/settings', 'POST', { autoApplySafeUpdates: document.getElementById('autoApplyToggle').checked });
    logLine('Saved local bridge auto-apply update preference.');
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('manualCheckBtn').addEventListener('click', checkUpdatesLive);
document.getElementById('applyUpdateBtn').addEventListener('click', async () => {
  try {
    const res = await bridgeApi('/api/updates/apply', 'POST', {});
    logLine(`[UPDATE] ${res.message}`);
  } catch (err) {
    logLine(`[ERROR] ${err.message}`);
  }
});

document.getElementById('copyCmdBtn').addEventListener('click', async () => {
  const cmd = document.getElementById('oneClickCmd').textContent || '';
  try {
    await navigator.clipboard.writeText(cmd);
    const btn = document.getElementById('copyCmdBtn');
    const prev = btn.textContent;
    btn.textContent = lang === 'ar' ? '✓ تم النسخ' : '✓ Copied';
    setTimeout(() => { btn.textContent = prev; }, 1600);
  } catch {}
});

(async () => {
  try {
    const res = await fetch('./catalog-manifest.json');
    if (res.ok) {
      const data = await res.json();
      catalogEntries = data.entries || [];
    }
  } catch {}
  applyI18n();
  await verifyBridgeConnection();
  if (autoCheck) checkUpdatesLive();
})();
