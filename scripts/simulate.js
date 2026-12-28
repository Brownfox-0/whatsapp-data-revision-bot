// Chat with the bot in the terminal, no WhatsApp needed. Only touches the local fake data.
//   npm run simulate                                   interactive
//   node scripts/simulate.js "/bantuan" "ganti nama"   scripted
import 'dotenv/config';
import readline from 'node:readline';

process.env.WHITELIST_ADMIN ||= '628000000001';
process.env.DRY_RUN ||= 'false';
const { config } = await import('../src/config.js');
const { tanganiPesanBerurutan } = await import('../src/commands.js');

const admin = config.whitelistAdmin[0];
console.log(`Simulated admin: ${admin}  |  DRY_RUN = ${config.dryRun}\n`);

async function kirim(teks) {
  console.log(`\x1b[36mAdmin:\x1b[0m ${teks}`);
  const balasan = await tanganiPesanBerurutan(admin, teks);
  const isi = Array.isArray(balasan) ? balasan.join('\n----- (next message) -----\n') : balasan;
  console.log(`\x1b[32mBot  :\x1b[0m ${isi ?? '(no reply)'}\n`);
}

const pesan = process.argv.slice(2);
if (pesan.length) {
  for (const p of pesan) await kirim(p);
} else {
  console.log('Type a message and press Enter. For a multi-line form, end each line with \\ except the last. Ctrl+C to quit.\n');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  let tampung = [];
  rl.prompt();
  rl.on('line', async (baris) => {
    if (baris.endsWith('\\')) {
      tampung.push(baris.slice(0, -1));
      return;
    }
    const teks = [...tampung, baris].join('\n').trim();
    tampung = [];
    if (teks) await kirim(teks);
    rl.prompt();
  });
}
