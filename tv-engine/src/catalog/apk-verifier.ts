import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface CatalogEntry {
  id: string;
  name: string;
  kind: 'launcher' | 'app';
  packageName: string;
  homeActivity?: string;
  version: string;
  license: string;
  openSource: boolean;
  defaultSelected: boolean;
  url: string;
  sha256: string;
  certSha256: string;
  notesAr: string;
  notesEn: string;
}

const DEFAULT_MANIFEST_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../presets/catalog-manifest.json',
);

const APK_SIG_BLOCK_MAGIC = Buffer.from('APK Sig Block 42', 'ascii');
const EOCD_SIGNATURE = 0x06054b50;
const APK_SIGNATURE_SCHEME_V2_ID = 0x7109871a;
const APK_SIGNATURE_SCHEME_V3_ID = 0xf05368c0;
const APK_SIGNATURE_SCHEME_V31_ID = 0x1b93ad61;

export async function loadCatalogManifest(
  manifestPath = DEFAULT_MANIFEST_PATH,
): Promise<CatalogEntry[]> {
  const raw = await fs.readFile(manifestPath, 'utf8');
  const parsed = JSON.parse(raw) as { entries: CatalogEntry[] };
  return parsed.entries;
}

export function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function readLengthPrefixed(buf: Buffer, offset: number): { slice: Buffer; next: number } {
  if (offset + 4 > buf.length) {
    throw new Error('Unexpected EOF reading length-prefixed APK signing field');
  }
  const len = buf.readUInt32LE(offset);
  const start = offset + 4;
  const end = start + len;
  if (end > buf.length) {
    throw new Error('Corrupt length-prefixed field in APK Signing Block');
  }
  return { slice: buf.subarray(start, end), next: end };
}

function extractCertFromSignersBlock(signersBlock: Buffer, isV3: boolean): Buffer | null {
  const { slice: signers } = readLengthPrefixed(signersBlock, 0);
  if (signers.length === 0) return null;

  const { slice: firstSigner } = readLengthPrefixed(signers, 0);
  const { slice: signedData } = readLengthPrefixed(firstSigner, 0);

  let pos = 0;
  // digests
  pos = readLengthPrefixed(signedData, pos).next;
  // certificates
  const certs = readLengthPrefixed(signedData, pos);
  if (certs.slice.length === 0) return null;
  const firstCert = readLengthPrefixed(certs.slice, 0).slice;
  if (isV3) {
    // v3 signedData has minSdk/maxSdk after certificates; firstCert is still identical DER
  }
  return firstCert.length > 0 ? firstCert : null;
}

export function extractApkV2V3CertSha256FromBuffer(buf: Buffer): string {
  // Locate ZIP End of Central Directory (EOCD) scanning backward up to 64KB + 22 bytes
  const minPos = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Not a valid APK/ZIP archive (EOCD not found)');
  }

  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset < 32 || cdOffset > buf.length) {
    throw new Error('APK does not contain an APK Signing Block before Central Directory');
  }

  const magicStart = cdOffset - 16;
  if (!buf.subarray(magicStart, cdOffset).equals(APK_SIG_BLOCK_MAGIC)) {
    throw new Error('APK Signing Block magic "APK Sig Block 42" not found (unsigned or v1-only APK rejected)');
  }

  const blockSizeFooter = Number(buf.readBigUInt64LE(magicStart - 8));
  const blockStart = cdOffset - blockSizeFooter - 8;
  if (blockStart < 0 || blockStart + 8 > magicStart - 8) {
    throw new Error('Corrupt APK Signing Block size');
  }
  const blockSizeHeader = Number(buf.readBigUInt64LE(blockStart));
  if (blockSizeHeader !== blockSizeFooter) {
    throw new Error('Mismatched APK Signing Block header/footer sizes');
  }

  let offset = blockStart + 8;
  const pairsEnd = magicStart - 8;
  let v2Cert: Buffer | null = null;
  let v3Cert: Buffer | null = null;
  let v31Cert: Buffer | null = null;

  while (offset + 12 <= pairsEnd) {
    const pairLen = Number(buf.readBigUInt64LE(offset));
    offset += 8;
    if (pairLen < 4 || offset + pairLen > pairsEnd) {
      throw new Error('Corrupt ID-value pair inside APK Signing Block');
    }
    const id = buf.readUInt32LE(offset);
    const value = buf.subarray(offset + 4, offset + pairLen);
    offset += pairLen;

    if (id === APK_SIGNATURE_SCHEME_V31_ID) {
      v31Cert = extractCertFromSignersBlock(value, true);
    } else if (id === APK_SIGNATURE_SCHEME_V3_ID) {
      v3Cert = extractCertFromSignersBlock(value, true);
    } else if (id === APK_SIGNATURE_SCHEME_V2_ID) {
      v2Cert = extractCertFromSignersBlock(value, false);
    }
  }

  const chosen = v31Cert ?? v3Cert ?? v2Cert;
  if (!chosen) {
    throw new Error('No v2/v3 signing certificate found in APK Signing Block');
  }
  return crypto.createHash('sha256').update(chosen).digest('hex');
}

