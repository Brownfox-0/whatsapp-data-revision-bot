/** Error yang pesannya aman ditampilkan ke admin. */
export class BotError extends Error {
  constructor(kode, pesan, detail) {
    super(pesan);
    this.name = 'BotError';
    this.kode = kode; // VALIDASI | TIDAK_DITEMUKAN | DILARANG | BERUBAH
    this.detail = detail;
  }
}
