import crypto from 'node:crypto';
import tls from 'node:tls';
import fs from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';

export interface ClientIdentity {
  certPem: string;
  keyPem: string;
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

function derUtcTime(date: Date): Buffer {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yy = pad(date.getUTCFullYear() % 100);
  const mm = pad(date.getUTCMonth() + 1);
  const dd = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mi = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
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
  serialBytes[0] &= 0x7f; // ensure positive
  if (serialBytes[0] === 0) serialBytes[0] = 1;

  const sha256WithRsaAlg = derSequence(derOid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00]));
  const cnRdn = derSet(derSequence(derOid('2.5.4.3'), derUtf8(commonName)));
  const name = derSequence(cnRdn);

  const now = new Date();
  const notBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const notAfter = new Date(now.getTime() + 10 * 365 * 24 * 60 * 60 * 1000);
  const validity = derSequence(derUtcTime(notBefore), derUtcTime(notAfter));

  const version = derTag(0xa0, derInteger(Buffer.from([0x02]))); // v3
  const tbsCert = derSequence(version, derInteger(serialBytes), sha256WithRsaAlg, name, validity, name, spkiDer);

  const signer = crypto.createSign('sha256');
  signer.update(tbsCert);
  const signature = signer.sign(privateKey);

  const certDer = derSequence(tbsCert, sha256WithRsaAlg, derBitString(signature));
  return { certPem: toPem('CERTIFICATE', certDer), keyPem };
}

// ---------------------------------------------------------------------------
// Minimal Protobuf Wire Codec (zero protobufjs dependency)
// ---------------------------------------------------------------------------

function encodeVarint(value: number): Buffer {
  let v = value >>> 0;
  const out: number[] = [];
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return Buffer.from(out);
}

function decodeVarint(buf: Buffer, offset: number): { value: number; next: number } {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: result >>> 0, next: pos };
    shift += 7;
    if (shift > 35) throw new Error('Malformed protobuf varint');
  }
  throw new Error('Unexpected EOF decoding protobuf varint');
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

export function decodeLengthDelimitedFields(framed: Buffer): Map<number, Buffer | number> {
  const { value: len, next } = decodeVarint(framed, 0);
  const body = framed.subarray(next, next + len);
  const fields = new Map<number, Buffer | number>();
  let pos = 0;
  while (pos < body.length) {
    const tag = decodeVarint(body, pos);
    pos = tag.next;
    const fieldNum = tag.value >>> 3;
    const wireType = tag.value & 0x7;
    if (wireType === 0) {
      const val = decodeVarint(body, pos);
      fields.set(fieldNum, val.value);
      pos = val.next;
    } else if (wireType === 2) {
      const l = decodeVarint(body, pos);
      pos = l.next;
      fields.set(fieldNum, body.subarray(pos, pos + l.value));
      pos += l.value;
    } else {
      break;
    }
  }
  return fields;
}

// Pairing protocol messages (pairingmessage.proto)
export function encodePairingRequest(serviceName: string, clientName: string): Buffer {
  const req = Buffer.concat([pbString(1, serviceName), pbString(2, clientName)]);
  return frameMessage(Buffer.concat([pbVarint(1, 2), pbVarint(2, 200), pbBytes(10, req)]));
}

export function encodePairingOptionHex6(): Buffer {
  const encoding = Buffer.concat([pbVarint(1, 3), pbVarint(2, 6)]); // HEXADECIMAL, 6 chars
  const opt = Buffer.concat([pbBytes(1, encoding), pbVarint(3, 1)]); // ROLE_TYPE_INPUT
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

// Remote protocol messages (remotemessage.proto)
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
  // direction: 1=START_LONG, 2=END_LONG, 3=SHORT
  const inject = Buffer.concat([pbVarint(1, keyCode), pbVarint(2, direction)]);
  return frameMessage(pbBytes(10, inject));
}

export function encodeRemoteAppLink(appLink: string): Buffer {
  const startMsg = pbString(1, appLink);
  return frameMessage(pbBytes(40, startMsg));
}

