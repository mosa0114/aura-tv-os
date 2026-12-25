import crypto from 'node:crypto';
import tls from 'node:tls';
import fs from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';

export interface ClientIdentity {
  certPem: string;
  keyPem: string;
  pinnedServerFingerprint256?: string;
}

const PRIVATE_LAN_IPV4 =
  /^(?:10\.(?:\d{1,3}\.){2}\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/;

export function assertPrivateLanIpv4(rawHost: string): string {
  const host = rawHost.trim();
  if (!PRIVATE_LAN_IPV4.test(host)) {
    throw new Error(`Invalid TV LAN IPv4 address "${rawHost}" (must be a private RFC1918 LAN IP)`);
  }
  const octets = host.split('.').map(Number);
  if (octets.some((n) => n < 0 || n > 255)) {
    throw new Error(`Invalid IPv4 octet in "${rawHost}"`);
  }
  return host;
}

// ---------------------------------------------------------------------------
// Minimal RFC 5280 DER X.509 v3 self-signed certificate builder (zero node-forge)
// ---------------------------------------------------------------------------

function derLen(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

function derSequence(...items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInteger(buf: Buffer): Buffer {
  let b = buf;
  while (b.length > 1 && b[0] === 0 && (b[1] & 0x80) === 0) {
    b = b.subarray(1);
  }
  if (b[0] & 0x80) {
    b = Buffer.concat([Buffer.from([0x00]), b]);
  }
  return derTag(0x02, b);
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map(Number);
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    const tmp: number[] = [v & 0x7f];
    v >>= 7;
    while (v > 0) {
      tmp.unshift(0x80 | (v & 0x7f));
      v >>= 7;
    }
    out.push(...tmp);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8(str: string): Buffer {
  return derTag(0x0c, Buffer.from(str, 'utf8'));
}

function derTime(date: Date): Buffer {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  const mm = pad(date.getUTCMonth() + 1);
  const dd = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mi = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  if (yyyy >= 2050) {
    return derTag(0x18, Buffer.from(`${yyyy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
  }
  return derTag(0x17, Buffer.from(`${pad(yyyy % 100)}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
}

function derBitString(buf: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
}

function toPem(label: string, der: Buffer): string {
  const b64 = der.toString('base64');
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

export function generateSelfSignedClientIdentity(commonName = 'AuraTV-Studio'): ClientIdentity {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;

  const serialBytes = crypto.randomBytes(16);
  serialBytes[0] &= 0x7f;
  if (serialBytes[0] === 0) serialBytes[0] = 1;

  const sha256WithRsaAlg = derSequence(derOid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00]));
  const cnRdn = derSet(derSequence(derOid('2.5.4.3'), derUtf8(commonName)));
  const name = derSequence(cnRdn);

  const now = new Date();
  const notBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const notAfter = new Date(now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000);
  const validity = derSequence(derTime(notBefore), derTime(notAfter));

  const version = derTag(0xa0, derInteger(Buffer.from([0x02])));
  const tbsCert = derSequence(version, derInteger(serialBytes), sha256WithRsaAlg, name, validity, name, spkiDer);

  const signer = crypto.createSign('sha256');
  signer.update(tbsCert);
  const signature = signer.sign(privateKey);

  const certDer = derSequence(tbsCert, sha256WithRsaAlg, derBitString(signature));
  return { certPem: toPem('CERTIFICATE', certDer), keyPem };
}

// ---------------------------------------------------------------------------
// Protobuf Wire Codec + Length-Delimited Stream Accumulator (zero protobufjs)
// ---------------------------------------------------------------------------

function encodeVarint(value: number): Buffer {
  let v = BigInt(value) & 0xffffffffn;
  const out: number[] = [];
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
  return Buffer.from(out);
}

function tryDecodeVarint(buf: Buffer, offset: number): { value: number; next: number } | null {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const b = BigInt(buf[pos++]);
    result |= (b & 0x7fn) << shift;
    if ((b & 0x80n) === 0n) return { value: Number(result & 0xffffffffn), next: pos };
    shift += 7n;
    if (shift > 63n) throw new Error('Malformed protobuf varint');
  }
  return null; // incomplete varint, wait for more TCP bytes
}

function pbVarint(field: number, value: number): Buffer {
  return Buffer.concat([encodeVarint((field << 3) | 0), encodeVarint(value)]);
}

function pbBytes(field: number, data: Buffer): Buffer {
  return Buffer.concat([encodeVarint((field << 3) | 2), encodeVarint(data.length), data]);
}

function pbString(field: number, str: string): Buffer {
  return pbBytes(field, Buffer.from(str, 'utf8'));
}

function frameMessage(payload: Buffer): Buffer {
  return Buffer.concat([encodeVarint(payload.length), payload]);
}

export function decodeProtobufFields(body: Buffer): Map<number, Buffer | number> {
  const fields = new Map<number, Buffer | number>();
  let pos = 0;
  while (pos < body.length) {
    const tag = tryDecodeVarint(body, pos);
    if (!tag) break;
    pos = tag.next;
    const fieldNum = tag.value >>> 3;
    const wireType = tag.value & 0x7;
    if (wireType === 0) {
      const val = tryDecodeVarint(body, pos);
      if (!val) break;
      fields.set(fieldNum, val.value);
      pos = val.next;
    } else if (wireType === 1) {
      if (pos + 8 > body.length) break;
      fields.set(fieldNum, body.subarray(pos, pos + 8));
      pos += 8;
    } else if (wireType === 2) {
      const l = tryDecodeVarint(body, pos);
      if (!l || pos + l.value > body.length) break;
      pos = l.next;
      fields.set(fieldNum, body.subarray(pos, pos + l.value));
      pos += l.value;
    } else if (wireType === 5) {
      if (pos + 4 > body.length) break;
      fields.set(fieldNum, body.subarray(pos, pos + 4));
      pos += 4;
    } else {
      break;
    }
  }
  return fields;
}

export function decodeLengthDelimitedFields(framed: Buffer): Map<number, Buffer | number> {
  const lenRes = tryDecodeVarint(framed, 0);
  if (!lenRes || framed.length < lenRes.next + lenRes.value) {
    throw new Error('Incomplete length-delimited protobuf frame');
  }
  return decodeProtobufFields(framed.subarray(lenRes.next, lenRes.next + lenRes.value));
}

/** Handles arbitrary TCP fragmentation and coalesced protobuf frames cleanly. */
export class LengthDelimitedFrameDecoder {
  private buffer: Buffer = Buffer.alloc(0);
  private readonly maxFrameBytes: number;

  constructor(maxFrameBytes = 1024 * 1024) {
    this.maxFrameBytes = maxFrameBytes;
  }

  push(chunk: Buffer): Buffer[] {
    this.buffer = this.buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.buffer, chunk]);
    const frames: Buffer[] = [];
    while (this.buffer.length > 0) {
      const lenRes = tryDecodeVarint(this.buffer, 0);
      if (!lenRes) break;
      if (lenRes.value > this.maxFrameBytes) {
        this.buffer = Buffer.alloc(0);
        throw new Error(`Frame length ${lenRes.value} exceeds maximum ${this.maxFrameBytes}`);
      }
      const total = lenRes.next + lenRes.value;
      if (this.buffer.length < total) break;
      frames.push(this.buffer.subarray(lenRes.next, total));
      this.buffer = this.buffer.subarray(total);
    }
    return frames;
  }
}

// Pairing protocol messages
export function encodePairingRequest(serviceName: string, clientName: string): Buffer {
  const req = Buffer.concat([pbString(1, serviceName), pbString(2, clientName)]);
  return frameMessage(Buffer.concat([pbVarint(1, 2), pbVarint(2, 200), pbBytes(10, req)]));
}

export function encodePairingOptionHex6(): Buffer {
  const encoding = Buffer.concat([pbVarint(1, 3), pbVarint(2, 6)]);
  const opt = Buffer.concat([pbBytes(1, encoding), pbVarint(3, 1)]);
  return frameMessage(Buffer.concat([pbVarint(1, 2), pbVarint(2, 200), pbBytes(20, opt)]));
}

export function encodePairingConfigurationHex6(): Buffer {
  const encoding = Buffer.concat([pbVarint(1, 3), pbVarint(2, 6)]);
  const cfg = Buffer.concat([pbBytes(1, encoding), pbVarint(2, 1)]);
  return frameMessage(Buffer.concat([pbVarint(1, 2), pbVarint(2, 200), pbBytes(30, cfg)]));
}

export function encodePairingSecret(secretDigest: Buffer): Buffer {
  const sec = pbBytes(1, secretDigest);
  return frameMessage(Buffer.concat([pbVarint(1, 2), pbVarint(2, 200), pbBytes(40, sec)]));
}

// Remote protocol messages
export function encodeRemoteConfigure(model = 'AuraTV-Studio', vendor = 'AuraTV'): Buffer {
  const deviceInfo = Buffer.concat([
    pbString(1, model),
    pbString(2, vendor),
    pbVarint(3, 1),
    pbString(4, '1.0.0'),
    pbString(5, 'com.auratv.studio'),
    pbString(6, '3.0.0'),
  ]);
  const cfg = Buffer.concat([pbVarint(1, 622), pbBytes(2, deviceInfo)]);
  return frameMessage(pbBytes(1, cfg));
}

export function encodeRemoteSetActive(): Buffer {
  return frameMessage(pbBytes(2, pbVarint(1, 622)));
}

export function encodeRemotePingResponse(val: number): Buffer {
  return frameMessage(pbBytes(9, pbVarint(1, val)));
}

export function encodeRemoteKeyInject(keyCode: number, direction = 3): Buffer {
  const inject = Buffer.concat([pbVarint(1, keyCode), pbVarint(2, direction)]);
  return frameMessage(pbBytes(10, inject));
}

export function encodeRemoteAppLink(appLink: string): Buffer {
  const startMsg = pbString(1, appLink);
  return frameMessage(pbBytes(40, startMsg));
}

// ---------------------------------------------------------------------------
// Polo Pairing Secret Digest + Alpha-Byte Verification
// ---------------------------------------------------------------------------

function extractRsaModExpBuffers(certPem: string): { modulus: Buffer; exponent: Buffer } {
  const cert = new crypto.X509Certificate(certPem);
  const jwk = cert.publicKey.export({ format: 'jwk' }) as { n?: string; e?: string };
  if (!jwk.n || !jwk.e) {
    throw new Error('Certificate public key is not RSA');
  }
  const stripLeadingZero = (b: Buffer) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    return b.subarray(i);
  };
  return {
    modulus: stripLeadingZero(Buffer.from(jwk.n, 'base64url')),
    exponent: stripLeadingZero(Buffer.from(jwk.e, 'base64url')),
  };
}

export function computePairingSecretDigest(
  clientCertPem: string,
  serverCertPem: string,
  hexCode: string,
  verifyAlphaByte = true,
): Buffer {
  const cleanHex = hexCode.trim().replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleanHex)) {
    throw new Error('Pairing code must be exactly 6 hexadecimal characters shown on the TV');
  }
  if (!serverCertPem) {
    throw new Error('Peer TV certificate missing during pairing');
  }
  const client = extractRsaModExpBuffers(clientCertPem);
  const server = extractRsaModExpBuffers(serverCertPem);
  const alphaExpected = parseInt(cleanHex.slice(0, 2), 16);
  const nonce = Buffer.from(cleanHex.slice(2), 'hex');

  const hash = crypto.createHash('sha256');
  hash.update(client.modulus);
  hash.update(client.exponent);
  hash.update(server.modulus);
  hash.update(server.exponent);
  hash.update(nonce);
  const digest = hash.digest();

  if (verifyAlphaByte && digest[0] !== alphaExpected) {
    throw new Error('Pairing code mismatch (alpha byte check failed — re-check the 6-char code on TV)');
  }
  return digest;
}

