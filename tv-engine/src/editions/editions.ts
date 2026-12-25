import type { CatalogEntry } from '../catalog/apk-verifier.js';
import type { DeviceProbeReport } from '../probe/tv-probe.js';
import type { AdblockDnsProvider, OptimizationTier } from '../optimizer/transform-engine.js';

export type EditionId = 'standard' | 'medium' | 'lite';

export interface AuraEditionDefinition {
  id: EditionId;
  badgeAr: string;
  badgeEn: string;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  ramTargetAr: string;
  ramTargetEn: string;
  tier: OptimizationTier;
  adblockDns: AdblockDnsProvider;
  launcherId: string;
  gridColumns: 4 | 5;
  mirrorReceiver: 'castbay' | 'litecast';
  includeLocalSend: boolean;
  highlightsAr: string[];
  highlightsEn: string[];
}

export const AURA_EDITIONS: readonly AuraEditionDefinition[] = [
  {
    id: 'standard',
    badgeAr: 'الفئة القياسية · Pro',
    badgeEn: 'Standard · Pro',
    titleAr: 'النسخة القياسية (Pro)',
    titleEn: 'AuraTV Standard (Pro)',
    subtitleAr: 'تجربة Apple TV الكاملة بالتصميم الزجاجي المزدوج وعكس شاشة الهاتف الكامل ونقل الملفات السريع.',
    subtitleEn: 'Full Apple TV Liquid Glass experience, complete iPhone & Android screen mirroring, and instant Wi-Fi file sharing.',
    ramTargetAr: 'تلفازات قوية · رام 2.2 GB فأعلى · 4K / OLED',
    ramTargetEn: 'Flagship TVs · 2.2 GB+ RAM · 4K / OLED',
    tier: 'balanced',
    adblockDns: 'adguard',
    launcherId: 'margantcovka-tv',
    gridColumns: 5,
    mirrorReceiver: 'castbay',
    includeLocalSend: true,
    highlightsAr: [
      'واجهة Apple TV الكاملة (5 أعمدة + Dock زجاجي مزدوج + المجلدات + PIN + ساعة OLED)',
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
    subtitleAr: 'أفضل توازن بين سرعة الإقلاع وجمال Apple TV وحجب الإعلانات وعكس شاشة الآيفون والأندرويد.',
    subtitleEn: 'Best balance of speed, Apple TV polish, system ad-blocking, and full iPhone & Android mirroring.',
    ramTargetAr: 'أغلب التلفازات · رام 1.5 – 2.2 GB',
    ramTargetEn: 'Most Smart TVs · 1.5 – 2.2 GB RAM',
    tier: 'balanced',
    adblockDns: 'adguard',
    launcherId: 'margantcovka-tv',
    gridColumns: 5,
    mirrorReceiver: 'castbay',
    includeLocalSend: false,
    highlightsAr: [
      'واجهة Apple TV نظيفة وخفيفة (5 أعمدة + Dock زجاجي + المجلدات الذكية)',
      'عكس شاشة iPhone كاملة (CastBay / LiteCast تلقائياً حسب إصدار أندرويد) + Android Cast',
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
    subtitleAr: 'مصممة خصيصاً للتلفازات القديمة والثقيلة جداً (1GB RAM / Android 5+) لسرعة فورية بلا تقطيع.',
    subtitleEn: 'Engineered for legacy & low-end TVs (1GB RAM / Android 5+) for instant lag-free response.',
    ramTargetAr: 'تلفازات قديمة أو ثقيلة · رام 1 – 1.5 GB',
    ramTargetEn: 'Legacy / Heavy TVs · 1 – 1.5 GB RAM',
    tier: 'max',
    adblockDns: 'none',
    launcherId: 'margantcovka-tv',
    gridColumns: 4,
    mirrorReceiver: 'litecast',
    includeLocalSend: false,
    highlightsAr: [
      'واجهة خفيفة جداً (4 أعمدة كبيرة بدون مؤثرات ثقيلة لاستهلاك رام أدنى)',
      'مستقبل LiteCast فائق الخفة (يعمل حتى Android 5.0+) لعكس شاشة iPhone وبث Android',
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
] as const;

export function assertValidEdition(raw: string): EditionId {
  if (raw === 'standard' || raw === 'medium' || raw === 'lite') {
    return raw;
  }
  throw new Error(`Invalid edition "${raw}". Must be one of: standard, medium, lite.`);
}

export function getEditionDefinition(id: EditionId): AuraEditionDefinition {
  const found = AURA_EDITIONS.find((e) => e.id === id);
  if (!found) throw new Error(`Unknown edition: ${id}`);
  return found;
}

/** Auto-recommends the optimal edition from real probed TV RAM and Android API level. */
export function recommendEdition(ramTotalMb: number, apiLevel: number): EditionId {
  if ((ramTotalMb > 0 && ramTotalMb <= 1536) || (apiLevel > 0 && apiLevel < 23)) {
    return 'lite';
  }
  if (ramTotalMb >= 2200 && (apiLevel === 0 || apiLevel >= 28)) {
    return 'standard';
  }
  return 'medium';
}

export interface ResolvedEditionPlan {
  edition: AuraEditionDefinition;
  tier: OptimizationTier;
  adblockDns: AdblockDnsProvider;
  launcherEntry: CatalogEntry;
  extraApps: CatalogEntry[];
  mirroringApp: CatalogEntry | null;
}

/**
 * Resolves a 1-click edition into concrete verified catalog APKs adapted to the TV's
 * real Android API level and CPU ABI (32-bit vs 64-bit).
 */
export function resolveEditionPlan(
  editionId: EditionId,
  probe: Pick<DeviceProbeReport, 'apiLevel' | 'abi'>,
  catalog: CatalogEntry[],
  overrides?: {
    launcherId?: string;
    adblockDns?: AdblockDnsProvider;
    includeMirroring?: boolean;
    extraAppIds?: string[];
  },
): ResolvedEditionPlan {
  const edition = getEditionDefinition(editionId);
  const byId = new Map(catalog.map((c) => [c.id, c]));

  const launcherId = overrides?.launcherId || edition.launcherId;
  const launcherEntry = byId.get(launcherId);
  if (!launcherEntry || launcherEntry.kind !== 'launcher') {
    throw new Error(`Launcher "${launcherId}" not found in pinned catalog.`);
  }

  const extraIds = new Set<string>();

  // Auto-select compatible open-source AirPlay/DLNA receiver by Android API level:
  // CastBay requires Android 6.0+ (API 23); LiteCast works all the way down to Android 5.0 (API 21).
  let mirroringApp: CatalogEntry | null = null;
  if (overrides?.includeMirroring !== false) {
    const mirrorId =
      edition.mirrorReceiver === 'litecast' || (probe.apiLevel > 0 && probe.apiLevel < 23)
        ? 'litecast'
        : 'castbay';
    const foundMirror = byId.get(mirrorId) ?? null;
    if (foundMirror) {
      extraIds.add(foundMirror.id);
      mirroringApp = foundMirror;
    }
  }

  // Auto-select matching LocalSend ABI (arm64-v8a vs armeabi-v7a) for Standard edition
  if (edition.includeLocalSend) {
    const is64 = /arm64|aarch64/i.test(probe.abi || '');
    const lsId = is64 ? 'localsend-arm64' : 'localsend-arm32';
    if (byId.has(lsId)) {
      extraIds.add(lsId);
    }
  }

  // Merge any explicit user opt-in extra apps (e.g. SmartTube)
  for (const id of overrides?.extraAppIds ?? []) {
    if (byId.has(id) && byId.get(id)?.kind === 'app') {
      extraIds.add(id);
    }
  }

  const extraApps = [...extraIds]
    .map((id) => byId.get(id))
    .filter((entry): entry is CatalogEntry => Boolean(entry));

  const adblockDns = overrides?.adblockDns ?? edition.adblockDns;

  return {
    edition,
    tier: edition.tier,
    adblockDns,
    launcherEntry,
    extraApps,
    mirroringApp,
  };
}
