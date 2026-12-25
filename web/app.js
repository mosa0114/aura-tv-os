const GITHUB_COMMITS_API = 'https://api.github.com/repos/mosa0114/aura-tv-os/commits/main';
const STORAGE_KEY = 'auratv_web_prefs_v4';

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
    subtitle: 'المنصة المتكاملة بستايل Apple TV — 3 نسخ موحّدة + عرض كامل لشاشة iPhone و Android + تحديث تلقائي ويدوي',
    statusChecking: 'جارٍ فحص التحديثات...',
    settingsBtn: '⚙ الإعدادات والتحديثات',
    pillOffline: 'لانشر أوفلاين 100% · 0 إعلانات',
    pillRootless: 'بدون Root · قابل للاسترجاع بضغطة زر',
    pillSha: 'كل المصادر مثبّتة بـ SHA-256',
    heroTitle: 'حوّل تلفازك الثقيل إلى تجربة Apple TV فائقة السرعة مع عرض شاشة الآيفون والأندرويد بضغطة زر',
    heroDesc: 'اختر واحدة من 3 نسخ موحّدة (القياسية، المتوسطة، الأقل فئة)، وثبّت الواجهة والتنظيف وحجب الإعلانات ومستقبل AirPlay / Cast بضغطة زر واحدة على حاسوبك أو حمّل الحزم الموثّقة مباشرةً.',
    heroPrimary: 'اختر نسختك الآن (3 فئات)',
    heroInstall: 'التنصيب بضغطة زر (Windows)',
    heroMirror: 'عرض شاشة iPhone و Android',
    editionsTitle: 'النسخ الـ 3 الموحّدة فقط (القياسية · المتوسطة · الأقل فئة)',
    editionsSub: 'حدد مواصفات تلفازك أدناه ليختار النظام النسخة المثالية لك تلقائياً، أو اختر مباشرةً.',
    ramLabel: 'رام التلفاز:',
    apiLabel: 'أندرويد التلفاز:',
    installTitle: 'التنصيب والتحويل بضغطة زر (Windows + تحميل مباشر للحزم الموثّقة)',
    installSub: 'شغّل الأمر التالي في PowerShell لتثبيت وتشغيل AuraTV Studio على حاسوبك والاتصال الفوري بتلفازك عبر Wi-Fi، أو حمّل كل APK موثّق مباشرةً.',
    downloadZipBtn: 'تحميل الحزمة الكاملة (ZIP)',
    psCmdTitle: 'أمر التشغيل والتحديث بضغطة زر (Windows PowerShell)',
    copyBtn: 'نسخ الأمر',
    directApksTitle: 'روابط التحميل المباشرة والمثبّتة ببصمة SHA-256 + شهادة التوقيع',
    ciApkBtn: 'أحدث بناء AuraTV Launcher APK (CI)',
    mirrorHubTitle: 'عرض شاشة الهاتف بالكامل على التلفاز (iPhone و Android — كل الحالات)',
    mirrorHubSub: 'يدعم عكس الشاشة الكامل مع الصوت بدون إعلانات أو اشتراكات عبر مصادر مفتوحة بالكامل على شبكتك المنزلية.',
    iosMirrorTitle: 'عكس شاشة الآيفون كاملة بالصوت (AirPlay)',
    iosStep1: 'مع النسخة القياسية والمتوسطة يُثبّت تلقائياً CastBay v1.15.1 (Android 6+)، ومع الأقل فئة يُثبّت LiteCast v0.3.7 (Android 5.0+).',
    iosStep2: 'لا تحتاج أي تطبيق على الآيفون: اسحب مركز التحكم (Control Center) ← اضغط انعكاس الشاشة (Screen Mirroring).',
    iosStep3: 'اختر اسم تلفازك وستنعكس شاشة الآيفون بالكامل مع الصوت بدقة عالية فوراً.',
    andMirrorTitle: 'عكس شاشة الأندرويد كاملة بالصوت (Cast / Miracast / DLNA)',
    andStep1: 'Android TV / Google TV: المنصة تحمي وتفعّل Chromecast built-in تلقائياً — افتح بث الشاشة (Cast / Smart View / Google Home) من هاتفك مباشرة.',
    andStep2: 'تلفازات AOSP بـ Miracast: اختصار عكس شاشة الهاتف مدمج داخل مركز التحكم في اللانشر لفتح المستقبل بضغطة ريموت.',
    andStep3: 'أي تلفاز آخر + نقل الملفات: بث الفيديو DLNA جاهز في CastBay/LiteCast، ومع النسخة القياسية يتوفر LocalSend لنقل الصور والفيديو من الهاتف للتلفاز فوراً.',
    updModalTitle: 'إعدادات المنصة والتحديثات (تلقائي ويدوي)',
    closeBtn: 'إغلاق',
    autoCheckTitle: 'فحص التحديثات تلقائياً عند فتح المنصة',
    autoCheckDesc: 'يتحقق مباشرة من GitHub API ويعرض أحدث إصدار ورقم commit تلقائياً.',
    manualCheckBtn: 'فحص التحديثات يدوياً الآن',
    changelogBtn: 'سجل التحديثات (GitHub)',
    toggleLabel: 'English',
  },
  en: {
    subtitle: 'Complete Apple TV-Style Smart TV Platform — 3 Unified Editions + Full iPhone & Android Mirroring + Auto/Manual Updates',
    statusChecking: 'Checking updates...',
    settingsBtn: '⚙ Settings & Updates',
    pillOffline: '100% Offline Launcher · Zero Ads',
    pillRootless: 'Rootless · 1-Click Reversible',
    pillSha: 'SHA-256 + Cert Pinned Sources',
    heroTitle: 'Transform any slow Smart TV into a fast Apple TV experience with full iPhone & Android mirroring in 1 click',
    heroDesc: 'Pick from 3 curated editions (Standard, Medium, Lite) to install the launcher, safe debloat, system ad-blocking, and AirPlay/Cast mirroring in one click.',
    heroPrimary: 'Choose Your Edition (3 Tiers)',
    heroInstall: '1-Click Install (Windows)',
    heroMirror: 'iPhone & Android Mirroring',
    editionsTitle: '3 Unified Editions Only (Standard · Medium · Lite)',
    editionsSub: 'Pick your TV RAM and Android version below for an automatic recommendation, or select directly.',
    ramLabel: 'TV RAM:',
    apiLabel: 'TV Android:',
    installTitle: '1-Click PC Installer & Direct SHA-256 Verified Downloads',
    installSub: 'Run the PowerShell command below to install/update and launch AuraTV Studio locally for Wi-Fi ADB setup, or download each verified APK directly.',
    downloadZipBtn: 'Download Full Suite (ZIP)',
    psCmdTitle: '1-Click Install / Update & Launch (Windows PowerShell)',
    copyBtn: 'Copy Command',
    directApksTitle: 'Direct Verified APK Downloads (SHA-256 + Signing Cert Pinned)',
    ciApkBtn: 'Latest AuraTV Launcher APK (CI)',
    mirrorHubTitle: 'Full Phone Screen Mirroring (iPhone & Android — All Cases)',
    mirrorHubSub: 'Ad-free, open-source full-screen mirroring with audio over your local home Wi-Fi.',
    iosMirrorTitle: 'Full iPhone / iPad Mirroring with Audio (AirPlay)',
    iosStep1: 'Standard & Medium auto-install CastBay v1.15.1 (Android 6+); Lite auto-installs LiteCast v0.3.7 (Android 5.0+).',
    iosStep2: 'Zero iPhone app required: swipe Control Center -> tap Screen Mirroring.',
    iosStep3: 'Select your TV and your entire iPhone screen + audio streams immediately.',
    andMirrorTitle: 'Full Android Mirroring with Audio (Cast / Miracast / DLNA)',
    andStep1: 'Android TV / Google TV: Chromecast built-in is protected and auto-enabled — tap Cast / Smart View / Google Home on your phone.',
    andStep2: 'AOSP TVs with Miracast: built-in Mirroring shortcut right inside the Launcher Control Center.',
    andStep3: 'Any TV + File Transfer: DLNA casting via CastBay/LiteCast plus LocalSend in Standard edition.',
    updModalTitle: 'Platform Settings & Updates (Auto & Manual)',
    closeBtn: 'Close',
    autoCheckTitle: 'Automatically check for updates on page load',
    autoCheckDesc: 'Queries the official GitHub API directly and shows the latest verified commit.',
    manualCheckBtn: 'Check for Updates Manually',
    changelogBtn: 'Changelog (GitHub)',
    toggleLabel: 'العربية',
  },
};

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function savePrefs(patch) {
  const next = { ...loadPrefs(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

const savedPrefs = loadPrefs();
let lang = savedPrefs.lang === 'en' ? 'en' : 'ar';
let autoCheck = savedPrefs.autoCheck !== false;
let selectedEditionId = savedPrefs.selectedEdition || 'medium';
let recommendedEditionId = 'medium';
let catalogEntries = [];
let lastUpdateInfo = null;

function recommendEdition(ramMb, apiLevel) {
  if (ramMb <= 1536 || apiLevel < 23) return 'lite';
  if (ramMb >= 2200 && apiLevel >= 28) return 'standard';
  return 'medium';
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
      rec.textContent = lang === 'ar' ? '✓ الأنسب لمواصفات تلفازك' : '✓ Best Match for Your TV';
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

function renderCatalog() {
  const grid = document.getElementById('catalogGrid');
  grid.replaceChildren();
  for (const e of catalogEntries) {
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
    pin.textContent = 'SHA-256 + Cert Pinned';
    badges.append(lic, pin);

    const note = document.createElement('div');
    note.className = 'card-sub';
    note.textContent = lang === 'ar' ? e.notesAr : e.notesEn;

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

    card.append(name, badges, note, sha, link);
    grid.append(card);
  }
}

function renderUpdateStatus() {
  const box = document.getElementById('updateStatusBox');
  const badge = document.getElementById('liveUpdateBadge');
  if (!lastUpdateInfo) {
    box.replaceChildren(makeKv(lang === 'ar' ? 'الحالة' : 'Status', lang === 'ar' ? 'جاهز للفحص اليدوي' : 'Ready for manual check'));
    badge.textContent = lang === 'ar' ? 'v4.0 · تحديث يدوي' : 'v4.0 · Manual Check';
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
  renderEditions();
  renderCatalog();
  renderUpdateStatus();
}

function updateRecommendation() {
  const ramMb = Number(document.getElementById('ramSelect').value);
  const api = Number(document.getElementById('apiSelect').value);
  recommendedEditionId = recommendEdition(ramMb, api);
  selectedEditionId = recommendedEditionId;
  savePrefs({ selectedEdition: selectedEditionId });
  renderEditions();
}

document.getElementById('ramSelect').addEventListener('change', updateRecommendation);
document.getElementById('apiSelect').addEventListener('change', updateRecommendation);

document.getElementById('langToggle').addEventListener('click', () => {
  lang = lang === 'ar' ? 'en' : 'ar';
  savePrefs({ lang });
  applyI18n();
});

document.getElementById('openSettingsBtn').addEventListener('click', () => {
  document.getElementById('settingsModal').classList.remove('hidden');
});
document.getElementById('closeSettingsBtn').addEventListener('click', () => {
  document.getElementById('settingsModal').classList.add('hidden');
});

const autoToggle = document.getElementById('autoCheckToggle');
autoToggle.checked = autoCheck;
autoToggle.addEventListener('change', () => {
  autoCheck = autoToggle.checked;
  savePrefs({ autoCheck });
});

document.getElementById('manualCheckBtn').addEventListener('click', checkUpdatesLive);

document.getElementById('copyCmdBtn').addEventListener('click', async () => {
  const cmd = document.getElementById('oneClickCmd').textContent || '';
  try {
    await navigator.clipboard.writeText(cmd);
    const btn = document.getElementById('copyCmdBtn');
    const prev = btn.textContent;
    btn.textContent = lang === 'ar' ? '✓ تم النسخ' : '✓ Copied';
    setTimeout(() => { btn.textContent = prev; }, 1600);
  } catch {
    // ignore clipboard fallback
  }
});

(async () => {
  try {
    const res = await fetch('./catalog-manifest.json');
    if (res.ok) {
      const data = await res.json();
      catalogEntries = data.entries || [];
    }
  } catch {
    // offline fallback
  }
  applyI18n();
  if (autoCheck) {
    checkUpdatesLive();
  }
})();