export async function generateQrSvg(text: string): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    margin: 1,
    width: 180,
    color: { dark: '#f5f5f7', light: '#00000000' },
  });
}

// ---------------------------------------------------------------------------
// Persisted Identity + Pinned Server Cert Fingerprint (MITM-Protected)
// ---------------------------------------------------------------------------

function identityFilePath(certsDir: string, host: string): string {
  const safeHost = assertPrivateLanIpv4(host).replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(certsDir, `${safeHost}.json`);
}

export async function loadOrCreateClientIdentity(certsDir: string, host: string): Promise<ClientIdentity> {
  const filePath = identityFilePath(certsDir, host);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as ClientIdentity;
  } catch {
    await fs.mkdir(certsDir, { recursive: true });
    const id = generateSelfSignedClientIdentity('AuraTV-Studio');
    await fs.writeFile(filePath, JSON.stringify(id, null, 2), { encoding: 'utf8', mode: 0o600 });
    return id;
  }
}

export async function saveClientIdentity(certsDir: string, host: string, identity: ClientIdentity): Promise<void> {
  const filePath = identityFilePath(certsDir, host);
  await fs.mkdir(certsDir, { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(identity, null, 2), { encoding: 'utf8', mode: 0o600 });
}

export interface RemoteV2Session {
  host: string;
  isConnected(): boolean;
  sendKey(keyCode: number): void;
  sendAppLink(url: string): void;
  close(): void;
}

export interface PendingPairingSession {
  host: string;
  submitCode(hexCode: string): Promise<{ pinnedServerFingerprint256: string }>;
  cancel(): void;
}

export function startRemoteV2Pairing(
  rawHost: string,
  identity: ClientIdentity,
  port = 6467,
): Promise<PendingPairingSession> {
  const host = assertPrivateLanIpv4(rawHost);
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port,
      key: identity.keyPem,
      cert: identity.certPem,
      rejectUnauthorized: false,
    });
    socket.setTimeout(15_000);

    const decoder = new LengthDelimitedFrameDecoder();
    let step = 0;
    let settledInit = false;
    let serverCertPem = '';
    let serverFingerprint256 = '';
    let resolveCode: ((v: { pinnedServerFingerprint256: string }) => void) | null = null;
    let rejectCode: ((err: Error) => void) | null = null;

    const failPending = (err: Error) => {
      if (!settledInit) {
        settledInit = true;
        reject(err);
      } else if (rejectCode) {
        const fn = rejectCode;
        resolveCode = null;
        rejectCode = null;
        fn(err);
      }
      socket.destroy();
    };

    socket.once('secureConnect', () => {
      const peer = socket.getPeerCertificate(false);
      if (!peer?.raw || !peer.fingerprint256) {
        failPending(new Error('TV did not present a valid TLS certificate during pairing'));
        return;
      }
      serverCertPem = toPem('CERTIFICATE', peer.raw);
      serverFingerprint256 = peer.fingerprint256;
      socket.write(encodePairingRequest('AuraTV', 'AuraTV-Studio'));
    });

    socket.on('data', (chunk: Buffer) => {
      try {
        for (const frame of decoder.push(chunk)) {
          const fields = decodeProtobufFields(frame);
          const status = fields.get(2);
          if (typeof status === 'number' && status !== 200) {
            failPending(new Error(`TV rejected pairing with protocol status ${status}`));
            return;
          }
          if (step === 0 && fields.has(11)) {
            step = 1;
            socket.write(encodePairingOptionHex6());
          } else if (step === 1 && fields.has(20)) {
            step = 2;
            socket.write(encodePairingConfigurationHex6());
          } else if (step === 2 && fields.has(31)) {
            step = 3;
            settledInit = true;
            socket.setTimeout(60_000); // give user 60s to read & enter TV code
            resolve({
              host,
              submitCode: (hexCode: string) =>
                new Promise((res, rej) => {
                  try {
                    const digest = computePairingSecretDigest(identity.certPem, serverCertPem, hexCode, true);
                    resolveCode = res;
                    rejectCode = rej;
                    socket.write(encodePairingSecret(digest));
                  } catch (e) {
                    rej(e as Error);
                  }
                }),
              cancel: () => failPending(new Error('Pairing cancelled')),
            });
          } else if (step === 3 && fields.has(41)) {
            const fn = resolveCode;
            resolveCode = null;
            rejectCode = null;
            socket.end();
            fn?.({ pinnedServerFingerprint256: serverFingerprint256 });
          }
        }
      } catch (err) {
        failPending(err as Error);
      }
    });

    socket.on('timeout', () => failPending(new Error('TV pairing connection timed out')));
    socket.on('close', () => failPending(new Error('TV closed pairing connection before completion')));
    socket.on('error', (err) => failPending(err));
  });
}