export async function extractApkCertSha256(apkPath: string): Promise<string> {
  const buf = await fs.readFile(apkPath);
  return extractApkV2V3CertSha256FromBuffer(buf);
}

export async function verifyApkIntegrity(
  apkPath: string,
  expectedSha256: string,
  expectedCertSha256: string,
): Promise<{ ok: boolean; actualSha256: string; actualCertSha256: string; error?: string }> {
  const actualSha256 = await computeFileSha256(apkPath);
  if (actualSha256.toLowerCase() !== expectedSha256.toLowerCase()) {
    return {
      ok: false,
      actualSha256,
      actualCertSha256: '',
      error: `SHA-256 mismatch: expected ${expectedSha256}, got ${actualSha256}`,
    };
  }

  let actualCertSha256 = '';
  try {
    actualCertSha256 = await extractApkCertSha256(apkPath);
  } catch (err: unknown) {
    return {
      ok: false,
      actualSha256,
      actualCertSha256: '',
      error: `APK signing certificate verification failed: ${(err as Error).message}`,
    };
  }

  if (actualCertSha256.toLowerCase() !== expectedCertSha256.toLowerCase()) {
    return {
      ok: false,
      actualSha256,
      actualCertSha256,
      error: `APK signing certificate fingerprint mismatch: expected ${expectedCertSha256}, got ${actualCertSha256}`,
    };
  }

  return { ok: true, actualSha256, actualCertSha256 };
}

export function defaultHttpFetcher(url: string, dest: string, maxRedirects = 5, timeoutMs = 45_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'AuraTV-Studio/1.0' } }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location && maxRedirects > 0) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        defaultHttpFetcher(nextUrl, dest, maxRedirects - 1, timeoutMs).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new Error(`HTTP ${status} downloading ${url}`));
        return;
      }
      const ws = createWriteStream(dest);
      res.on('error', (err) => {
        ws.destroy();
        reject(err);
      });
      res.pipe(ws);
      ws.on('finish', () => ws.close(() => resolve()));
      ws.on('error', (err) => {
        ws.destroy();
        reject(err);
      });
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timeout after ${timeoutMs}ms downloading ${url}`));
    });
    req.on('error', reject);
  });
}

export async function downloadAndVerifyApk(
  entry: CatalogEntry,
  cacheDir: string,
  fetcher: (url: string, dest: string) => Promise<void> = defaultHttpFetcher,
): Promise<string> {
  if (entry.url.includes('/releases/latest')) {
    throw new Error(`Refusing unpinned release URL: ${entry.url}`);
  }
  await fs.mkdir(cacheDir, { recursive: true });
  const finalPath = path.join(cacheDir, `${entry.id}-${entry.version}.apk`);

  try {
    await fs.access(finalPath);
    const cachedCheck = await verifyApkIntegrity(finalPath, entry.sha256, entry.certSha256);
    if (cachedCheck.ok) {
      return finalPath;
    }
    await fs.rm(finalPath, { force: true });
  } catch {
    // not cached yet
  }

  const tmpPath = path.join(cacheDir, `${entry.id}-${entry.version}.${crypto.randomUUID()}.tmp`);
  try {
    await fetcher(entry.url, tmpPath);
    const check = await verifyApkIntegrity(tmpPath, entry.sha256, entry.certSha256);
    if (!check.ok) {
      throw new Error(check.error ?? 'APK integrity verification failed');
    }
    await fs.rename(tmpPath, finalPath);
    return finalPath;
  } catch (err) {
    await fs.rm(tmpPath, { force: true });
    throw err;
  }
}
