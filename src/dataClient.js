// Sumber data bot. Versi demo: data PALSU dari demo/seed.json, perubahan disimpan di data/demo.json.
// Untuk memakai data sendiri (API, database, dsb.), ganti isi file ini dan pertahankan fungsi yang diekspor.
// Kebijakan: hanya baca & ubah. Tidak ada fungsi hapus.
import fs from 'node:fs';
import path from 'node:path';
import { pastikanEventDiizinkan } from './eventDiizinkan.js';
import { BotError } from './errors.js';
import { config } from './config.js';

const FILE_SEED = path.join(config.akar, 'demo', 'seed.json');
const FILE_DATA = path.join(config.folderData, 'demo.json');

// Data profil melekat pada AKUN siswa: berubah di satu pendaftaran = berubah di semua pendaftarannya.
const FIELD_PROFIL = ['nama', 'email', 'nomor', 'sekolah', 'tglLahir', 'jenisKelamin'];
// Data yang melekat pada satu pendaftaran.
const FIELD_PENDAFTARAN = ['kelasId', 'bidang', 'studiId'];
// Yang boleh diubah lewat chat. Email sengaja tidak termasuk.
export const FIELD_BISA_DIUBAH = new Set(['nama', 'bidang', 'sekolah', 'nomor', 'kelasId', 'jenjang', 'tglLahir', 'jenisKelamin']);
export const JENIS_KELAMIN_VALID = ['Laki-laki', 'Perempuan'];
export const JENJANG_VALID = ['SD', 'SMP', 'SMA'];

const jenjangKelas = (n) => (n <= 6 ? 'SD' : n <= 9 ? 'SMP' : 'SMA');
const daftarKelas = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, nama: `Kelas ${i + 1} ${jenjangKelas(i + 1)}`, jenjang: jenjangKelas(i + 1) }));

// ---------- Penyimpanan ----------

const seed = JSON.parse(fs.readFileSync(FILE_SEED, 'utf8'));

// Satu "studi" = kombinasi event + jenjang + bidang
const daftarStudi = [];
for (const e of seed.events) {
  for (const [jenjang, daftar] of Object.entries(seed.bidangPerJenjang)) {
    for (const bidang of daftar) daftarStudi.push({ id: daftarStudi.length + 1, eventId: e.id, bidang, jenjang });
  }
}

function barisAwal() {
  return seed.pendaftaran.map(({ jenjang, ...p }) => ({
    ...seed.akun.find((a) => a.idAkun === p.idAkun),
    ...p,
    studiId: daftarStudi.find((s) => s.eventId === p.eventId && s.jenjang === jenjang && s.bidang === p.bidang).id,
  }));
}

function bacaBaris() {
  return fs.existsSync(FILE_DATA) ? JSON.parse(fs.readFileSync(FILE_DATA, 'utf8')) : barisAwal();
}

function simpanBaris(baris) {
  fs.mkdirSync(config.folderData, { recursive: true });
  const sementara = `${FILE_DATA}.tmp`;
  fs.writeFileSync(sementara, JSON.stringify(baris, null, 2));
  fs.renameSync(sementara, FILE_DATA); // tulis lalu ganti nama, supaya file tidak pernah setengah jadi
}

// ---------- Baca ----------

export async function muatOpsi() {
  return { event: seed.events, daftarStudi, daftarKelas };
}

export async function daftarEvent() {
  return seed.events;
}

/** Cari peserta di satu event berdasarkan nama atau email. q kosong = semua peserta. */
export async function cariPeserta(eventId, { q } = {}) {
  const kunci = String(q ?? '').trim().toLowerCase();
  const rows = bacaBaris()
    .filter((r) => String(r.eventId) === String(eventId))
    .filter((r) => !kunci || r.nama.toLowerCase().includes(kunci) || r.email.toLowerCase().includes(kunci))
    .map((r) => ({ ...r, kelas: daftarKelas.find((k) => k.id === r.kelasId)?.nama ?? '' }));
  return { rows, totalRows: rows.length };
}

export async function ambilPeserta(eventId, idPendaftaran) {
  const { rows } = await cariPeserta(eventId);
  const row = rows.find((r) => String(r.idPendaftaran) === String(idPendaftaran));
  if (!row) throw new BotError('TIDAK_DITEMUKAN', `Pendaftaran ${idPendaftaran} tidak ditemukan di event ${eventId}.`);
  return row;
}

// ---------- Validasi ----------

/** "0800-0000-555" / "800..." / "+62 800..." -> "62800..." */
export function normalisasiNomor(masukan) {
  let n = String(masukan).replace(/\D/g, '');
  if (n.startsWith('0')) n = '62' + n.slice(1);
  else if (n.startsWith('8')) n = '62' + n;
  if (!/^628\d{7,12}$/.test(n)) throw new BotError('VALIDASI', 'Nomor WhatsApp tidak valid. Contoh: 080000000555.');
  return n;
}

