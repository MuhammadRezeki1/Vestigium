import { describe, expect, it } from 'vitest';
import { incidentMediaMatchesMime } from '../src/modules/incidents/incident-media.js';

describe('incident media signature validation', () => {
  it('accepts supported image and video file signatures', () => {
    expect(incidentMediaMatchesMime(Buffer.from([0xff, 0xd8, 0xff, 0x00]), 'image/jpeg')).toBe(true);
    expect(incidentMediaMatchesMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png')).toBe(true);
    expect(incidentMediaMatchesMime(Buffer.from('RIFF0000WEBP'), 'image/webp')).toBe(true);
    expect(incidentMediaMatchesMime(Buffer.from('0000ftypisom'), 'video/mp4')).toBe(true);
    expect(incidentMediaMatchesMime(Buffer.concat([
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
      Buffer.from('webm'),
    ]), 'video/webm')).toBe(true);
  });

  it('rejects scriptable, unsupported and mismatched content', () => {
    expect(incidentMediaMatchesMime(Buffer.from('<svg><script>alert(1)</script></svg>'), 'image/svg+xml')).toBe(false);
    expect(incidentMediaMatchesMime(Buffer.from('<script>alert(1)</script>'), 'image/jpeg')).toBe(false);
    expect(incidentMediaMatchesMime(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), 'video/webm')).toBe(false);
    expect(incidentMediaMatchesMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/jpeg')).toBe(false);
  });
});
