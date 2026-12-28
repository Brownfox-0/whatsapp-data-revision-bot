// Pencocokan teks bebas admin ("dso sumsel 2027") ke daftar event.

const SINGKATAN = {
  sumsel: 'sumatera selatan', sumut: 'sumatera utara', sumbar: 'sumatera barat',
  jabar: 'jawa barat', jateng: 'jawa tengah', jatim: 'jawa timur',
  kalbar: 'kalimantan barat', kalteng: 'kalimantan tengah', kalsel: 'kalimantan selatan',
  kaltim: 'kalimantan timur', kaltara: 'kalimantan utara',
  sulsel: 'sulawesi selatan', sulut: 'sulawesi utara', sulteng: 'sulawesi tengah',
  sultra: 'sulawesi tenggara', sulbar: 'sulawesi barat',
  babel: 'bangka belitung', kepri: 'kepulauan riau', malut: 'maluku utara',
  papbar: 'papua barat', diy: 'yogyakarta', jogja: 'yogyakarta', jogjakarta: 'yogyakarta',
  dki: 'jakarta', jkt: 'jakarta', ntb: 'nusa tenggara barat', ntt: 'nusa tenggara timur',
};

// Kata yang tidak membedakan event
const KATA_ABAIKAN = new Set(['prov', 'provinsi', 'tahun', 'thn', 'event', 'kompetisi', 'olimpiade', 'the', 'di', 'dan']);

export function normalisasi(teks) {
  return String(teks)
    .toLowerCase()
    .replace(/[()]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((t) => (SINGKATAN[t] ? SINGKATAN[t].split(' ') : [t]))
    .filter((t) => !KATA_ABAIKAN.has(t));
}

const tahunDari = (judul) => Math.max(0, ...(String(judul).match(/\b20\d{2}\b/g) || []).map(Number));

const sama = (k, j) => j === k || (k.length >= 3 && j.startsWith(k));

/**
 * Berapa pasang kata kunci berurutan yang juga berurutan di judul.
 * "dso kalimantan utara 2027" -> pasangan (kalimantan, utara) ada di "...Provinsi Kalimantan Utara",
 * tapi tidak di judul yang memuat kedua kata itu secara terpisah.
 */
function skorBerurutan(kunci, kataJudul) {
  let skor = 0;
  for (let i = 0; i + 1 < kunci.length; i++) {
    for (let j = 0; j + 1 < kataJudul.length; j++) {
      if (sama(kunci[i], kataJudul[j]) && sama(kunci[i + 1], kataJudul[j + 1])) {
        skor++;
        break;
      }
    }
  }
  return skor;
}

/**
 * @returns {{ cocok: Array<{id,title}>, mirip: Array<{id,title}>, terbaik: {id,title}|null }}
 *   cocok   = semua kata kunci ada di judul (urut: paling berurutan, lalu tahun terbaru)
 *   terbaik = satu event yang jelas paling cocok (skor berurutan tertinggi & tidak seri), atau null
 *   mirip   = saran kalau cocok kosong
 */
export function cocokkanEvent(kataKunci, daftarEvent) {
  const kunci = normalisasi(kataKunci);
  if (kunci.length === 0) return { cocok: [], mirip: [], terbaik: null };

  const dinilai = daftarEvent.map((e) => {
    const kataJudul = normalisasi(e.title);
    const kena = kunci.filter((k) => kataJudul.some((j) => sama(k, j))).length;
    return { e, kena, urutan: skorBerurutan(kunci, kataJudul), tahun: tahunDari(e.title) };
  });
  const urut = (a, b) => b.kena - a.kena || b.urutan - a.urutan || b.tahun - a.tahun || Number(b.e.id) - Number(a.e.id);

  const cocokDinilai = dinilai.filter((d) => d.kena === kunci.length).sort(urut);
  const terbaik =
    cocokDinilai.length === 1 || (cocokDinilai.length > 1 && cocokDinilai[0].urutan > cocokDinilai[1].urutan) ? cocokDinilai[0].e : null;
  const cocok = cocokDinilai.map((d) => d.e);
  const mirip = cocok.length ? [] : dinilai.filter((d) => d.kena >= Math.ceil(kunci.length / 2)).sort(urut).slice(0, 5).map((d) => d.e);
  return { cocok, mirip, terbaik };
}
