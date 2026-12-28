import { config } from './config.js';
import { daftarEvent } from './dataClient.js';
import { bacaDaftarEvent } from './eventDiizinkan.js';
import { cocokkanEvent } from './eventMatcher.js';
import { tanganiPesanBerurutan } from './commands.js';
import { mulaiWhatsApp } from './whatsapp.js';

if (config.whitelistAdmin.length === 0) {
  console.error('WHITELIST_ADMIN kosong di .env. Bot tidak akan melayani siapa pun. Isi dulu nomor admin.');
  process.exit(1);
}

const event = await daftarEvent();
console.log(`[data] ${event.length} event demo. DRY_RUN = ${config.dryRun}`);
const izin = bacaDaftarEvent();
if (!izin.length) console.warn(`[bot] PERINGATAN: ${config.fileEventDiizinkan} kosong/tidak ada. Semua perubahan akan ditolak.`);
for (const { id, nama } of izin) {
  const asli = event.find((e) => String(e.id) === id);
  console.log(`[bot] event diizinkan: ${id} ${asli?.title ?? '(ID tidak ada di daftar event!)'}`);
  // Nama di file harus cocok dengan judul asli, supaya salah tulis ID ketahuan
  if (asli && nama && !cocokkanEvent(nama, [asli]).cocok.length) {
    console.warn(`[bot] PERINGATAN: nama "${nama}" tidak cocok dengan judul asli event ${id}.`);
  }
}

await mulaiWhatsApp(tanganiPesanBerurutan);