export function connectRemoteV2(
  rawHost: string,
  identity: ClientIdentity,
  port = 6466,
): Promise<RemoteV2Session> {
  const host = assertPrivateLanIpv4(rawHost);
  if (!identity.pinnedServerFingerprint256) {
    return Promise.reject(
      new Error('TV is not paired for Zero-ADB Remote v2 yet. Complete the 6-char pairing first so the TV certificate is pinned.'),
    );
  }
  const expectedFp = identity.pinnedServerFingerprint256;

  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port,
      key: identity.keyPem,
      cert: identity.certPem,
      rejectUnauthorized: false,
    });
    socket.setTimeout(20_000);

    const decoder = new LengthDelimitedFrameDecoder();
    let opened = false;
    let connected = false;

    socket.once('secureConnect', () => {
      const peer = socket.getPeerCertificate(false);
      if (!peer?.fingerprint256 || peer.fingerprint256 !== expectedFp) {
        socket.destroy();
        reject(new Error('TV certificate fingerprint mismatch! Refusing potential MITM connection.'));
        return;
      }
      opened = true;
      connected = true;
      socket.setTimeout(0); // pings keep session alive
      socket.write(encodeRemoteConfigure());
      socket.write(encodeRemoteSetActive());
      resolve({
        host,
        isConnected: () => connected && !socket.destroyed,
        sendKey: (keyCode: number) => {
          if (!connected || socket.destroyed) throw new Error('Remote v2 session disconnected');
          socket.write(encodeRemoteKeyInject(keyCode, 3));
        },
        sendAppLink: (url: string) => {
          if (!connected || socket.destroyed) throw new Error('Remote v2 session disconnected');
          socket.write(encodeRemoteAppLink(url));
        },
        close: () => {
          connected = false;
          socket.destroy();
        },
      });
    });

    socket.on('data', (chunk: Buffer) => {
      try {
        for (const frame of decoder.push(chunk)) {
          const fields = decodeProtobufFields(frame);
          const ping = fields.get(8);
          if (Buffer.isBuffer(ping)) {
            const pingFields = decodeProtobufFields(ping);
            const val1 = typeof pingFields.get(1) === 'number' ? (pingFields.get(1) as number) : 0;
            if (connected && !socket.destroyed) {
              socket.write(encodeRemotePingResponse(val1));
            }
          }
        }
      } catch {
        // ignore malformed incoming frame without crashing daemon
      }
    });

    socket.on('timeout', () => {
      connected = false;
      socket.destroy();
      if (!opened) reject(new Error('Remote v2 connection timed out'));
    });

    socket.on('close', () => {
      connected = false;
    });

    // Persistent error listener prevents unhandled 'error' process crashes on EPIPE/ECONNRESET
    socket.on('error', (err) => {
      connected = false;
      if (!opened) {
        opened = true;
        reject(err);
      }
    });
  });
}
