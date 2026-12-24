import csv
import tempfile
import unittest
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

import pantau


def jam(tanggal, nilai, pm10=None):
    """Deret per jam satu hari; `nilai` satu angka atau daftar 24 isi."""
    values = nilai if isinstance(nilai, list) else [nilai] * 24
    return {
        "time": [f"{tanggal}T{h:02d}:00" for h in range(len(values))],
        "pm2_5": values,
        "pm10": pm10 or values,
    }


def gabung(*deret):
    return {k: sum((d[k] for d in deret), []) for k in deret[0]}


class RataRataHarian(unittest.TestCase):
    def test_hari_lengkap_dirata_rata(self):
        hourly = jam("2026-12-01", [10] * 12 + [20] * 12, pm10=[30] * 24)
        self.assertEqual(pantau.daily_means(hourly, "2026-12-03"), {"2026-12-01": (15.0, 30.0)})

    def test_hari_ini_dan_perkiraan_ke_depan_dibuang(self):
        hourly = gabung(jam("2026-12-01", 1), jam("2026-12-02", 2), jam("2026-12-03", 3))
        self.assertEqual(list(pantau.daily_means(hourly, "2026-12-02")), ["2026-12-01"])

    def test_hari_yang_datanya_bolong_tidak_dipakai(self):
        kosong = jam("2026-12-01", [10] * 23 + [None])
        pendek = jam("2026-12-02", [10] * 23)
        self.assertEqual(pantau.daily_means(gabung(kosong, pendek), "2026-12-09"), {})


class Berkas(unittest.TestCase):
    def test_tulis_lalu_baca_dan_urut(self):
        rows = {("2026-12-02", "Medan"): (2.0, 3.0), ("2026-12-01", "Ambon"): (1.5, 2.5)}
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "daily.csv"
            self.assertEqual(pantau.read_rows(path), {})
            pantau.write_rows(path, rows)
            self.assertEqual(pantau.read_rows(path), rows)
            self.assertEqual(path.read_text(encoding="utf-8").splitlines()[1], "2026-12-01,Ambon,1.5,2.5")


class BanyaknyaHari(unittest.TestCase):
    def test_pertama_kali_ambil_maksimal(self):
        self.assertEqual(pantau.days_to_fetch({}, date(2026, 12, 25)), 92)

    def test_rutin_mengambil_ulang_beberapa_hari(self):
        rows = {("2026-12-24", "Medan"): (1, 1)}
        self.assertEqual(pantau.days_to_fetch(rows, date(2026, 12, 25)), 5)

    def test_setelah_lama_mati_celah_ikut_diambil(self):
        rows = {("2026-11-25", "Medan"): (1, 1)}
        self.assertEqual(pantau.days_to_fetch(rows, date(2026, 12, 25)), 33)


KOTA = [
    {"provinsi": "Aceh", "kota": "Banda Aceh", "wilayah": "Sumatera", "lintang": "5.5", "bujur": "95.3"},
    {"provinsi": "Papua", "kota": "Jayapura", "wilayah": "Maluku & Papua", "lintang": "-2.5", "bujur": "140.7"},
]
# 25 Desember 16.30 UTC: di Banda Aceh masih tanggal 25, di Jayapura sudah 26.
SEKARANG = datetime(2026, 12, 25, 16, 30, tzinfo=timezone.utc)


def lokasi(offset_jam, *hari):
    return {"utc_offset_seconds": offset_jam * 3600, "hourly": gabung(*[jam(t, v) for t, v in hari])}


class Pembaruan(unittest.TestCase):
    def test_hari_selesai_dihitung_menurut_waktu_setempat(self):
        def fetch(cities, past_days):
            hari = [("2026-12-24", 10), ("2026-12-25", 20)]
            return [lokasi(7, *hari), lokasi(9, *hari)]

        rows = pantau.update(KOTA, {}, fetch, SEKARANG)
        self.assertEqual(
            sorted(rows),
            [("2026-12-24", "Banda Aceh"), ("2026-12-24", "Jayapura"), ("2026-12-25", "Jayapura")],
        )

    def test_nilai_baru_menimpa_dan_riwayat_lama_tetap(self):
        lama = {("2026-01-01", "Jayapura"): (9.0, 9.0), ("2026-12-24", "Jayapura"): (1.0, 1.0)}

        def fetch(cities, past_days):
            return [lokasi(7, ("2026-12-24", 10)), lokasi(9, ("2026-12-24", 10))]

        rows = pantau.update(KOTA, lama, fetch, SEKARANG)
        self.assertEqual(rows[("2026-12-24", "Jayapura")], (10.0, 10.0))
        self.assertEqual(rows[("2026-01-01", "Jayapura")], (9.0, 9.0))

    def test_jawaban_tidak_lengkap_ditolak(self):
        with self.assertRaises(ValueError):
            pantau.update(KOTA, {}, lambda c, p: [lokasi(7, ("2026-12-24", 1))], SEKARANG)

    def test_tanpa_satu_pun_hari_lengkap_ditolak(self):
        kosong = lambda c, p: [lokasi(7, ("2026-12-24", None)), lokasi(9, ("2026-12-24", None))]
        with self.assertRaises(ValueError):
            pantau.update(KOTA, {}, kosong, SEKARANG)


class Ekspor(unittest.TestCase):
    def test_bentuk_untuk_dashboard(self):
        rows = {
            ("2025-01-01", "Banda Aceh"): (1.0, 2.0),
            ("2026-12-23", "Banda Aceh"): (3.0, 4.0),
            ("2026-12-24", "Banda Aceh"): (5.0, 6.0),
        }
        data = pantau.export(rows, KOTA)
        self.assertEqual(data["sampai"], "2026-12-24")
        self.assertEqual(data["batas"]["pm25"], {"who": 15, "nasional": 55})
        self.assertEqual(data["batas"]["pm10"], {"who": 45, "nasional": 75})
        aceh = data["kota"][0]
        self.assertEqual(aceh["nama"], "Banda Aceh")
        self.assertEqual((aceh["wilayah"], aceh["lintang"], aceh["bujur"]), ("Sumatera", 5.5, 95.3))
        # Hanya 365 hari terakhir.
        self.assertEqual(aceh["hari"], [["2026-12-23", 3.0, 4.0], ["2026-12-24", 5.0, 6.0]])
        self.assertEqual(data["kota"][1]["hari"], [])


class DaftarKota(unittest.TestCase):
    def test_38_kota_dengan_wilayah_dan_koordinat_di_indonesia(self):
        with open(Path(pantau.__file__).parent / "cities.csv", encoding="utf-8", newline="") as f:
            kota = list(csv.DictReader(f))
        self.assertEqual(len(kota), 38)
        jumlah = Counter(k.get("wilayah") for k in kota)
        self.assertEqual(
            jumlah,
            {"Sumatera": 10, "Jawa": 6, "Bali & Nusa Tenggara": 3,
             "Kalimantan": 5, "Sulawesi": 6, "Maluku & Papua": 8},
        )
        for k in kota:
            self.assertTrue(-11.5 < float(k["lintang"]) < 6.5 and 94 < float(k["bujur"]) < 142, k)


if __name__ == "__main__":
    unittest.main()
