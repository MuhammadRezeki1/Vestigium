import { Injectable } from '@nestjs/common';
import { pool, query, withTransaction } from '@fleetops/db';
import type pg from 'pg';

@Injectable()
export class DatabaseService {
  get pool(): pg.Pool {
    return pool;
  }

  async query<T extends pg.QueryResultRow = any>(
    text: string,
    params?: any[]
  ): Promise<pg.QueryResult<T>> {
    return query<T>(text, params);
  }

  async withTransaction<T>(
    callback: (client: pg.PoolClient) => Promise<T>
  ): Promise<T> {
    return withTransaction<T>(callback);
  }
}

