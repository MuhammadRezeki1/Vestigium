import {
  Injectable,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { createReadStream } from 'fs';
import { promises as fs } from 'fs';
import path from 'path';
import { config } from '@fleetops/config';

interface StoredObjectInfo {
  ContentLength?: number;
  ContentType?: string;
  Metadata?: Record<string, string>;
}

@Injectable()
export class StorageService implements OnModuleInit {
  private s3?: S3Client;
  private readonly bucket: string;
  private readonly localDir: string;
  private bucketReady = false;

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

  async onModuleInit() {
    if (config.OBJECT_STORAGE_PROVIDER === 'local') {
      await fs.mkdir(this.localDir, { recursive: true });
      this.bucketReady = true;
      return;
    }

    try {
      await this.ensureBucket();
    } catch (err) {
      console.warn('[Storage] Bucket belum siap; upload akan mencoba ulang saat dipakai:', err);
    }
  }

  private validateKey(key: string) {
    if (!key || key.startsWith('/') || key.includes('..') || key.includes('\\')) {
      throw new Error('Invalid storage key');
    }
    return key.split('/').join(path.sep);
  }

  private localPath(key: string) {
    return path.join(this.localDir, this.validateKey(key));
  }

  private async ensureBucket() {
    if (!this.s3) return;
    if (this.bucketReady) return;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
    this.bucketReady = true;
  }

  private async ensureReady() {
    if (config.OBJECT_STORAGE_PROVIDER === 'local') return;
    try {
      await this.ensureBucket();
    } catch (err) {
      console.error('[Storage] Tidak dapat menyiapkan bucket:', err);
      throw new ServiceUnavailableException({
        code: 'STORAGE_UNAVAILABLE',
        message: 'Object storage is not available',
      });
    }
  }

  async putObject(
    key: string,
    body: Buffer,
    contentType: string,
    metadata: Record<string, string> = {}
  ): Promise<void> {
    if (config.OBJECT_STORAGE_PROVIDER === 'local') {
      const filePath = this.localPath(key);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, body);
      await fs.writeFile(
        `${filePath}.meta.json`,
        JSON.stringify({ contentType, size: body.length, metadata }),
        'utf8'
      );
      return;
    }

    await this.ensureReady();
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

  async headObject(key: string): Promise<StoredObjectInfo | null> {
    if (config.OBJECT_STORAGE_PROVIDER === 'local') {
      try {
        const filePath = this.localPath(key);
        const stat = await fs.stat(filePath);
        let meta: any = {};
        try {
          meta = JSON.parse(await fs.readFile(`${filePath}.meta.json`, 'utf8'));
        } catch {
          // metadata opsional
        }
        return {
          ContentLength: stat.size,
          ContentType: meta.contentType,
          Metadata: meta.metadata || {},
        };
      } catch {
        return null;
      }
    }

    await this.ensureReady();
    try {
      const head = await this.s3!.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key })
      );
      return {
        ContentLength: head.ContentLength,
        ContentType: head.ContentType,
        Metadata: head.Metadata,
      };
    } catch (err: any) {
      if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NotFound') {
        return null;
      }
      throw err;
    }
  }

  async getObject(key: string): Promise<{ Body: any } | null> {
    if (config.OBJECT_STORAGE_PROVIDER === 'local') {
      try {
        const filePath = this.localPath(key);
        await fs.access(filePath);
        return { Body: createReadStream(filePath) };
      } catch {
        return null;
      }
    }

    await this.ensureReady();
    try {
      const object = await this.s3!.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key })
      );
      return { Body: object.Body };
    } catch (err: any) {
      if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NoSuchKey') {
        return null;
      }
      throw err;
    }
  }

  async deleteObject(key: string): Promise<void> {
    if (config.OBJECT_STORAGE_PROVIDER === 'local') {
      const filePath = this.localPath(key);
      await fs.unlink(filePath).catch(() => undefined);
      await fs.unlink(`${filePath}.meta.json`).catch(() => undefined);
      return;
    }

    await this.ensureReady();
    await this.s3!.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
