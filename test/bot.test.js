// End-to-end tests of the chat flow, on a temporary copy of the fake data.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ADMIN = '628000000001';
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-bot-test-'));
const fileEvent = path.join(folder, 'event.txt');
const EVENT_DEFAULT = '1 | DSO 2027 Sumatera Selatan\n2 | DSO 2027 Kalimantan Utara\n3 | DSO 2026 Sumatera Selatan\n';
Object.assign(process.env, { DATA_DIR: folder, EVENT_DIIZINKAN_FILE: fileEvent, WHITELIST_ADMIN: ADMIN, DRY_RUN: 'false' });

const { config } = await import('../src/config.js');
const { tanganiPesanBerurutan: kirim } = await import('../src/commands.js');
const { ambilPeserta, ubahPeserta } = await import('../src/dataClient.js');
const { auditTerakhir } = await import('../src/auditLog.js');
const { db } = await import('../src/db.js');

const FILE_DATA = path.join(folder, 'demo.json');
const form = (...baris) => baris.join('\n');
const SUMSEL = 'EVENT : DSO SUMSEL 2027';

beforeEach(() => {
  fs.rmSync(FILE_DATA, { force: true });
  fs.writeFileSync(fileEvent, EVENT_DEFAULT);
  db.exec('DELETE FROM admin_state; DELETE FROM audit_log;');
  config.dryRun = false;
});
after(() => {
  db.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

test('numbers outside the whitelist get no reply', async () => {
  assert.equal(await kirim('628000000999', '/bantuan'), null);
});

test('menu lists the options and every option returns a template', async () => {
  const menu = await kirim(ADMIN, '/bantuan');
  const pilihan = menu.match(/^GANTI .+$/gm);
  assert.equal(pilihan.length, 8);
  for (const p of pilihan) assert.match((await kirim(ADMIN, p))[1], /BENAR : \n/);
});

test('nothing is saved until YA; profile data then changes on all registrations of the account', async () => {
  const b = await kirim(ADMIN, form('ganti nama', 'NAMA SALAH : budi contoh', 'NAMA BENAR : Budi Santoso', SUMSEL));
  assert.match(b, /Budi Contoh → \*Budi Santoso\*/);
  assert.equal((await ambilPeserta(1, 1001)).nama, 'Budi Contoh');
  assert.match(await kirim(ADMIN, 'YA'), /Tersimpan/);
  for (const [event, id] of [[1, 1001], [1, 1002], [2, 1008]]) assert.equal((await ambilPeserta(event, id)).nama, 'Budi Santoso');
  assert.equal((await ambilPeserta(1, 1003)).nama, 'Siti Contoh');
  assert.equal(auditTerakhir(1)[0].status, 'terkirim');
});

test('/batal discards the pending change', async () => {
  await kirim(ADMIN, form('ganti sekolah', 'NAMA : Andi Sampel', 'SEKOLAH BENAR : SMA Baru', SUMSEL));
  assert.equal(await kirim(ADMIN, '/batal'), 'Dibatalkan.');
  assert.match(await kirim(ADMIN, 'YA'), /Tidak ada perubahan yang menunggu/);
  assert.equal((await ambilPeserta(1, 1005)).sekolah, 'SMA Contoh 1');
});

test('subject change only touches the chosen registration', async () => {
  const tanpa = await kirim(ADMIN, form('ganti bidang', 'NAMA : Budi Contoh', 'BIDANG BENAR : IPS', SUMSEL));
  assert.match(tanpa, /terdaftar di 2 bidang/);
  await kirim(ADMIN, form('ganti bidang', 'NAMA : Budi Contoh', 'BIDANG SALAH : IPA SMP', 'BIDANG BENAR : IPS SMP', SUMSEL));
  assert.match(await kirim(ADMIN, 'YA'), /Tersimpan/);
  assert.equal((await ambilPeserta(1, 1001)).bidang, 'Matematika');
  assert.equal((await ambilPeserta(1, 1002)).bidang, 'IPS');
});

test('unknown subject is answered with the available ones; duplicates are refused', async () => {
  const salah = await kirim(ADMIN, form('ganti bidang', 'NAMA : Andi Sampel', 'BIDANG BENAR : Astrologi SMA', SUMSEL));
  assert.match(salah, /Bidang yang kamu input salah[\s\S]*\*SMA\*\n- Bahasa Inggris SMA[\s\S]*\*SD\*/);
  const dobel = await kirim(ADMIN, form('ganti bidang', 'NAMA : Budi Contoh', 'BIDANG SALAH : IPA', 'BIDANG BENAR : Matematika', SUMSEL));
  assert.match(dobel, /sudah terdaftar di bidang/);
});

test('phone, birth date, class and gender are normalised', async () => {
  const kasus = [
    ['NO WA BENAR : 0800-0000-555', 'nomor', '628000000555'],
    ['TANGGAL LAHIR BENAR : 29 Desember 2010', 'tglLahir', '2010-12-29'],
    ['KELAS BENAR : 12', 'kelasId', 12],
    ['JENIS KELAMIN BENAR : perempuan', 'jenisKelamin', 'Perempuan'],
  ];
  for (const [baris, field, hasil] of kasus) {
    await kirim(ADMIN, form('ganti', 'NAMA : Andi Sampel', baris, SUMSEL));
    assert.match(await kirim(ADMIN, 'YA'), /Tersimpan/, baris);
    assert.equal((await ambilPeserta(1, 1005))[field], hasil);
  }
});

test('ambiguous event: the bot asks, then continues the form', async () => {
  const b = await kirim(ADMIN, form('ganti sekolah', 'NAMA : Andi Sampel', 'SEKOLAH BENAR : SMA Baru', 'EVENT : dso sumsel'));
  assert.match(b, /1\. .*2027[\s\S]*2\. .*2026/);
  assert.match(await kirim(ADMIN, '2'), /Ketik \*YA\*/);
  assert.match(await kirim(ADMIN, 'YA'), /Tersimpan/);
});

test('two people with the same name: pick one with /edit', async () => {
  const b = await kirim(ADMIN, form('ganti sekolah', 'NAMA : Siti Contoh', 'SEKOLAH BENAR : SD Baru', SUMSEL));
  assert.match(b, /Ada 2 siswa berbeda/);
  await kirim(ADMIN, '/edit 2 sekolah SD Baru');
  assert.match(await kirim(ADMIN, 'YA'), /Tersimpan/);
  assert.equal((await ambilPeserta(1, 1004)).sekolah, 'SD Baru');
  assert.equal((await ambilPeserta(1, 1003)).sekolah, 'SMP Contoh 2');
});

test('profile edits are refused when one account holds different names', async () => {
  const b = await kirim(ADMIN, form('ganti sekolah', 'NAMA : Rina Bersama', 'SEKOLAH BENAR : SMP Baru', SUMSEL));
  assert.match(b, /berisi 2 nama siswa berbeda/);
});

test('events outside the allow list are refused, and an empty list refuses everything', async () => {
  const f = ['ganti sekolah', 'NAMA : Dewi Sampel', 'SEKOLAH BENAR : X'];
  assert.match(await kirim(ADMIN, form(...f, 'EVENT : dso kalbar 2027')), /^🚫/);
  await assert.rejects(ubahPeserta(4, 1011, { sekolah: 'X' }), { kode: 'DILARANG' });
  fs.writeFileSync(fileEvent, '');
  assert.match(await kirim(ADMIN, form(...f, 'EVENT : dso kaltara 2027')), /^🚫/);
});

test('delete, email change and search are refused', async () => {
  assert.match(await kirim(ADMIN, '/hapus 1'), /^🚫/);
  assert.match(await kirim(ADMIN, 'ganti email'), /^🚫/);
  assert.match(await kirim(ADMIN, form('ganti', 'NAMA : Andi Sampel', 'EMAIL BENAR : a@example.com', SUMSEL)), /^🚫/);
  assert.match(await kirim(ADMIN, 'cari budi'), /^🚫/);
  await assert.rejects(ubahPeserta(1, 1001, { email: 'a@example.com' }), { kode: 'VALIDASI' });
});

test('data changed since the preview: nothing is overwritten', async () => {
  await kirim(ADMIN, form('ganti sekolah', 'NAMA : Andi Sampel', 'SEKOLAH BENAR : SMA Baru', SUMSEL));
  await ubahPeserta(1, 1005, { sekolah: 'SMA Lain' });
  assert.match(await kirim(ADMIN, 'YA'), /berubah sejak pratinjau/);
  assert.equal((await ambilPeserta(1, 1005)).sekolah, 'SMA Lain');
});

test('DRY_RUN never saves', async () => {
  config.dryRun = true;
  await kirim(ADMIN, form('ganti sekolah', 'NAMA : Andi Sampel', 'SEKOLAH BENAR : SMA Baru', SUMSEL));
  assert.match(await kirim(ADMIN, 'YA'), /DRY_RUN aktif/);
  assert.equal(fs.existsSync(FILE_DATA), false);
});