// ---------------------------------------------------------------------------
// Android TV Remote v2 Pairing Secret Digest (SHA-256 of RSA mod/exp + nonce)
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
): Buffer {
  const cleanHex = hexCode.trim().replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleanHex)) {
    throw new Error('Pairing code must be exactly 6 hexadecimal characters shown on the TV');
  }
  const client = extractRsaModExpBuffers(clientCertPem);
  const server = extractRsaModExpBuffers(serverCertPem);
  const nonce = Buffer.from(cleanHex.slice(2), 'hex'); // last 4 hex chars = 2-byte nonce

  const hash = crypto.createHash('sha256');
  hash.update(client.modulus);
  hash.update(client.exponent);
  hash.update(server.modulus);
  hash.update(server.exponent);
  hash.update(nonce);
  return hash.digest();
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
// Live mTLS Pairing & Remote Session Manager (works with ADB OFF!)
// ---------------------------------------------------------------------------

export async function loadOrCreateClientIdentity(certsDir: string, hostKey: string): Promise<ClientIdentity> {
  const safeHost = hostKey.replace(/[^A-Za-z0-9._-]/g, '_');
  const filePath = path.join(certsDir, `${safeHost}.json`);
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

export interface RemoteV2Session {
  host: string;
  connected: boolean;
  sendKey(keyCode: number): void;
  sendAppLink(url: string): void;
  close(): void;
}

export interface PendingPairingSession {
  host: string;
  submitCode(hexCode: string): Promise<void>;
  cancel(): void;
}

export function startRemoteV2Pairing(
  host: string,
  identity: ClientIdentity,
  port = 6467,
): Promise<PendingPairingSession> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port,
      key: identity.keyPem,
      cert: identity.certPem,
      rejectUnauthorized: false,
      timeout: 12_000,
    });

    let step = 0;
    let settledInit = false;
    let serverCertPem = '';
    let resolveCode: (() => void) | null = null;
    let rejectCode: ((err: Error) => void) | null = null;

    socket.once('secureConnect', () => {
      const peer = socket.getPeerCertificate(false);
      if (peer?.raw) {
        serverCertPem = toPem('CERTIFICATE', peer.raw);
      }
      socket.write(encodePairingRequest('AuraTV', 'AuraTV-Studio'));
    });

    socket.on('data', (chunk) => {
      try {
        const fields = decodeLengthDelimitedFields(chunk);
        if (step === 0 && fields.has(11)) {
          step = 1;
          socket.write(encodePairingOptionHex6());
        } else if (step === 1 && fields.has(20)) {
          step = 2;
          socket.write(encodePairingConfigurationHex6());
        } else if (step === 2 && fields.has(31)) {
          step = 3;
          settledInit = true;
          resolve({
            host,
            submitCode: (hexCode: string) =>
              new Promise<void>((res, rej) => {
                try {
                  const digest = computePairingSecretDigest(identity.certPem, serverCertPem, hexCode);
                  resolveCode = res;
                  rejectCode = rej;
                  socket.write(encodePairingSecret(digest));
                } catch (e) {
                  rej(e as Error);
                }
              }),
            cancel: () => socket.destroy(),
          });
        } else if (step === 3 && fields.has(41)) {
          resolveCode?.();
          socket.end();
        }
      } catch (err) {
        if (!settledInit) reject(err);
        else rejectCode?.(err as Error);
      }
    });

    socket.once('error', (err) => {
      if (!settledInit) reject(err);
      else rejectCode?.(err);
    });
  });
}

export function connectRemoteV2(
  host: string,
  identity: ClientIdentity,
  port = 6466,
): Promise<RemoteV2Session> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port,
      key: identity.keyPem,
      cert: identity.certPem,
      rejectUnauthorized: false,
      timeout: 10_000,
    });

    let opened = false;
    socket.once('secureConnect', () => {
      opened = true;
      socket.write(encodeRemoteConfigure());
      socket.write(encodeRemoteSetActive());
      resolve({
        host,
        connected: true,
        sendKey: (keyCode: number) => socket.write(encodeRemoteKeyInject(keyCode, 3)),
        sendAppLink: (url: string) => socket.write(encodeRemoteAppLink(url)),
        close: () => socket.destroy(),
      });
    });

    socket.on('data', (chunk) => {
      try {
        const fields = decodeLengthDelimitedFields(chunk);
        const ping = fields.get(8);
        if (Buffer.isBuffer(ping)) {
          const inner = decodeVarint(ping, 1);
          socket.write(encodeRemotePingResponse(inner.value));
        }
      } catch {
        // ignore partial framing
      }
    });

    socket.once('error', (err) => {
      if (!opened) reject(err);
    });
  });
}
