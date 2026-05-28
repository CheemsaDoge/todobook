import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import {
  buildBookExportBundle,
  buildExportBundle,
  createDefaultSnapshot,
  hydrateSnapshotFromBundle,
  migrateSnapshot
} from '@todobook/core';
import type { AppSnapshot, ExportBundle, TodoBook } from '@todobook/core';

const require = createRequire(__filename);

export class SnapshotRepository {
  private readonly filePath: string;
  private db: Database | null = null;
  private sql: SqlJsStatic | null = null;
  private snapshot: AppSnapshot | null = null;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async init(): Promise<AppSnapshot> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    this.sql = await initSqlJs({
      locateFile: () => wasmPath
    });

    try {
      const bytes = await fs.readFile(this.filePath);
      this.db = new this.sql.Database(bytes);
    } catch {
      this.db = new this.sql.Database();
    }

    this.ensureSchema();
    const loaded = this.readSnapshot();
    this.snapshot = migrateSnapshot(loaded ?? createDefaultSnapshot());

    if (!loaded || JSON.stringify(this.snapshot) !== JSON.stringify(loaded)) {
      await this.persist(this.snapshot);
    }

    return this.getSnapshot();
  }

  getSnapshot(): AppSnapshot {
    if (!this.snapshot) {
      throw new Error('Repository not initialized');
    }

    return structuredClone(this.snapshot);
  }

  async replaceSnapshot(snapshot: AppSnapshot): Promise<AppSnapshot> {
    this.snapshot = migrateSnapshot(snapshot);
    await this.persist(this.snapshot);
    return this.getSnapshot();
  }

  async upsertBook(book: TodoBook): Promise<AppSnapshot> {
    const snapshot = this.getSnapshot();
    const index = snapshot.books.findIndex((candidate) => candidate.id === book.id);

    if (index >= 0) {
      snapshot.books[index] = book;
    } else {
      snapshot.books.push(book);
    }

    return this.replaceSnapshot(snapshot);
  }

  async deleteBook(bookId: string): Promise<AppSnapshot> {
    const snapshot = this.getSnapshot();
    snapshot.books = snapshot.books.filter((book) => book.id !== bookId);
    return this.replaceSnapshot(snapshot);
  }

  async exportAll(): Promise<ExportBundle> {
    return buildExportBundle(this.getSnapshot());
  }

  async exportBook(bookId: string): Promise<ExportBundle> {
    const snapshot = this.getSnapshot();
    const book = snapshot.books.find((candidate) => candidate.id === bookId);
    if (!book) {
      throw new Error(`Book ${bookId} not found`);
    }

    return buildBookExportBundle(book, snapshot);
  }

  async importBundle(bundle: ExportBundle): Promise<AppSnapshot> {
    return this.replaceSnapshot(hydrateSnapshotFromBundle(bundle));
  }

  private ensureSchema(): void {
    this.db?.run(`
      CREATE TABLE IF NOT EXISTS app_state (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }

  private readSnapshot(): AppSnapshot | null {
    const result = this.db?.exec(`SELECT payload FROM app_state WHERE id = 'singleton' LIMIT 1`);
    if (!result || result.length === 0) {
      return null;
    }

    const payload = result[0]?.values?.[0]?.[0];
    return typeof payload === 'string' ? (JSON.parse(payload) as AppSnapshot) : null;
  }

  private async persist(snapshot: AppSnapshot): Promise<void> {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    this.db.run(`DELETE FROM app_state WHERE id = 'singleton'`);
    this.db.run(`INSERT INTO app_state (id, payload, updated_at) VALUES (?, ?, ?)`, [
      'singleton',
      JSON.stringify(snapshot),
      new Date().toISOString()
    ]);

    const bytes = this.db.export();
    await fs.writeFile(this.filePath, Buffer.from(bytes));
  }
}
