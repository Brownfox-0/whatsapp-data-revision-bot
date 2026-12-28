// Parser & penangan perintah WhatsApp. Kebijakan: hanya baca & ubah. TIDAK ADA penghapusan.
import { daftarEvent, cariPeserta, ubahPeserta, muatOpsi, pesanBidangSalah } from './dataClient.js';
import { BotError } from './errors.js';
import { idEventDiizinkan } from './eventDiizinkan.js';
import { cocokkanEvent } from './eventMatcher.js';
import { ambilState, ubahState } from './state.js';
import { catatAudit } from './auditLog.js';
import { config } from './config.js';

const BATAS_KONFIRMASI_MS = 5 * 60 * 1000;
const MAKS_HASIL_CARI = 20;
const MAKS_PILIHAN_EVENT = 10;

// Menu /bantuan: admin mengirim salah satu baris, bot membalas template formulirnya.
const MENU_GANTI = [
  ['GANTI NAMA', 'nama'],
  ['GANTI NO WA', 'nomor'],
  ['GANTI SEKOLAH', 'sekolah'],
  ['GANTI KELAS', 'kelasId'],
  ['GANTI JENJANG', 'jenjang'],
  ['GANTI BIDANG', 'bidang'],
  ['GANTI TANGGAL LAHIR', 'tglLahir'],
  ['GANTI JENIS KELAMIN', 'jenisKelamin'],
];

const BANTUAN = `*Bot Revisi Data Peserta*
Kirim salah satu pesan di bawah ini, nanti bot membalas template untuk diisi:

${MENU_GANTI.map(([m]) => m).join('\n')}

Perintah lain: ketik /perintah
Bot tidak melayani penghapusan data.`;

const DAFTAR_PERINTAH = `*Daftar perintah*

/event <kata kunci>: pilih event (hanya event yang diizinkan)
   contoh: /event dso sumsel 2027
/edit <no> <field> <nilai>, <field> <nilai>
   (nomor dari daftar yang ditampilkan bot, misalnya saat ada 2 siswa bernama sama)
   field: nama, sekolah, nomor, kelas, jenjang, bidang, tgl lahir, jenis kelamin
   contoh: /edit 1 kelas 9, sekolah SMPN 3 Palembang
*YA*: simpan perubahan yang menunggu konfirmasi
/batal: batalkan perubahan yang menunggu
/bantuan atau /start: menu GANTI ...`;

/**
 * Template formulir per field. Elemen pertama = petunjuk, kedua = template polos
 * (dikirim sebagai pesan terpisah supaya mudah disalin).
 */
const TEMPLATE_GANTI = {
  nama: ['Salin pesan berikut, isi, lalu kirim:', 'ganti nama\nNAMA SALAH : \nNAMA BENAR : \nEVENT : '],
  nomor: ['Salin pesan berikut, isi, lalu kirim. Nomor boleh 08… atau 62….', 'ganti no wa\nNAMA : \nNO WA BENAR : \nEVENT : '],
  sekolah: ['Salin pesan berikut, isi, lalu kirim:', 'ganti sekolah\nNAMA : \nSEKOLAH BENAR : \nEVENT : '],
  kelasId: ['Salin pesan berikut, isi, lalu kirim. Kelas cukup angka, misalnya 9.', 'ganti kelas\nNAMA : \nKELAS BENAR : \nEVENT : '],
  jenjang: [
    'Salin pesan berikut, isi, lalu kirim. Jenjang: SD, SMP, atau SMA. BIDANG diisi bidang yang jenjangnya diganti (wajib kalau siswa punya lebih dari satu bidang).',
    'ganti jenjang\nNAMA : \nBIDANG : \nJENJANG BENAR : \nEVENT : ',
  ],
  bidang: [
    'Salin pesan berikut, isi, lalu kirim. Boleh sertakan jenjang, misalnya MATEMATIKA SMP.',
    'ganti bidang\nNAMA : \nBIDANG SALAH : \nBIDANG BENAR : \nEVENT : ',
  ],
  tglLahir: ['Salin pesan berikut, isi, lalu kirim. Contoh tanggal: 29-12-2010.', 'ganti tanggal lahir\nNAMA : \nTANGGAL LAHIR BENAR : \nEVENT : '],
  jenisKelamin: ['Salin pesan berikut, isi, lalu kirim. Isi: Laki-laki atau Perempuan.', 'ganti jenis kelamin\nNAMA : \nJENIS KELAMIN BENAR : \nEVENT : '],
};

// Email sengaja tidak bisa diubah. Alias "email" tetap dikenali supaya penolakannya jelas.
const TOLAK_EMAIL = 'Ganti email tidak tersedia lewat bot. Untuk mengubah email peserta, gunakan web admin.';

const PERINTAH_HAPUS = new Set(['hapus', 'delete', 'del', 'remove', 'hapuspeserta', 'keluarkan']);

// ---------- Format tampilan ----------

function samarkanEmail(e) {
  const [lokal, domain] = String(e || '').split('@');
  if (!domain) return e ? '***' : '-';
  return `${lokal.slice(0, 3)}***@${domain}`;
}
function samarkanNomor(n) {
  const s = String(n || '');
  return s.length > 7 ? `${s.slice(0, 4)}****${s.slice(-3)}` : s ? '***' : '-';
}

const LABEL = {
  nama: 'Nama', sekolah: 'Sekolah', email: 'Email', nomor: 'Nomor WA', kelasId: 'Kelas',
  bidang: 'Bidang', tglLahir: 'Tanggal lahir', studiId: 'Jenjang', jenisKelamin: 'Jenis kelamin',
};

