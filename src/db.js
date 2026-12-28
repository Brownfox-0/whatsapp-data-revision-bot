// Satu file SQLite lokal (data/bot.db) untuk state admin & audit log.
// Memakai node:sqlite bawaan Node >= 22.13 (tanpa kompilasi native).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

mkdirSync(config.folderData, { recursive: true });

export const db = new DatabaseSync(path.join(config.folderData, 'bot.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS admin_state (
    nomor       TEXT PRIMARY KEY,
    data        TEXT NOT NULL,
    diperbarui  TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_log (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    waktu           TEXT NOT NULL,
    admin           TEXT NOT NULL,
    event_id        TEXT,
    id_pendaftaran  TEXT,
    status          TEXT NOT NULL,   -- terkirim | gagal | dry_run | dibatalkan | ditolak
    perubahan       TEXT,            -- JSON [{field, lama, baru}]
    pesan           TEXT
  );
`);
