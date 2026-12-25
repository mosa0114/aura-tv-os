import { describe, it, expect } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {
  loadCatalogManifest,
  computeFileSha256,
  extractApkV2V3CertSha256FromBuffer,
  downloadAndVerifyApk,
} from '../src/catalog/apk-verifier.js';

function buildMinimalSyntheticApkWithV2Block(certDer: Buffer): Buffer {
  // Build a minimal valid ZIP with EOCD + APK Signing Block (v2 ID 0x7109871a)
  // Layout: [CentralDir (0 bytes)] [APK Signing Block] [EOCD (22 bytes)]
  // Inside v2 value: length-prefixed signers -> signer -> signedData -> ... -> certificates -> certDer
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n, 0);
    return b;
  };
  const u64 = (n: bigint) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(n, 0);
    return b;
  };
  const lp = (buf: Buffer) => Buffer.concat([u32(buf.length), buf]);

  const digests = lp(Buffer.alloc(0));
  const certificates = lp(lp(certDer));
  const additionalAttributes = lp(Buffer.alloc(0));
  const signedData = lp(Buffer.concat([digests, certificates, additionalAttributes]));
  const signatures = lp(Buffer.alloc(0));
  const publicKey = lp(Buffer.alloc(0));
  const signer = lp(Buffer.concat([signedData, signatures, publicKey]));
  const signers = lp(signer);

  const pairValue = signers;
  const pairId = u32(0x7109871a);
  const pairPayload = Buffer.concat([pairId, pairValue]);
  const pairLen = u64(BigInt(pairPayload.length));
  const pair = Buffer.concat([pairLen, pairPayload]);

  const magic = Buffer.from('APK Sig Block 42', 'ascii');
  // blockSize = pairs.length + 8 (size2) + 16 (magic)
  const blockSize = BigInt(pair.length + 8 + 16);
  const signingBlock = Buffer.concat([u64(blockSize), pair, u64(blockSize), magic]);

  // Minimal EOCD pointing Central Directory right after signingBlock
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
  eocd.writeUInt32LE(0, 12); // CD size = 0
  eocd.writeUInt32LE(signingBlock.length, 16); // CD offset = right after signingBlock

  return Buffer.concat([signingBlock, eocd]);
}

describe('supply-chain catalog and APK verifier', () => {
  it('enforces pinned hashes, zero /releases/latest URLs, SmartTube unchecked by default, and Projectivy labeled closed-source', async () => {
    const entries = await loadCatalogManifest();
    expect(entries.length).toBeGreaterThanOrEqual(3);
    for (const e of entries) {
      expect(e.url).not.toContain('/releases/latest');
      expect(e.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(e.certSha256).toMatch(/^[a-f0-9]{64}$/);
    }
    const smartTube = entries.find((e) => e.id === 'smarttube');
    expect(smartTube).toBeDefined();
    expect(smartTube?.defaultSelected).toBe(false);

    const projectivy = entries.find((e) => e.id === 'projectivy');
    if (projectivy) {
      expect(projectivy.openSource).toBe(false);
      expect(projectivy.defaultSelected).toBe(false);
    }

    const defaultLaunchers = entries.filter((e) => e.kind === 'launcher' && e.defaultSelected);
    expect(defaultLaunchers.length).toBe(1);
    expect(defaultLaunchers[0].openSource).toBe(true);
  });

  it('extracts exact SHA-256 fingerprint of signing certificate from APK Signature Scheme v2 block', () => {
    const fakeCertDer = Buffer.from('30820122300d06092a864886f70d01010105000382010f00', 'hex');
    const expectedCertSha = crypto.createHash('sha256').update(fakeCertDer).digest('hex');
    const apkBuf = buildMinimalSyntheticApkWithV2Block(fakeCertDer);
    expect(extractApkV2V3CertSha256FromBuffer(apkBuf)).toBe(expectedCertSha);
  });

  it('rejects tampered APK on SHA-256 mismatch and deletes unverified temp file', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-apk-sha-'));
    const entry = {
      id: 'test-app',
      name: 'Test',
      kind: 'launcher' as const,
      packageName: 'com.test',
      version: '1.0.0',
      license: 'MIT',
      openSource: true,
      defaultSelected: false,
      url: 'https://example.com/test.apk',
      sha256: 'a'.repeat(64),
      certSha256: 'b'.repeat(64),
      notesAr: '',
      notesEn: '',
    };
    const fakeFetcher = async (_url: string, dest: string) => {
      await fs.writeFile(dest, 'tampered-bytes');
    };
    await expect(downloadAndVerifyApk(entry, tmp, fakeFetcher)).rejects.toThrow(/SHA-256 mismatch/i);
    expect(await fs.readdir(tmp)).toEqual([]);
  });

  it('rejects APK when SHA-256 matches but signing certificate fingerprint mismatches and deletes temp file', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-apk-cert-'));
    const certDer = Buffer.from('deadbeefcafebabe', 'hex');
    const apkBuf = buildMinimalSyntheticApkWithV2Block(certDer);
    const apkSha = crypto.createHash('sha256').update(apkBuf).digest('hex');

    const entry = {
      id: 'swapped-cert',
      name: 'Swapped',
      kind: 'app' as const,
      packageName: 'com.swapped',
      version: '1.0.0',
      license: 'GPL-3.0',
      openSource: true,
      defaultSelected: false,
      url: 'https://example.com/swapped.apk',
      sha256: apkSha,
      certSha256: 'f'.repeat(64),
      notesAr: '',
      notesEn: '',
    };
    const fakeFetcher = async (_url: string, dest: string) => {
      await fs.writeFile(dest, apkBuf);
    };
    await expect(downloadAndVerifyApk(entry, tmp, fakeFetcher)).rejects.toThrow(/certificate fingerprint mismatch/i);
    expect(await fs.readdir(tmp)).toEqual([]);
  });

  it('accepts APK when both SHA-256 and signing certificate fingerprint match', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'auratv-apk-ok-'));
    const certDer = Buffer.from('0102030405060708090a', 'hex');
    const apkBuf = buildMinimalSyntheticApkWithV2Block(certDer);
    const apkSha = crypto.createHash('sha256').update(apkBuf).digest('hex');
    const certSha = crypto.createHash('sha256').update(certDer).digest('hex');

    const entry = {
      id: 'good-app',
      name: 'Good',
      kind: 'launcher' as const,
      packageName: 'com.good',
      version: '1.0.0',
      license: 'MIT',
      openSource: true,
      defaultSelected: true,
      url: 'https://example.com/good.apk',
      sha256: apkSha,
      certSha256: certSha,
      notesAr: '',
      notesEn: '',
    };
    const fakeFetcher = async (_url: string, dest: string) => {
      await fs.writeFile(dest, apkBuf);
    };
    const verifiedPath = await downloadAndVerifyApk(entry, tmp, fakeFetcher);
    expect(await computeFileSha256(verifiedPath)).toBe(apkSha);
  });
});
