// State per nomor admin: event aktif, pilihan event, hasil pencarian terakhir, aksi tertunda.
// Hasil pencarian hanya menyimpan idPendaftaran + nama (seminimal mungkin data pribadi).
import { db } from './db.js';

const qAmbil = db.prepare('SELECT data FROM admin_state WHERE nomor = ?');
const qSimpan = db.prepare(`
  INSERT INTO admin_state (nomor, data, diperbarui) VALUES (?, ?, ?)
  ON CONFLICT(nomor) DO UPDATE SET data = excluded.data, diperbarui = excluded.diperbarui
`);

/**
 * @typedef {Object} StateAdmin
 * @property {{id:number|string,title:string}} [event]          event aktif
 * @property {Array<{id,title}>} [pilihanEvent]                  daftar bernomor menunggu dipilih
 * @property {Array<{tx:string,nama:string}>} [hasilCari]        daftar peserta terakhir (bernomor)
 * @property {Object} [tertunda]                                  edit menunggu "YA"
 */

/** @returns {StateAdmin} */
export function ambilState(nomor) {
  const baris = qAmbil.get(nomor);
  return baris ? JSON.parse(baris.data) : {};
}

/** Gabungkan perubahan ke state; kunci bernilai undefined dihapus. */
export function ubahState(nomor, tambahan) {
  const s = { ...ambilState(nomor), ...tambahan };
  for (const k of Object.keys(s)) if (s[k] === undefined) delete s[k];
  qSimpan.run(nomor, JSON.stringify(s), new Date().toISOString());
  return s;
}