function tampilkanNilai(field, nilai, opsi, { samarkan = false } = {}) {
  if (nilai === '' || nilai == null) return '(kosong)';
  if (field === 'kelasId') return opsi.daftarKelas.find((k) => String(k.id) === String(nilai))?.nama?.trim() ?? nilai;
  if (field === 'studiId') {
    const s = opsi.daftarStudi.find((x) => String(x.id) === String(nilai));
    return s ? s.jenjang : nilai;
  }
  if (samarkan && field === 'nomor') return samarkanNomor(nilai);
  return nilai;
}

function tampilkanBeda(beda, opsi) {
  return beda
    .map((b) => [b, tampilkanNilai(b.field, b.lama, opsi, { samarkan: true }), tampilkanNilai(b.field, b.baru, opsi)])
    // studiId bisa berganti ID walau tampilannya sama (ikut bidang); jangan tampilkan "SMA → SMA"
    .filter(([b, lama, baru]) => !(b.field === 'studiId' && lama === baru))
    .map(([b, lama, baru]) => `• ${LABEL[b.field] || b.field}: ${lama} → *${baru}*`)
    .join('\n');
}

/**
 * Baris-baris milik SATU akun (idAkun sama). Kalau berisi lebih dari satu nama siswa
 * (beda huruf besar/kecil & spasi dianggap sama), kembalikan daftar namanya; kalau tidak, null.
 */
export function namaSiswaBerbeda(barisAkun) {
  const perKunci = new Map();
  for (const r of barisAkun) {
    const nama = String(r.nama || '').trim().replace(/\s+/g, ' ');
    if (nama && !perKunci.has(nama.toLowerCase())) perKunci.set(nama.toLowerCase(), nama);
  }
  return perKunci.size > 1 ? [...perKunci.values()] : null;
}

// Satu siswa bisa punya beberapa baris (satu per bidang); sebutkan baris mana yang dimaksud
const identitas = (r) => `*${r.nama}* (${r.bidang || '-'}, ${r.kelas?.trim() || 'kelas kosong'})`;

// ---------- Parser nilai /edit ----------

const normTeks = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// Urut dari alias terpanjang supaya "nama sekolah" tidak tertangkap sebagai "nama"
const ALIAS_FIELD = [
  ['nama sekolah', 'sekolah'], ['asal sekolah', 'sekolah'], ['sekolah', 'sekolah'],
  ['nomor whatsapp', 'nomor'], ['nomor wa', 'nomor'], ['nomor hp', 'nomor'], ['no. wa', 'nomor'], ['no wa', 'nomor'],
  ['no hp', 'nomor'], ['whatsapp', 'nomor'], ['nomor', 'nomor'], ['wa', 'nomor'], ['hp', 'nomor'],
  ['tanggal lahir', 'tglLahir'], ['tgl. lahir', 'tglLahir'], ['tgl lahir', 'tglLahir'], ['lahir', 'tglLahir'],
  ['e-mail', 'email'], ['email', 'email'],
  ['bidang', 'bidang'], ['mapel', 'bidang'],
  ['jenis kelamin', 'jenisKelamin'], ['kelamin', 'jenisKelamin'], ['gender', 'jenisKelamin'], ['jk', 'jenisKelamin'],
  ['jenjang', 'jenjang'], ['kelas', 'kelasId'], ['nama', 'nama'],
].sort((a, b) => b[0].length - a[0].length);

const BULAN = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, maret: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6,
  jul: 7, juli: 7, agu: 8, agt: 8, agus: 8, agustus: 8, sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, nov: 11, november: 11, des: 12, desember: 12,
};

