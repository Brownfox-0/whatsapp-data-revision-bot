import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const akar = fileURLToPath(new URL('../', import.meta.url));

export const config = {
  akar,
  // State bot, audit log, dan data demo yang sudah diubah
  folderData: path.resolve(akar, process.env.DATA_DIR || 'data'),
  fileEventDiizinkan: path.resolve(akar, process.env.EVENT_DIIZINKAN_FILE || 'event-diizinkan.txt'),
  // Default aman: hanya false kalau ditulis persis "false"
  dryRun: process.env.DRY_RUN !== 'false',
  whitelistAdmin: (process.env.WHITELIST_ADMIN || '')
    .split(',')
    .map((s) => s.replace(/\D/g, ''))
    .filter(Boolean),
};
