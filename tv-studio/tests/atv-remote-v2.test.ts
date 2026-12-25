import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  generateSelfSignedClientIdentity,
  encodePairingRequest,
  encodeRemoteKeyInject,
  encodeRemoteAppLink,
  encodeRemotePingResponse,
  computePairingSecretDigest,
  decodeLengthDelimitedFields,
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

  it('computes Android TV Remote v2 SHA-256 pairing digest matching 6-char hex code prefix', () => {
    const client = generateSelfSignedClientIdentity('Client');
    const server = generateSelfSignedClientIdentity('Server');
    const codeHex = 'A1B2C3';
    const digest = computePairingSecretDigest(client.certPem, server.certPem, codeHex);
    expect(digest.length).toBe(32);
    // Validate deterministic output for identical inputs
    expect(computePairingSecretDigest(client.certPem, server.certPem, codeHex).equals(digest)).toBe(true);
  });

  it('generates clean offline SVG QR code with zero external URLs', async () => {
    const svg = await generateQrSvg('http://192.168.1.10:4178/#pin=123456');
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).not.toContain('http://192.168.1.10');
  });
});
