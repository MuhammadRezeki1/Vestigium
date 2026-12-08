import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { CreateVehicleSchema } from '@fleetops/contracts';
import { VehiclesService } from '../src/modules/vehicles/vehicles.service.js';

const membership = { id: '00000000-0000-4000-8000-000000000001', organizationId: '00000000-0000-4000-8000-000000000002' } as any;
const rate = { consumeRateLimit: vi.fn().mockResolvedValue({ allowed: true }) };

describe('vehicle registration boundary', () => {
  it('normalizes code and plate but rejects forged tenant/status and invalid values', () => {
    const parsed = CreateVehicleSchema.parse({ code: 'van-03', plateNumber: 'b   1234   xyz', capacityValue: 1000, capacityUnit: 'kg' });
    expect(parsed.code).toBe('VAN-03');
    expect(parsed.plateNumber).toBe('B 1234 XYZ');
    expect(CreateVehicleSchema.safeParse({ code: 'X', status: 'in_service' }).success).toBe(false);
    expect(CreateVehicleSchema.safeParse({ code: 'X', organizationId: membership.organizationId }).success).toBe(false);
    expect(CreateVehicleSchema.safeParse({ code: 'X', plateNumber: 'abc' }).success).toBe(false);
    expect(CreateVehicleSchema.safeParse({ code: 'X', initialOdometer: -1, odometerUnit: 'km' }).success).toBe(false);
    expect(CreateVehicleSchema.safeParse({ code: 'X', capacityValue: 5 }).success).toBe(false);
  });

  it('validates the pool point on the shared API contract', () => {
    const valid = CreateVehicleSchema.parse({ code: 'VAN-03', poolLocation: 'Pool DEMO Jakarta', poolLatitude: -6.2088, poolLongitude: 106.8456 });
    expect(valid.poolLatitude).toBe(-6.2088);
    expect(valid.poolLongitude).toBe(106.8456);
    for (const invalid of [
      { poolLocation: 'Pool DEMO', poolLatitude: -6.2 },
      { poolLocation: 'Pool DEMO', poolLatitude: -91, poolLongitude: 106 },
      { poolLocation: 'Pool DEMO', poolLatitude: -6, poolLongitude: 181 },
      { poolLatitude: -6, poolLongitude: 106 },
    ]) expect(CreateVehicleSchema.safeParse({ code: 'VAN-03', ...invalid }).success).toBe(false);
  });

  it('decodes and re-encodes an image without source metadata', async () => {
    const source = await sharp({ create: { width: 24, height: 24, channels: 3, background: '#ff8800' } })
      .jpeg().withExif({ IFD0: { Copyright: 'DEMO' } }).toBuffer();
    const service = new VehiclesService({} as any, {} as any, rate as any);
    const [photo] = await (service as any).prepare([{ buffer: source, mimetype: 'image/jpeg', size: source.length }], ['front']);
    const metadata = await sharp(photo.bytes).metadata();
    expect(metadata.format).toBe('webp');
    expect(metadata.exif).toBeUndefined();
    expect(photo.angle).toBe('front');
  });

  it('rejects fake, corrupt, forbidden and oversized files on the server', async () => {
    const service = new VehiclesService({} as any, {} as any, rate as any);
    const prepare = (buffer: Buffer, mimetype: string) => (service as any).prepare([{ buffer, mimetype, size: buffer.length }], ['front']);
    await expect(prepare(Buffer.from('not an image'), 'image/jpeg')).rejects.toMatchObject({ response: { code: 'INVALID_PHOTO' } });
    await expect(prepare(Buffer.from([0xff,0xd8,0xff,1,2,3]), 'image/jpeg')).rejects.toMatchObject({ response: { code: 'INVALID_PHOTO' } });
    await expect(prepare(Buffer.from('<svg></svg>'), 'image/svg+xml')).rejects.toMatchObject({ response: { code: 'INVALID_PHOTO' } });
    await expect(prepare(Buffer.alloc(5 * 1024 * 1024 + 1), 'image/png')).rejects.toMatchObject({ response: { code: 'INVALID_PHOTO' } });
    const frames = Buffer.concat([Buffer.alloc(2 * 2 * 4, 255), Buffer.alloc(2 * 2 * 4, 0)]);
    const gif = await sharp(frames, { raw: { width: 2, height: 4, channels: 4, pageHeight: 2 } }).gif({ delay: [100, 100] }).toBuffer();
    const animatedWebp = await sharp(gif, { animated: true }).webp().toBuffer();
    expect((await sharp(animatedWebp).metadata()).pages).toBe(2);
    await expect(prepare(animatedWebp, 'image/webp')).rejects.toMatchObject({ response: { code: 'INVALID_PHOTO' } });
  });

  it('translates the database unique constraint into a specific conflict', async () => {
    const db = { withTransaction: vi.fn().mockRejectedValue({ code: '23505', constraint: 'vehicles_org_code_uq' }) };
    const service = new VehiclesService(db as any, { deleteObject: vi.fn() } as any, rate as any);
    await expect(service.create(membership, CreateVehicleSchema.parse({ code: 'VAN-03' }), [], [], null))
      .rejects.toMatchObject({ response: { code: 'DUPLICATE_VEHICLE_CODE' } });
  });

  it('removes a stored photo if the vehicle transaction fails afterward', async () => {
    const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ff8800' } }).png().toBuffer();
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: membership.organizationId }] })
      .mockResolvedValueOnce({ rows: [{ bytes: '0' }] })
      .mockResolvedValueOnce({ rows: [{ id: '00000000-0000-4000-8000-000000000003' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockRejectedValueOnce(new Error('photo metadata insert failed'));
    const storage = { putObject: vi.fn().mockResolvedValue(undefined), deleteObject: vi.fn().mockResolvedValue(undefined) };
    const db = { withTransaction: (callback: any) => callback({ query }) };
    const service = new VehiclesService(db as any, storage as any, rate as any);
    await expect(service.create(membership, CreateVehicleSchema.parse({ code: 'VAN-03' }),
      [{ buffer: bytes, mimetype: 'image/png', size: bytes.length }], ['front'], 0))
      .rejects.toThrow('photo metadata insert failed');
    expect(storage.putObject).toHaveBeenCalledTimes(1);
    expect(storage.deleteObject).toHaveBeenCalledWith(storage.putObject.mock.calls[0][0]);
  });
});