function validasiPerubahan(perubahan) {
  for (const [f, v] of Object.entries(perubahan)) {
    if (!FIELD_BISA_DIUBAH.has(f)) throw new BotError('VALIDASI', `Field "${f}" tidak bisa diubah lewat bot.`);
    if (f === 'tglLahir' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new BotError('VALIDASI', 'Format tanggal lahir harus YYYY-MM-DD.');
    if ((f === 'nama' || f === 'sekolah') && !String(v).trim()) throw new BotError('VALIDASI', `${f} tidak boleh kosong.`);
    if (f === 'jenjang' && !JENJANG_VALID.includes(v)) throw new BotError('VALIDASI', 'Jenjang harus SD, SMP, atau SMA.');
    if (f === 'jenisKelamin' && !JENIS_KELAMIN_VALID.includes(v)) throw new BotError('VALIDASI', 'Jenis kelamin harus Laki-laki atau Perempuan.');
    if (f === 'kelasId' && !daftarKelas.some((k) => String(k.id) === String(v))) throw new BotError('VALIDASI', `Kelas ${v} tidak ada.`);
  }
}

/** Pesan penolakan + daftar bidang di event, jenjang yang diminta paling atas, siap disalin ke BIDANG BENAR. */
export function pesanBidangSalah(opsi, eventId, masukan, jenjangUtama) {
  const ada = opsi.daftarStudi.filter((s) => String(s.eventId) === String(eventId));
  const urut = JENJANG_VALID.filter((j) => ada.some((s) => s.jenjang === j)).sort((a, b) => (b === jenjangUtama) - (a === jenjangUtama));
  const blok = urut.map((j) => `*${j}*\n` + ada.filter((s) => s.jenjang === j).map((s) => `- ${s.bidang} ${j}`).sort().join('\n'));
  return (
    `Bidang yang kamu input salah: "${masukan}".\n` +
    `Bidang yang tersedia di event ini:\n\n${blok.join('\n\n')}\n\n` +
    'Salin salah satu ke baris BIDANG BENAR, lalu kirim ulang formulirnya.'
  );
}

// ---------- Ubah ----------

/**
 * Ubah satu peserta: ambil data lama -> gabung perubahan -> simpan -> baca ulang untuk verifikasi.
 * pratinjau / DRY_RUN: hanya menghitung perbedaan, tidak menyimpan.
 * bedaDiharapkan: hasil pratinjau; kalau data sudah berubah sejak itu, perubahan dibatalkan.
 */
export async function ubahPeserta(eventId, idPendaftaran, perubahanMasuk, { pratinjau = false, bedaDiharapkan } = {}) {
  pastikanEventDiizinkan(eventId);
  validasiPerubahan(perubahanMasuk);
  const row = await ambilPeserta(eventId, idPendaftaran);

  const perubahan = { ...perubahanMasuk };
  if ('nomor' in perubahan) perubahan.nomor = normalisasiNomor(perubahan.nomor);
  if ('kelasId' in perubahan) perubahan.kelasId = Number(perubahan.kelasId);
  for (const f of ['nama', 'sekolah']) if (f in perubahan) perubahan[f] = String(perubahan[f]).trim();

  // Kelas, jenjang, dan bidang saling terkait lewat studiId
  if ('bidang' in perubahan || 'kelasId' in perubahan || 'jenjang' in perubahan) {
    const jenjangKelasBaru = 'kelasId' in perubahan ? jenjangKelas(perubahan.kelasId) : null;
    if (perubahan.jenjang && jenjangKelasBaru && jenjangKelasBaru !== perubahan.jenjang) {
      throw new BotError('VALIDASI', `Kelas baru (Kelas ${perubahan.kelasId}) bukan jenjang ${perubahan.jenjang}. Periksa lagi kelas atau jenjangnya.`);
    }
    const pindahLewatKelas = jenjangKelasBaru && jenjangKelasBaru !== jenjangKelas(row.kelasId) ? jenjangKelasBaru : null;
    const jenjang = perubahan.jenjang || pindahLewatKelas || daftarStudi.find((s) => s.id === row.studiId).jenjang;
    const bidang = perubahan.bidang ?? row.bidang;
    const studi = daftarStudi.find((s) => String(s.eventId) === String(eventId) && s.bidang === bidang && s.jenjang === jenjang);
    if (!studi) throw new BotError('VALIDASI', pesanBidangSalah({ daftarStudi }, eventId, `${bidang} ${jenjang}`, jenjang));
    perubahan.studiId = studi.id;
    delete perubahan.jenjang; // sudah diwujudkan lewat studiId
  }

  const beda = [...FIELD_PROFIL, ...FIELD_PENDAFTARAN]
    .filter((f) => f in perubahan && perubahan[f] !== row[f])
    .map((field) => ({ field, lama: row[field], baru: perubahan[field] }));

  if (bedaDiharapkan && JSON.stringify(bedaDiharapkan) !== JSON.stringify(beda)) {
    throw new BotError('BERUBAH', 'Data peserta berubah sejak pratinjau. Perubahan TIDAK disimpan; silakan ulangi.');
  }
  if (!beda.length || pratinjau || config.dryRun) return { terkirim: false, beda, rowSebelum: row };

  const semua = bacaBaris();
  for (const r of semua) {
    for (const { field, baru } of beda) {
      const kena = FIELD_PROFIL.includes(field) ? r.idAkun === row.idAkun : r.idPendaftaran === row.idPendaftaran;
      if (kena) r[field] = baru;
    }
  }
  simpanBaris(semua);

  const sesudah = await ambilPeserta(eventId, idPendaftaran);
  return { terkirim: true, berhasil: beda.every((b) => sesudah[b.field] === b.baru), beda, rowSebelum: row, rowSesudah: sesudah };
}