function parseTanggal(teks) {
  const t = teks.trim().toLowerCase();
  let y, m, d;
  let x;
  if ((x = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) [, y, m, d] = x;
  else if ((x = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [, d, m, y] = x;
  else if ((x = t.match(/^(\d{1,2})\s+([a-z.]+)\s+(\d{4})$/)) && BULAN[x[2].replace('.', '')]) {
    [d, y] = [x[1], x[3]];
    m = BULAN[x[2].replace('.', '')];
  } else throw new BotError('VALIDASI', `Tanggal "${teks}" tidak dikenali. Contoh: 29/12/2010 atau 29 Desember 2010.`);
  const tgl = new Date(Date.UTC(+y, +m - 1, +d));
  if (tgl.getUTCFullYear() !== +y || tgl.getUTCMonth() !== +m - 1 || tgl.getUTCDate() !== +d) {
    throw new BotError('VALIDASI', `Tanggal "${teks}" tidak valid.`);
  }
  if (+y < 1940 || tgl > new Date()) throw new BotError('VALIDASI', `Tahun lahir "${y}" tidak masuk akal.`);
  return tgl.toISOString().slice(0, 10);
}

function parseKelas(teks, opsi) {
  const t = teks.toLowerCase();
  const angka = t.match(/\d{1,2}/)?.[0];
  if (!angka) throw new BotError('VALIDASI', `Kelas "${teks}" tidak dikenali. Contoh: kelas 9`);
  // Hanya kelas siswa.
  const k = opsi.daftarKelas.find((x) => ['SD', 'SMP', 'SMA'].includes(x.jenjang) && new RegExp(`^Kelas ${Number(angka)}\\b`).test(x.nama.trim()));
  if (!k) throw new BotError('VALIDASI', `Kelas ${angka} tidak ada. Pilih kelas 1–12.`);
  return String(k.id);
}

function parseJenjang(teks) {
  const t = teks.toLowerCase().replace(/[^a-z]/g, ' ').trim().split(/\s+/)[0];
  const peta = { sd: 'SD', mi: 'SD', smp: 'SMP', mts: 'SMP', sma: 'SMA', ma: 'SMA', smk: 'SMA' };
  if (!peta[t]) throw new BotError('VALIDASI', `Jenjang "${teks}" tidak dikenali. Pilih SD, SMP, atau SMA.`);
  return peta[t];
}

/** Jenjang sebuah baris menurut studinya (bukan menurut kelasnya). */
const jenjangBaris = (r, opsi) => opsi.daftarStudi.find((s) => String(s.id) === String(r.studiId))?.jenjang ?? null;
const bidangDenganJenjang = (r, opsi) => `${r.bidang || '-'}${jenjangBaris(r, opsi) ? ` (${jenjangBaris(r, opsi)})` : ''}`;

/**
 * "Matematika SMP" -> { bidang: "Matematika", jenjang: "SMP" }. Bidang dan jenjang adalah
 * dua data terpisah, tapi admin sering menulisnya sekaligus.
 */
function bacaBidang(teks, opsi, eventId) {
  const ada = opsi.daftarStudi.filter((s) => String(s.eventId) === String(eventId));
  const persis = ada.find((s) => normTeks(s.bidang) === normTeks(teks));
  if (persis) return { bidang: persis.bidang, jenjang: null };
  const m = normTeks(teks).match(/^(.*\S)\s+(sd|mi|smp|mts|sma|ma|smk)$/);
  if (m) return { bidang: parseBidang(m[1], opsi, eventId), jenjang: parseJenjang(m[2]) };
  return { bidang: parseBidang(teks, opsi, eventId), jenjang: null };
}

function parseBidang(teks, opsi, eventId) {
  const ada = [...new Set(opsi.daftarStudi.filter((s) => String(s.eventId) === String(eventId)).map((s) => s.bidang))];
  const t = teks.trim().toLowerCase();
  const persis = ada.find((b) => b.toLowerCase() === t);
  if (persis) return persis;
  const mengandung = ada.filter((b) => b.toLowerCase().includes(t));
  if (mengandung.length === 1) return mengandung[0];
  return teks.trim(); // biar ditolak dengan daftar bidang yang tersedia
}

/** Ubah teks admin menjadi nilai field form (kelas -> kelasId, tanggal -> YYYY-MM-DD, dst). */
function parseJenisKelamin(teks) {
  const s = normTeks(teks).replace(/[-_.]/g, ' ');
  if (/^(l|lk|laki|laki laki|pria|cowok|cowo|male)$/.test(s)) return 'Laki-laki';
  if (/^(p|pr|perempuan|wanita|cewek|cewe|female)$/.test(s)) return 'Perempuan';
  throw new BotError('VALIDASI', `Jenis kelamin "${teks}" tidak dikenali. Isi: Laki-laki atau Perempuan.`);
}

function ubahNilai(field, nilai, opsi, eventId) {
  if (field === 'jenisKelamin') return parseJenisKelamin(nilai);
  if (field === 'kelasId') return parseKelas(nilai, opsi);
  if (field === 'jenjang') return parseJenjang(nilai);
  if (field === 'tglLahir') return parseTanggal(nilai);
  if (field === 'bidang') return parseBidang(nilai, opsi, eventId);
  return nilai.trim();
}

/** Masukkan bidang ke perubahan; kalau tertulis dengan jenjang ("Bahasa Inggris SMP"), jenjangnya ikut. */
function pasangBidang(perubahan, nilai, opsi, eventId) {
  const { bidang, jenjang } = bacaBidang(nilai, opsi, eventId);
  // Bidang tujuan harus ada di event ini (dan, kalau jenjang ditulis, ada untuk jenjang itu)
  const ada = opsi.daftarStudi.filter((s) => String(s.eventId) === String(eventId));
  if (!ada.some((s) => s.bidang === bidang && (!jenjang || s.jenjang === jenjang))) {
    throw new BotError('VALIDASI', pesanBidangSalah(opsi, eventId, nilai.trim(), jenjang));
  }
  perubahan.bidang = bidang;
  if (jenjang) {
    if (perubahan.jenjang && perubahan.jenjang !== jenjang) {
      throw new BotError('VALIDASI', `Jenjang di bidang (${jenjang}) berbeda dengan jenjang yang ditulis (${perubahan.jenjang}).`);
    }
    perubahan.jenjang = jenjang;
  }
}

export function parsePerubahan(teks, opsi, eventId) {
  const perubahan = {};
  for (const bagianAsli of teks.split(',').map((s) => s.trim()).filter(Boolean)) {
    // Toleransi gaya bahasa: "ganti nama ...", "ubah sekolah ..."
    const bagian = bagianAsli.replace(/^(ganti|ubah|ubahkan|set)\s+/i, '');
    const kecil = bagian.toLowerCase();
    const alias = ALIAS_FIELD.find(([a]) => kecil.startsWith(a + ' ') || kecil.startsWith(a + ':'));
    if (!alias) throw new BotError('VALIDASI', `Tidak paham "${bagian}". Field yang bisa diubah: nama, sekolah, nomor, kelas, jenjang, bidang, tgl lahir.`);
    const [namaAlias, field] = alias;
    if (field === 'email') throw new BotError('DILARANG', TOLAK_EMAIL);
    let nilai = bagian.slice(namaAlias.length).replace(/^\s*:?\s*/, '').trim();
    // "Budi menjadi Budi Santoso" / "Budi -> Budi S" => ambil nilai sesudahnya
    const pola = nilai.match(/^(?:dari\s+)?.*?\s+(?:menjadi|jadi|->|→|=>)\s+(.+)$/i) || nilai.match(/^(?:menjadi|jadi)\s+(.+)$/i);
    if (pola) nilai = pola[1].trim();
    if (!nilai) throw new BotError('VALIDASI', `Nilai untuk "${namaAlias}" kosong.`);
    if (field in perubahan && !(field === 'jenjang' && 'bidang' in perubahan)) {
      throw new BotError('VALIDASI', `Field "${namaAlias}" disebut dua kali.`);
    }

    if (field === 'bidang') pasangBidang(perubahan, nilai, opsi, eventId);
    else if (field === 'jenjang' && perubahan.jenjang && perubahan.jenjang !== parseJenjang(nilai)) {
      throw new BotError('VALIDASI', `Jenjang di bidang (${perubahan.jenjang}) berbeda dengan jenjang yang ditulis (${parseJenjang(nilai)}).`);
    } else perubahan[field] = ubahNilai(field, nilai, opsi, eventId);
  }
  if (Object.keys(perubahan).length === 0) throw new BotError('VALIDASI', 'Tidak ada perubahan. Contoh: /edit 1 kelas 9, sekolah SMPN 3 Palembang');
  return perubahan;
}

// ---------- Penangan perintah ----------

async function pilihEvent(admin, e) {
  const { totalRows } = await cariPeserta(e.id);
  ubahState(admin, { event: { id: e.id, title: e.title }, pilihanEvent: undefined, hasilCari: undefined, tertunda: undefined });
  return `✅ Event aktif:\n*${e.title}*\n(${totalRows} peserta)\n\nKirim /bantuan untuk menu GANTI.`;
}

/**
 * Cocokkan teks ke SEMUA event dulu (supaya "DSO Kalimantan Utara" tidak jatuh ke event lain yang kebetulan
 * diizinkan), baru cek izinnya. Hasil: { terbaik } atau { daftar } untuk dipilih admin.
 */
async function cariEventDiizinkan(teks) {
  const izin = idEventDiizinkan();
  if (!izin.size) throw new BotError('DILARANG', 'Belum ada event yang boleh diubah lewat bot. Hubungi pengelola bot.');
  const semua = await daftarEvent();
  const boleh = (e) => izin.has(String(Number(e.id)));
  const { cocok, terbaik } = cocokkanEvent(teks, semua);
  if (terbaik) {
    if (boleh(terbaik)) return { terbaik, daftar: [] };
    throw new BotError('DILARANG', `Event *${terbaik.title}* tidak termasuk event yang boleh diubah lewat bot. Hubungi pengelola bot kalau event ini perlu ditambahkan.`);
  }
  if (cocok.length) {
    const ok = cocok.filter(boleh);
    if (!ok.length) throw new BotError('DILARANG', `Event "${teks}" tidak termasuk event yang boleh diubah lewat bot.`);
    return { terbaik: null, daftar: ok.slice(0, MAKS_PILIHAN_EVENT) }; // tetap minta dipilih walau tinggal 1 (teks admin ambigu)
  }
  const { mirip } = cocokkanEvent(teks, semua.filter(boleh));
  return { terbaik: null, daftar: mirip, mirip: true };
}

async function cmdEvent(admin, arg, state) {
  if (!arg) {
    return state.event ? `Event aktif: *${state.event.title}*\nGanti dengan /event <kata kunci>` : 'Belum ada event aktif. Contoh: /event dso sumsel';
  }
  if (/^\d+$/.test(arg) && state.pilihanEvent?.length) return cmdPilihNomor(admin, arg, state);

  const { terbaik, daftar, mirip } = await cariEventDiizinkan(arg);
  if (terbaik) return pilihEvent(admin, terbaik);
  if (!daftar.length) return `Event "${arg}" tidak ditemukan di daftar event yang diizinkan. Coba tulis lebih lengkap, misalnya: /event dso sumsel 2027`;
  ubahState(admin, { pilihanEvent: daftar });
  return `${mirip ? 'Tidak ada yang persis cocok. Mungkin maksudnya' : 'Pilih event'}:\n${daftar.map((e, i) => `${i + 1}. ${e.title}`).join('\n')}\n\nBalas dengan nomornya.`;
}

async function cmdPilihNomor(admin, arg, state) {
  const i = Number(arg) - 1;
  const e = state.pilihanEvent?.[i];
  if (!e) return `Nomor ${arg} tidak ada di daftar.`;
  // Formulir menunggu event dipilih: aktifkan event lalu lanjutkan formulirnya
  if (state.formulirTertunda) {
    const f = state.formulirTertunda;
    const baru = ubahState(admin, { event: { id: e.id, title: e.title }, pilihanEvent: undefined, formulirTertunda: undefined, hasilCari: undefined, tertunda: undefined });
    return cmdFormulir(admin, f, baru);
  }
  return pilihEvent(admin, e);
}

function butuhEvent(state) {
  if (!state.event) throw new BotError('VALIDASI', 'Pilih event dulu. Contoh: /event dso sumsel');
}

// Pencarian data sengaja tidak tersedia: bot hanya untuk mengubah data.
const TOLAK_CARI = '🚫 Fitur cari dan lihat data peserta tidak tersedia. Bot hanya untuk mengubah data: kirim /bantuan untuk menu GANTI.';

function pesertaDariNomor(state, no) {
  butuhEvent(state);
  if (!state.hasilCari?.length) {
    throw new BotError(
      'VALIDASI',
      `Nomor urut hanya bisa dipakai setelah bot menampilkan daftar peserta.\nUntuk mengubah data, kirim /bantuan lalu pilih menu GANTI.`,
    );
  }
  const p = state.hasilCari[Number(no) - 1];
  if (!p) throw new BotError('VALIDASI', `Nomor ${no} tidak ada di daftar terakhir (1–${state.hasilCari.length}).`);
  return p;
}

async function cmdEdit(admin, arg, state) {
  const m = arg.match(/^(\d+)\s+([\s\S]+)$/);
  if (!m) return 'Format: /edit <no> <field> <nilai>, <field> <nilai>\nContoh: /edit 1 kelas 9, sekolah SMPN 3 Palembang';
  const p = pesertaDariNomor(state, m[1]);
  const opsi = await muatOpsi();
  const perubahan = parsePerubahan(m[2], opsi, state.event.id);
  return siapkanEdit(admin, state, p, perubahan, opsi);
}

/**
 * Pratinjau + semua pengaman, lalu simpan sebagai "tertunda" menunggu YA.
 * Dipakai oleh /edit dan format formulir. p = { tx, nama }.
 */
async function siapkanEdit(admin, state, p, perubahan, opsi) {
  const h = await ubahPeserta(state.event.id, p.tx, perubahan, { pratinjau: true });
  if (!h.beda.length) return `Tidak ada perubahan: data *${p.nama}* sudah sama.`;

  const label = identitas(h.rowSebelum);

  // Data profil tersimpan per AKUN siswa, bukan per baris: mengubahnya di satu baris mengubah
  // semua pendaftaran siswa itu, termasuk di event lain. Bidang & kelas tetap per baris.
  const FIELD_PROFIL = ['nama', 'sekolah', 'nomor', 'tglLahir', 'jenisKelamin'];
  const ubahProfil = h.beda.some((b) => FIELD_PROFIL.includes(b.field));
  // Bidang + jenjang diwujudkan lewat studiId; perubahan studiId = pindah bidang/jenjang
  const ubahStudi = h.beda.find((b) => b.field === 'studiId');
  let sejenis = [];
  if (ubahProfil || ubahStudi) {
    const q = h.rowSebelum.email || h.rowSebelum.nama;
    sejenis = (await cariPeserta(state.event.id, { q })).rows.filter((r) => String(r.idAkun) === String(h.rowSebelum.idAkun));
  }
  // Cegah siswa terdaftar dua kali di bidang + jenjang yang sama pada event yang sama
  if (ubahStudi) {
    const ganda = sejenis.find((r) => String(r.idPendaftaran) !== String(p.tx) && String(r.studiId) === String(ubahStudi.baru));
    if (ganda) {
      throw new BotError(
        'VALIDASI',
        `${h.rowSebelum.nama} sudah terdaftar di bidang ${bidangDenganJenjang(ganda, opsi)} pada event ini. Perubahan dibatalkan supaya tidak dobel.`,
      );
    }
  }
  // Aturan: kalau satu akun berisi beberapa nama siswa berbeda,
  // edit data profil DITOLAK (profil tersimpan per akun, jadi siswa lain bisa ikut tertimpa).
  // Edit bidang tetap boleh karena bidang tersimpan per baris.
  if (ubahProfil) {
    const namaDiAkun = namaSiswaBerbeda(sejenis);
    if (namaDiAkun) {
      catatAudit({ admin, eventId: state.event.id, idPendaftaran: p.tx, status: 'ditolak', beda: h.beda, pesan: `akun berisi ${namaDiAkun.length} nama siswa` });
      throw new BotError(
        'VALIDASI',
        `Akun peserta ini berisi ${namaDiAkun.length} nama siswa berbeda:\n${namaDiAkun.slice(0, 5).map((n, i) => `${i + 1}. ${n}`).join('\n')}${namaDiAkun.length > 5 ? '\n…' : ''}\n\n` +
          'Nama, sekolah, nomor, dan tgl lahir di akun seperti ini tersimpan bersama, sehingga siswa lain bisa ikut berubah. ' +
          'Perubahan dibatalkan. Silakan ubah lewat web admin. (Ganti *bidang* tetap bisa lewat bot.)',
      );
    }
  }

  let catatanProfil = '';
  if (ubahProfil) {
    const bidangLain = sejenis.length > 1 ? ` (${sejenis.length} bidang di event ini)` : '';
    catatanProfil = `\n\nℹ️ Nama, sekolah, nomor, tgl lahir, dan jenis kelamin adalah *data profil siswa*: perubahan berlaku untuk *semua pendaftaran* siswa ini${bidangLain}, termasuk di event lain.`;
  }
  ubahState(admin, {
    tertunda: { eventId: state.event.id, tx: p.tx, nama: h.rowSebelum.nama, label, perubahan, beda: h.beda, kedaluwarsa: Date.now() + BATAS_KONFIRMASI_MS },
  });
  const catatanDry = config.dryRun ? '\n\n_Mode uji (DRY_RUN): perubahan tidak akan benar-benar disimpan._' : '';
  return `Perubahan untuk ${label}:\n${tampilkanBeda(h.beda, opsi)}${catatanProfil}\n\nKetik *YA* untuk simpan, atau /batal. (berlaku 5 menit)${catatanDry}`;
}

// ---------- Format formulir (pesan multi-baris) ----------
//   ganti nama
//   NAMA SALAH : BUDI CONTOH
//   NAMA BENAR : BUDI CONTOH PUTRA
//   EVENT : DSO KALIMANTAN UTARA 2027
// "<field> SALAH/LAMA" = nilai sekarang (untuk mencari & mengecek), "<field> BENAR/BARU" = nilai baru.
// "NAMA : x" / "BIDANG : y" (tanpa salah/benar) = penanda peserta.

const normNomor = (s) => {
  let n = String(s ?? '').replace(/\D/g, '');
  if (n.startsWith('0')) n = '62' + n.slice(1);
  else if (n.startsWith('8')) n = '62' + n;
  return n;
};
const ALIAS_PENANDA = { 'nama peserta': 'nama', 'nama siswa': 'nama' };

/** @returns {null | { event: string|null, penanda: object, lama: object, baru: object }} */
export function bacaFormulir(teks) {
  const entri = [];
  for (const baris of String(teks).split(/\r?\n/)) {
    const m = baris.trim().match(/^([^:=]{2,40}?)\s*[:=]\s*(.*)$/);
    if (m) entri.push([normTeks(m[1]), m[2].trim()]);
  }
  if (!entri.some(([k]) => /\b(benar|baru)$/.test(k))) return null; // bukan formulir

  const f = { event: null, penanda: {}, lama: {}, baru: {} };
  for (const [kunci, nilai] of entri) {
    if (/^(event|kompetisi|lomba|olimpiade)$/.test(kunci)) {
      f.event = nilai;
      continue;
    }
    const m = kunci.match(/^(.*?)\s*\b(salah|lama|benar|baru)$/);
    const dasar = (m ? m[1] : kunci).trim();
    const field = ALIAS_PENANDA[dasar] || ALIAS_FIELD.find(([a]) => a === dasar)?.[1];
    if (!field) throw new BotError('VALIDASI', `Baris "${kunci.toUpperCase()} :" tidak dikenali.\n\n${CONTOH_FORMULIR}`);
    if (field === 'email' && /^(benar|baru)$/.test(m?.[2])) throw new BotError('DILARANG', TOLAK_EMAIL);
    if (!nilai) throw new BotError('VALIDASI', `Isi untuk "${kunci.toUpperCase()}" masih kosong.`);
    if (!m) f.penanda[field] = nilai;
    else if (m[2] === 'salah' || m[2] === 'lama') f.lama[field] = nilai;
    else f.baru[field] = nilai;
  }
  return f;
}

const CONTOH_FORMULIR = `Contoh format:
ganti nama
NAMA SALAH : BUDI CONTOH
NAMA BENAR : BUDI CONTOH PUTRA
EVENT : DSO KALIMANTAN UTARA 2027

Untuk data lain:
ganti sekolah
NAMA : BUDI SANTOSO
SEKOLAH BENAR : SMPN 3 PALEMBANG
EVENT : DSO SUMSEL 2027`;

/** Cocokkan nilai "SALAH/LAMA" dengan data sekarang supaya tidak salah orang/salah data. */
function cekNilaiLama(field, lama, row, opsi) {
  let cocok;
  let sekarang;
  if (field === 'kelasId') {
    sekarang = row.kelas?.trim() || '(kosong)';
    cocok = parseKelas(lama, opsi) === String(row.kelasId);
  } else if (field === 'jenjang') {
    sekarang = jenjangBaris(row, opsi) || '(kosong)';
    cocok = parseJenjang(lama) === sekarang;
  } else if (field === 'tglLahir') {
    sekarang = row.tglLahir || '(kosong)';
    cocok = parseTanggal(lama) === row.tglLahir;
  } else if (field === 'jenisKelamin') {
    sekarang = row.jenisKelamin || '(kosong)';
    const tebak = (s) => { try { return parseJenisKelamin(s); } catch { return null; } };
    cocok = parseJenisKelamin(lama) === tebak(row.jenisKelamin);
  } else if (field === 'nomor') {
    sekarang = samarkanNomor(row.nomor);
    cocok = normNomor(lama) === normNomor(row.nomor);
  } else {
    const kolom = { nama: 'nama', sekolah: 'sekolah', email: 'email', bidang: 'bidang' }[field];
    sekarang = field === 'email' ? samarkanEmail(row[kolom]) : row[kolom] || '(kosong)';
    cocok = normTeks(lama) === normTeks(row[kolom]);
  }
  if (!cocok) {
    throw new BotError('VALIDASI', `${LABEL[field] || field} yang tercatat sekarang: "${sekarang}", bukan "${lama}". Periksa lagi, perubahan tidak diproses.`);
  }
}

async function cmdFormulir(admin, f, state) {
  const opsi = await muatOpsi();
  if (Object.keys(f.baru).length === 0) throw new BotError('VALIDASI', `Tidak ada baris "... BENAR".\n\n${CONTOH_FORMULIR}`);

  // 1. Event: dari baris EVENT, atau event aktif
  if (f.event) {
    const { terbaik, daftar } = await cariEventDiizinkan(f.event);
    if (terbaik) {
      if (String(state.event?.id) !== String(terbaik.id)) {
        state = ubahState(admin, { event: { id: terbaik.id, title: terbaik.title }, hasilCari: undefined, tertunda: undefined });
      }
    } else {
      if (!daftar.length) throw new BotError('VALIDASI', `Event "${f.event}" tidak ditemukan di daftar event yang diizinkan. Coba tulis lebih lengkap, misalnya: DSO SUMSEL 2027`);
      ubahState(admin, { pilihanEvent: daftar, formulirTertunda: { ...f, event: null } });
      return `Event "${f.event}" cocok dengan beberapa event:\n${daftar.map((e, i) => `${i + 1}. ${e.title}`).join('\n')}\n\nBalas dengan nomornya, lalu perubahan akan dilanjutkan.`;
    }
  } else if (!state.event) {
    throw new BotError('VALIDASI', `Tambahkan baris EVENT.\n\n${CONTOH_FORMULIR}`);
  } else if (!idEventDiizinkan().has(String(Number(state.event.id)))) {
    throw new BotError('DILARANG', `Event *${state.event.title}* tidak termasuk event yang boleh diubah lewat bot. Tambahkan baris EVENT.`);
  }

  // 2. Cari peserta berdasarkan nama
  const namaCari = f.penanda.nama ?? f.lama.nama;
  if (!namaCari) throw new BotError('VALIDASI', `Tambahkan baris NAMA (atau NAMA SALAH) supaya pesertanya bisa dicari.\n\n${CONTOH_FORMULIR}`);
  const { rows } = await cariPeserta(state.event.id, { q: namaCari });
  const persis = rows.filter((r) => normTeks(r.nama) === normTeks(namaCari));

  const daftarkanHasil = (baris) => {
    const tampil = baris.slice(0, MAKS_HASIL_CARI);
    ubahState(admin, { hasilCari: tampil.map((r) => ({ tx: String(r.idPendaftaran), nama: r.nama })), tertunda: undefined });
    return tampil.map((r, i) => `${i + 1}. *${r.nama}* · ${r.sekolah || '-'} · ${r.bidang || '-'}`).join('\n');
  };
  if (!persis.length) {
    return `Tidak ada peserta bernama persis "${namaCari}" di event:\n*${state.event.title}*\n\nNama harus sama persis dengan yang tercatat (huruf besar/kecil tidak masalah). Periksa ejaannya lalu kirim ulang.`;
  }
  const akun = [...new Set(persis.map((r) => String(r.idAkun)))];
  if (akun.length > 1) {
    return `Ada ${akun.length} siswa berbeda bernama "${namaCari}" di event ini:\n${daftarkanHasil(persis)}\n\nPilih dengan /edit <no> ... (contoh: /edit 1 ${Object.keys(f.baru)[0] === 'kelasId' ? 'kelas' : Object.keys(f.baru)[0]} ...)`;
  }

  // 3. Pilih baris: bidang hanya per baris, jadi kalau ganti bidang harus jelas baris mana
  const bidangPenanda = f.penanda.bidang ?? f.lama.bidang;
  const daftarBidang = () => persis.map((r) => `- ${r.bidang || '-'} ${jenjangBaris(r, opsi) ?? ''}`.trim()).join('\n');
  let row = persis[0];
  if (bidangPenanda) {
    // "Matematika SMP" = bidang Matematika dengan jenjang SMP
    const { bidang, jenjang } = bacaBidang(bidangPenanda, opsi, state.event.id);
    row = persis.find((r) => normTeks(r.bidang) === normTeks(bidang) && (!jenjang || jenjangBaris(r, opsi) === jenjang));
    if (!row) {
      throw new BotError(
        'VALIDASI',
        `BIDANG SALAH yang kamu input tidak sesuai: "${bidangPenanda}".\n${persis[0].nama} terdaftar di bidang:\n${daftarBidang()}\n\nSalin salah satu ke baris BIDANG SALAH, lalu kirim ulang formulirnya.`,
      );
    }
  } else if ('bidang' in f.baru && persis.length > 1) {
    throw new BotError('VALIDASI', `${persis[0].nama} terdaftar di ${persis.length} bidang:\n${daftarBidang()}\n\nTambahkan baris:\nBIDANG SALAH : <bidang yang mau diganti>`);
  } else if ('jenjang' in f.baru && persis.length > 1) {
    throw new BotError('VALIDASI', `${persis[0].nama} terdaftar di ${persis.length} bidang:\n${daftarBidang()}\n\nJenjang berlaku per bidang. Tambahkan baris:\nBIDANG : <bidang yang jenjangnya diganti>`);
  }

  // 4. Cek nilai SALAH/LAMA terhadap data sekarang (nama sudah dicocokkan saat mencari)
  for (const [field, lama] of Object.entries(f.lama)) {
    if (field !== 'nama' && field !== 'bidang') cekNilaiLama(field, lama, row, opsi);
  }

  // 5. Susun perubahan, lalu lewat jalur yang sama dengan /edit (pratinjau + pengaman + YA)
  const perubahan = {};
  if (f.baru.jenjang) perubahan.jenjang = parseJenjang(f.baru.jenjang);
  for (const [field, nilai] of Object.entries(f.baru)) {
    if (field === 'jenjang') continue;
    if (field === 'bidang') pasangBidang(perubahan, nilai, opsi, state.event.id);
    else perubahan[field] = ubahNilai(field, nilai, opsi, state.event.id);
  }
  ubahState(admin, { hasilCari: [{ tx: String(row.idPendaftaran), nama: row.nama }] });
  return siapkanEdit(admin, state, { tx: String(row.idPendaftaran), nama: row.nama }, perubahan, opsi);
}

async function cmdYa(admin, state) {
  const t = state.tertunda;
  if (!t) return 'Tidak ada perubahan yang menunggu konfirmasi.';
  ubahState(admin, { tertunda: undefined });
  if (Date.now() > t.kedaluwarsa) {
    catatAudit({ admin, eventId: t.eventId, idPendaftaran: t.tx, status: 'dibatalkan', beda: t.beda, pesan: 'konfirmasi kedaluwarsa' });
    return 'Konfirmasi sudah kedaluwarsa (lebih dari 5 menit). Ulangi /edit.';
  }

  const opsi = await muatOpsi();
  let h;
  try {
    h = await ubahPeserta(t.eventId, t.tx, t.perubahan, { bedaDiharapkan: t.beda });
  } catch (err) {
    catatAudit({ admin, eventId: t.eventId, idPendaftaran: t.tx, status: 'gagal', beda: t.beda, pesan: err.message });
    throw err;
  }

  if (!h.terkirim) {
    catatAudit({ admin, eventId: t.eventId, idPendaftaran: t.tx, status: 'dry_run', beda: h.beda });
    return `🧪 DRY_RUN aktif: perubahan untuk ${t.label || t.nama} TIDAK disimpan.\n${tampilkanBeda(h.beda, opsi)}`;
  }
  const status = h.berhasil ? 'terkirim' : 'gagal';
  catatAudit({ admin, eventId: t.eventId, idPendaftaran: t.tx, status, beda: h.beda });
  if (h.berhasil) return `✅ Tersimpan: ${t.label || t.nama}\n${tampilkanBeda(h.beda, opsi)}`;
  return `⚠️ Setelah disimpan, data *${t.nama}* belum sesuai saat dicek ulang. Periksa secara manual.`;
}

function cmdBatal(admin, state) {
  if (!state.tertunda && !state.pilihanEvent) return 'Tidak ada yang perlu dibatalkan.';
  if (state.tertunda) {
    const t = state.tertunda;
    catatAudit({ admin, eventId: t.eventId, idPendaftaran: t.tx, status: 'dibatalkan', beda: t.beda });
  }
  ubahState(admin, { tertunda: undefined, pilihanEvent: undefined });
  return 'Dibatalkan.';
}

/** "GANTI NO WA" (satu baris) -> [petunjuk, template]; selain itu null. */
function templateGanti(teks) {
  const m = normTeks(teks).match(/^(ganti|ubah|edit)\s+(.+)$/);
  if (!m) return null;
  const field = ALIAS_FIELD.find(([a]) => a === m[2])?.[1];
  return field && TEMPLATE_GANTI[field] ? TEMPLATE_GANTI[field] : null;
}

function tolakHapus(admin, state, teks) {
  catatAudit({ admin, eventId: state.event?.id, status: 'ditolak', pesan: `perintah hapus ditolak: ${teks.slice(0, 100)}` });
  return '🚫 Bot tidak melayani penghapusan data. Untuk menghapus, gunakan web admin secara langsung.';
}

/** Tangani satu pesan dari admin (nomor sudah lolos whitelist). Mengembalikan teks balasan atau null. */
export async function tanganiPesan(admin, teksMentah) {
  const teks = String(teksMentah || '').trim();
  if (!teks) return null;
  if (!config.whitelistAdmin.includes(String(admin))) return null; // lapis kedua: nomor lain diabaikan
  const state = ambilState(admin);
  const m = teks.match(/^(\/?)(\S+)\s*([\s\S]*)$/);
  const [, garis, cmdAsli, argAsli] = m;
  const cmd = cmdAsli.toLowerCase();
  const arg = argAsli.trim();

  try {
    if (PERINTAH_HAPUS.has(cmd)) return tolakHapus(admin, state, teks);
    const formulir = teks.includes('\n') ? bacaFormulir(teks) : null;
    if (formulir) return await cmdFormulir(admin, formulir, state);
    if (!garis) {
      if (/^(ganti|ubah|edit)\s+e-?mail\b/i.test(teks)) return `🚫 ${TOLAK_EMAIL}`;
      const templat = templateGanti(teks);
      if (templat) return templat;
      if (/^(bantuan|menu|help|start)$/i.test(teks)) return BANTUAN;
      if (/^(ya|y|iya|yes)$/i.test(teks)) return await cmdYa(admin, state);
      if (/^batal$/i.test(teks)) return cmdBatal(admin, state);
      if (/^\d+$/.test(teks) && state.pilihanEvent?.length) return await cmdPilihNomor(admin, teks, state);
      if (/^(cari|lihat|search|detail)\b/i.test(teks)) return TOLAK_CARI;
      return 'Kirim /bantuan untuk menu GANTI data peserta.';
    }
    switch (cmd) {
      case 'bantuan': case 'help': case 'start': case 'menu': return BANTUAN;
      case 'perintah': return DAFTAR_PERINTAH;
      case 'event': return await cmdEvent(admin, arg, state);
      case 'cari': case 'lihat': case 'search': case 'detail': return TOLAK_CARI;
      case 'edit': case 'ubah': return await cmdEdit(admin, arg, state);
      case 'ya': return await cmdYa(admin, state);
      case 'batal': return cmdBatal(admin, state);
      default: return `Perintah /${cmd} tidak dikenal. Ketik /bantuan.`;
    }
  } catch (err) {
    if (err instanceof BotError) {
      if (err.kode === 'DILARANG') {
        catatAudit({ admin, eventId: state.event?.id, status: 'ditolak', pesan: err.message.slice(0, 200) });
        return `🚫 ${err.message}`;
      }
      if (['VALIDASI', 'TIDAK_DITEMUKAN', 'BERUBAH'].includes(err.kode)) return `⚠️ ${err.message}`;
    }
    console.error('[bot] error:', err);
    return '❌ Terjadi kesalahan. Coba lagi sebentar lagi.';
  }
}

// Proses pesan per admin satu per satu (hindari balapan state, misal "YA" dikirim dua kali)
const antreanAdmin = new Map();
export function tanganiPesanBerurutan(admin, teks) {
  const sebelum = antreanAdmin.get(admin) || Promise.resolve();
  const hasil = sebelum.then(() => tanganiPesan(admin, teks));
  antreanAdmin.set(admin, hasil.catch(() => {}));
  return hasil;
}
