// Audit log setiap upaya perubahan: siapa, kapan, event, peserta, field lama -> baru, hasil.
// Yang disimpan hanya field yang berubah (bukan salinan seluruh data peserta).
import { db } from './db.js';

const qTulis = db.prepare(`
  INSERT INTO audit_log (waktu, admin, event_id, id_pendaftaran, status, perubahan, pesan)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

export function catatAudit({ admin, eventId, idPendaftaran, status, beda, pesan }) {
  qTulis.run(
    new Date().toISOString(),
    String(admin),
    eventId == null ? null : String(eventId),
    idPendaftaran == null ? null : String(idPendaftaran),
    status,
    beda ? JSON.stringify(beda) : null,
    pesan ?? null,
  );
}

export function auditTerakhir(batas = 20) {
  return db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(batas);
}
