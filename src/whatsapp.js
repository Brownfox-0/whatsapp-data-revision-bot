// Koneksi WhatsApp lewat Baileys (tidak resmi, scan QR). Sesi disimpan di folder auth_info/ (RAHASIA).
import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  isJidGroup,
  isJidBroadcast,
  isLidUser,
  isPnUser,
  jidDecode,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import QRCode from 'qrcode';
import pino from 'pino';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

const FOLDER_SESI = fileURLToPath(new URL('../auth_info/', import.meta.url));
// Halaman QR untuk dibuka di browser (memuat ulang sendiri). Disimpan di auth_info/ (diabaikan git).
export const FILE_QR_HTML = fileURLToPath(new URL('../auth_info/qr.html', import.meta.url));

function tulisHalamanQr(isi) {
  mkdirSync(FOLDER_SESI, { recursive: true });
  writeFileSync(
    FILE_QR_HTML,
    `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>WhatsApp Bot QR</title>
<body style="font-family:sans-serif;text-align:center;padding:24px">${isi}</body>`,
  );
}
const logger = pino({ level: process.env.LOG_LEVEL_WA || 'warn' });

/**
 * Ambil nomor telepon (62...) pengirim. WhatsApp kini memakai alamat LID (xxx@lid) yang
 * bukan nomor telepon; Baileys 7 menaruh nomor aslinya di key.remoteJidAlt.
 * Kalau nomor asli tidak tersedia, kembalikan null (pesan diabaikan, aman untuk whitelist).
 */
function nomorPengirim(key) {
  for (const jid of [key.remoteJid, key.remoteJidAlt]) {
    if (jid && isPnUser(jid)) return jidDecode(jid)?.user ?? null;
  }
  return null;
}

function teksPesan(msg) {
  const m = msg.message;
  if (!m) return null;
  return m.conversation || m.extendedTextMessage?.text || null;
}

/**
 * @param {(nomor: string, teks: string) => Promise<string|null>} penangan
 */
export async function mulaiWhatsApp(penangan) {
  const { state, saveCreds } = await useMultiFileAuthState(FOLDER_SESI);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

  const sock = makeWASocket({
    version,
    auth: state,
    logger,
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\nScan QR ini dari WhatsApp nomor BOT (Perangkat tertaut > Tautkan perangkat):');
      qrcode.generate(qr, { small: true });
      QRCode.toDataURL(qr, { width: 360, margin: 2 })
        .then((url) => {
          tulisHalamanQr(`<h2>Scan dari WhatsApp nomor BOT</h2><p>Perangkat tertaut &gt; Tautkan perangkat</p><img src="${url}"><p style="color:#666">QR berganti otomatis, halaman memuat ulang sendiri.</p>`);
          console.log(`[wa] QR juga tersedia di: ${FILE_QR_HTML}`);
        })
        .catch(() => {});
    }
    if (connection === 'open') {
      tulisHalamanQr('<h2>✅ Bot terhubung ke WhatsApp</h2><p>Halaman ini boleh ditutup.</p>');
      console.log('[wa] Terhubung. Whitelist:', config.whitelistAdmin.length, 'nomor. DRY_RUN =', config.dryRun);
    }
    if (connection === 'close') {
      const kode = lastDisconnect?.error?.output?.statusCode;
      if (kode === DisconnectReason.loggedOut) {
        console.error('[wa] Sesi WhatsApp logout. Hapus folder auth_info/ lalu jalankan ulang untuk scan QR baru.');
        process.exit(1);
      }
      if (kode === DisconnectReason.connectionReplaced) {
        // Sesi WhatsApp yang sama dibuka bot lain (misalnya di komputer lain).
        // Jangan menyambung ulang: dua bot akan saling menendang tanpa henti.
        // Keluar dengan kode 0 supaya process manager (misalnya systemd Restart=on-failure) tidak menyalakannya lagi.
        console.error('[wa] Sesi WhatsApp ini dipakai bot lain (kode 440). Bot berhenti. Matikan bot yang lain, lalu jalankan ulang bot ini.');
        process.exit(0);
      }
      console.warn(`[wa] Koneksi terputus (kode ${kode ?? '?'}), menyambung ulang dalam 3 detik...`);
      setTimeout(() => mulaiWhatsApp(penangan), 3000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try {
        const { key } = msg;
        if (key.fromMe) continue;
        if (!key.remoteJid || isJidGroup(key.remoteJid) || isJidBroadcast(key.remoteJid)) continue;

        const samar = (n) => `${String(n).slice(0, 4)}****${String(n).slice(-3)}`;
        const nomor = nomorPengirim(key);
        if (!nomor) {
          console.warn(`[wa] diabaikan: nomor asli tidak tersedia (jid ${isLidUser(key.remoteJid) ? '@lid' : key.remoteJid.split('@')[1]}, alt ${key.remoteJidAlt ? key.remoteJidAlt.split('@')[1] : 'tidak ada'})`);
          continue;
        }
        if (!config.whitelistAdmin.includes(nomor)) {
          console.log(`[wa] diabaikan: ${samar(nomor)} bukan whitelist`);
          continue; // nomor lain tidak dibalas
        }

        const teks = teksPesan(msg);
        if (!teks) continue;
        console.log(`[wa] perintah dari ${samar(nomor)}: ${teks.split(/\s+/)[0].slice(0, 20)}`); // hanya kata pertama (hindari data pribadi di log)

        await sock.readMessages([key]).catch(() => {});
        await sock.sendPresenceUpdate('composing', key.remoteJid).catch(() => {});
        const balasan = await penangan(nomor, teks);
        // Balasan bisa berupa beberapa pesan (misal petunjuk + template polos yang mudah disalin)
        const daftarBalasan = (Array.isArray(balasan) ? balasan : [balasan]).filter(Boolean);
        for (const [i, isi] of daftarBalasan.entries()) {
          await sock.sendMessage(key.remoteJid, { text: isi }, i === 0 ? { quoted: msg } : {});
        }
      } catch (err) {
        console.error('[wa] gagal memproses pesan:', err.message);
      }
    }
  });

  return sock;
}
