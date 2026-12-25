import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  assertPrivateLanIpv4,
  generateSelfSignedClientIdentity,
  encodePairingRequest,
  encodeRemoteKeyInject,
  encodeRemoteAppLink,
  encodeRemotePingResponse,
  computePairingSecretDigest,
  decodeLengthDelimitedFields,
  LengthDelimitedFrameDecoder,
  generateQrSvg,
} from '../src/atv-remote-v2.js';

describe('Zero-dependency Android TV Remote Protocol v2 & QR generator', () => {
  it('generates a valid RSA-2048 X.509 v3 client certificate using native node:crypto (zero node-forge)', () => {
    const id = generateSelfSignedClientIdentity('AuraTV-Studio');
    expect(id.certPem).toContain('-----BEGIN CERTIFICATE-----');
    expect(id.keyPem).toContain('-----BEGIN PRIVATE KEY-----');
    const parsed = new crypto.X509Certificate(id.certPem);
    expect(parsed.subject).toContain('AuraTV-Studio');
    expect(parsed.verify(parsed.publicKey)).toBe(true);
  });

  it('encodes valid length-delimited Protobuf v2 frames for Pairing, KeyInject, AppLink, and PingResponse', () => {
    const pairReq = encodePairingRequest('AuraTV', 'AuraTV-Studio');
    const pairFields = decodeLengthDelimitedFields(pairReq);
    expect(pairFields.get(1)).toBeDefined(); // protocol_version
    expect(pairFields.get(10)).toBeDefined(); // pairing_request submessage

    const keyFrame = encodeRemoteKeyInject(3, 3); // KEYCODE_HOME, SHORT press
    const keyFields = decodeLengthDelimitedFields(keyFrame);
    expect(keyFields.get(10)).toBeDefined(); // remote_key_inject submessage

    const linkFrame = encodeRemoteAppLink('https://youtu.be/dQw4w9WgXcQ');
    const linkFields = decodeLengthDelimitedFields(linkFrame);
    expect(linkFields.get(40)).toBeDefined(); // remote_start submessage

    const pingFrame = encodeRemotePingResponse(42);
    const pingFields = decodeLengthDelimitedFields(pingFrame);
    expect(pingFields.get(9)).toBeDefined(); // remote_ping_response submessage
  });

  it('verifies Polo alpha byte on 6-char hex pairing code and rejects mismatched alpha bytes', () => {
    const client = generateSelfSignedClientIdentity('Client');
    const server = generateSelfSignedClientIdentity('Server');
    // Compute raw digest with verifyAlphaByte=false to derive the true alpha prefix byte
    const rawDigest = computePairingSecretDigest(client.certPem, server.certPem, '00B2C3', false);
    const validHex = rawDigest[0].toString(16).padStart(2, '0').toUpperCase() + 'B2C3';
    const verified = computePairingSecretDigest(client.certPem, server.certPem, validHex, true);
    expect(verified.length).toBe(32);
    expect(verified.equals(rawDigest)).toBe(true);

    const wrongAlpha = ((rawDigest[0] ^ 0xff) & 0xff).toString(16).padStart(2, '0').toUpperCase() + 'B2C3';
    expect(() => computePairingSecretDigest(client.certPem, server.certPem, wrongAlpha, true)).toThrow(
      /alpha byte check failed/i,
    );
  });

  it('decodes fragmented and coalesced length-delimited Protobuf TCP frames cleanly', () => {
    const f1 = encodeRemoteKeyInject(3, 3);
    const f2 = encodeRemotePingResponse(99);
    const combined = Buffer.concat([f1, f2]);
    const decoder = new LengthDelimitedFrameDecoder();

    const received: Buffer[] = [];
    // Feed 1 byte at a time to simulate arbitrary TCP fragmentation
    for (let i = 0; i < combined.length; i++) {
      received.push(...decoder.push(combined.subarray(i, i + 1)));
    }
    expect(received.length).toBe(2);

    // Feed both frames coalesced in a single TCP read
    const coalesced = decoder.push(combined);
    expect(coalesced.length).toBe(2);
  });

  it('enforces RFC1918 private LAN IPv4 addresses and blocks SSRF/path-traversal hosts', () => {
    expect(assertPrivateLanIpv4('192.168.1.50')).toBe('192.168.1.50');
    expect(assertPrivateLanIpv4('10.0.0.15')).toBe('10.0.0.15');
    expect(assertPrivateLanIpv4('172.16.5.20')).toBe('172.16.5.20');
    expect(() => assertPrivateLanIpv4('8.8.8.8')).toThrow(/private RFC1918/i);
    expect(() => assertPrivateLanIpv4('127.0.0.1')).toThrow(/private RFC1918/i);
    expect(() => assertPrivateLanIpv4('../../evil')).toThrow(/private RFC1918/i);
    expect(() => assertPrivateLanIpv4('192.168.1.999')).toThrow(/octet/i);
  });

  it('generates clean offline SVG QR code with zero external URLs', async () => {
    const svg = await generateQrSvg('http://192.168.1.10:4178/#pin=123456');
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).not.toContain('http://192.168.1.10');
  });
});
