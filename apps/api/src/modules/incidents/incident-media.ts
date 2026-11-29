export type IncidentMediaType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'video/mp4'
  | 'video/webm';

const SIGNATURES: Record<IncidentMediaType, (bytes: Buffer) => boolean> = {
  'image/jpeg': (bytes) => bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  'image/png': (bytes) => bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (bytes) => bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
  'video/mp4': (bytes) => bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp',
  'video/webm': (bytes) => bytes.length >= 8 &&
    bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) &&
    bytes.subarray(4, Math.min(bytes.length, 4096)).includes(Buffer.from('webm')),
};

export function incidentMediaMatchesMime(bytes: Buffer, mimeType: string): mimeType is IncidentMediaType {
  const check = SIGNATURES[mimeType as IncidentMediaType];
  return Boolean(check && check(bytes));
}

export function incidentMediaExtension(mimeType: IncidentMediaType): string {
  switch (mimeType) {
    case 'image/jpeg': return 'jpg';
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    case 'video/mp4': return 'mp4';
    case 'video/webm': return 'webm';
  }
}
