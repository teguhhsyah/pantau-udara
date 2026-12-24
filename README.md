# Pantau Udara Indonesia

Perkiraan harian **PM2.5** dan **PM10** di 38 ibu kota provinsi, dibandingkan dengan pedoman WHO dan
baku mutu nasional. Data diperbarui otomatis oleh GitHub Actions.

**Buka dashboard: https://teguhhsyah.github.io/pantau-udara/**

*Daily modelled PM2.5/PM10 for Indonesia's 38 provincial capitals, compared with WHO and national limits.*

> **Ini perkiraan model, bukan hasil ukur stasiun.** Sumbernya model atmosfer CAMS Global dengan kisi
> sekitar 45 km. Jangan dipakai sebagai penilaian resmi kepatuhan atau dasar keputusan kesehatan.

## Isi

| Berkas | Fungsi |
|---|---|
| `cities.csv` | 38 kota dan koordinatnya (dari layanan geocoding Open-Meteo) |
| `pantau.py` | mengambil data, menghitung rata-rata harian |
| `data/daily.csv` | riwayat: `tanggal,kota,pm25,pm10` (µg/m³) |
| `site/` | dashboard: peta, peringkat, filter wilayah, dan grafik (HTML, CSS, JavaScript) |

## Menjalankan di komputer

Butuh Python 3, tanpa pustaka tambahan.

```sh
python3 -m unittest discover -s tests
python3 pantau.py
python3 -m http.server -d site 8000     # buka http://localhost:8000
```

## Cara menghitung

- Rata-rata harian dihitung dari 24 nilai per jam, menurut waktu setempat tiap kota.
- Hari yang belum selesai atau datanya bolong tidak dipakai.
- Beberapa hari terakhir diambil ulang setiap kali, karena sumber bisa merevisi nilainya.

| Batas rata-rata 24 jam (µg/m³) | PM2.5 | PM10 |
|---|---|---|
| Pedoman WHO 2021 | 15 | 45 |
| Baku mutu nasional, PP 22/2021 Lampiran VII | 55 | 75 |

## Sumber dan lisensi

- Peta: [Leaflet](https://leafletjs.com/) dengan ubin [OpenStreetMap](https://www.openstreetmap.org/copyright).
- Data: [Copernicus Atmosphere Monitoring Service (CAMS)](https://atmosphere.copernicus.eu/) melalui
  [Open-Meteo.com](https://open-meteo.com/), lisensi [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Nilai per jam dirata-ratakan per hari oleh proyek ini.
- API gratis Open-Meteo hanya untuk pemakaian **non-komersial**.
- Kode: [MIT](LICENSE).
