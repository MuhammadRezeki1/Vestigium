import {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { promises as fs } from 'fs';
import path from 'path';
import { config } from '@fleetops/config';

export class WorkerStorage {
  private readonly s3?: S3Client;
  private readonly bucket: string;
  private readonly localDir: string;
  private ready = false;

  constructor() {
    this.bucket = config.OBJECT_STORAGE_BUCKET;
    this.localDir =
      config.OBJECT_STORAGE_LOCAL_DIR || path.resolve(process.cwd(), '../../var/object-storage');

    if (config.OBJECT_STORAGE_PROVIDER === 's3') {
      this.s3 = new S3Client({
        region: config.OBJECT_STORAGE_REGION,
        endpoint: config.OBJECT_STORAGE_ENDPOINT,
        forcePathStyle: config.OBJECT_STORAGE_FORCE_PATH_STYLE,
        credentials: {
          accessKeyId: config.OBJECT_STORAGE_ACCESS_KEY,
          secretAccessKey: config.OBJECT_STORAGE_SECRET_KEY,
        },
      });
    }
  }

  private validateKey(key: string) {
    if (!key || key.startsWith('/') || key.includes('..') || key.includes('\\')) {
      throw new Error('Invalid storage key');
    }
    return key.split('/').join(path.sep);
  }

  private async ensureBucket() {
    if (!this.s3 || this.ready) return;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
    this.ready = true;
  }

  async put(key: string, body: Buffer, contentType: string, metadata: Record<string, string> = {}) {
    if (config.OBJECT_STORAGE_PROVIDER === 'local') {
      const filePath = path.join(this.localDir, this.validateKey(key));
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, body);
      await fs.writeFile(
        `${filePath}.meta.json`,
        JSON.stringify({ contentType, size: body.length, metadata }),
        'utf8'
      );
      return;
    }

    await this.ensureBucket();
    await this.s3!.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        Metadata: metadata,

      })
    );
  }

  async get(key: string): Promise<Buffer | null> {
    if (config.OBJECT_STORAGE_PROVIDER === 'local') {
      try {
        return await fs.readFile(path.join(this.localDir, this.validateKey(key)));
      } catch {
        return null;
      }
    }

    await this.ensureBucket();
    try {
      const object = await this.s3!.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key })
      );
      const chunks: Buffer[] = [];
      for await (const chunk of object.Body as any) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    } catch {
      return null;
    }
  }
}
