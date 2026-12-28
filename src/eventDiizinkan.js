// Daftar event yang BOLEH diubah lewat bot, dibaca ulang setiap kali dicek (tanpa restart).
// Gagal tertutup: file tidak ada / kosong = TIDAK ADA event yang boleh diubah.
import fs from 'node:fs';
import { BotError } from './errors.js';
import { config } from './config.js';

/** Satu baris = satu event: "<ID> | <NAMA>". @returns {{ id: string, nama: string }[]} */
export function bacaDaftarEvent() {
  let isi;
  try {
    isi = fs.readFileSync(config.fileEventDiizinkan, 'utf8');
  } catch {
    return [];
  }
  return isi
    .split(/\r?\n/)
    .map((baris) => baris.trim().match(/^(\d+)\b[\s|:,-]*(.*)$/)) // baris komentar (#) tidak cocok
    .filter(Boolean)
    .map(([, id, nama]) => ({ id: String(Number(id)), nama: nama.trim() }));
}

/** @returns {Set<string>} */
export const idEventDiizinkan = () => new Set(bacaDaftarEvent().map((e) => e.id));

/** Dipanggil di lapisan paling bawah (ubahPeserta), jadi tidak bisa dilewati oleh perintah apa pun. */
export function pastikanEventDiizinkan(eventId) {
  if (!idEventDiizinkan().has(String(Number(eventId)))) {
    throw new BotError('DILARANG', `Event ${eventId} tidak termasuk event yang boleh diubah lewat bot.`);
  }
}
