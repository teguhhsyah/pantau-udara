"""Mengambil perkiraan kualitas udara harian untuk ibu kota provinsi di Indonesia.

Sumber: model CAMS Global melalui Open-Meteo (CC BY 4.0). Ini hasil model dengan
kisi sekitar 45 km, BUKAN pengukuran stasiun pemantau.
"""

import csv
import json
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

API = "https://air-quality-api.open-meteo.com/v1/air-quality"
ROOT = Path(__file__).parent
MAX_PAST_DAYS = 92

# Rata-rata 24 jam dalam µg/m³: pedoman WHO 2021 dan PP 22/2021 Lampiran VII.
LIMITS = {
    "pm25": {"who": 15, "nasional": 55},
    "pm10": {"who": 45, "nasional": 75},
}


def daily_means(hourly, today):
    """{tanggal: (pm25, pm10)} hanya untuk hari yang sudah lewat dan lengkap 24 jam."""
    days = {}
    for stamp, pm25, pm10 in zip(hourly["time"], hourly["pm2_5"], hourly["pm10"]):
        if pm25 is not None and pm10 is not None:
            days.setdefault(stamp[:10], []).append((pm25, pm10))
    return {
        day: (round(sum(a for a, _ in v) / 24, 1), round(sum(b for _, b in v) / 24, 1))
        for day, v in days.items()
        if day < today and len(v) == 24
    }


def read_rows(path):
    """{(tanggal, kota): (pm25, pm10)}"""
    if not Path(path).exists():
        return {}
    with open(path, encoding="utf-8", newline="") as f:
        return {
            (r["tanggal"], r["kota"]): (float(r["pm25"]), float(r["pm10"]))
            for r in csv.DictReader(f)
        }


def write_rows(path, rows):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(["tanggal", "kota", "pm25", "pm10"])
        for (day, city), values in sorted(rows.items()):
            out.writerow([day, city, *values])


def days_to_fetch(rows, today):
    """Cukup untuk menutup celah sejak data terakhir, plus sedikit untuk revisi."""
    if not rows:
        return MAX_PAST_DAYS
    latest = date.fromisoformat(max(day for day, _ in rows))
    return min(MAX_PAST_DAYS, max(5, (today - latest).days + 3))


def fetch(cities, past_days, attempts=3):
    query = urllib.parse.urlencode(
        {
            "latitude": ",".join(c["lintang"] for c in cities),
            "longitude": ",".join(c["bujur"] for c in cities),
            "hourly": "pm2_5,pm10",
            "timezone": "auto",
            "past_days": past_days,
            "forecast_days": 1,
        }
    )
    for attempt in range(1, attempts + 1):
        try:
            with urllib.request.urlopen(f"{API}?{query}", timeout=60) as response:
                data = json.load(response)
            return data if isinstance(data, list) else [data]
        except OSError:
            if attempt == attempts:
                raise
            time.sleep(10 * attempt)


def update(cities, rows, fetch, now):
    """Mengembalikan riwayat baru. Gagal keras daripada menyimpan data setengah jadi."""
    locations = fetch(cities, days_to_fetch(rows, now.date()))
    if len(locations) != len(cities):
        raise ValueError(f"diminta {len(cities)} kota, diterima {len(locations)}")
    new = {}
    for city, location in zip(cities, locations):
        local = now + timedelta(seconds=location["utc_offset_seconds"])
        means = daily_means(location["hourly"], local.date().isoformat())
        for day, values in means.items():
            new[(day, city["kota"])] = values
    if not new:
        raise ValueError("tidak ada satu pun hari lengkap dari sumber data")
    return {**rows, **new}


def export(rows, cities):
    last = max(day for day, _ in rows)
    first = (date.fromisoformat(last) - timedelta(days=364)).isoformat()
    history = {}
    for (day, city), values in sorted(rows.items()):
        if day >= first:
            history.setdefault(city, []).append([day, *values])
    return {
        "sampai": last,
        "batas": LIMITS,
        "kota": [
            {
                "nama": c["kota"],
                "provinsi": c["provinsi"],
                "wilayah": c["wilayah"],
                "lintang": float(c["lintang"]),
                "bujur": float(c["bujur"]),
                "hari": history.get(c["kota"], []),
            }
            for c in cities
        ],
    }


def main():
    with open(ROOT / "cities.csv", encoding="utf-8", newline="") as f:
        cities = list(csv.DictReader(f))
    path = ROOT / "data" / "daily.csv"
    rows = update(cities, read_rows(path), fetch, datetime.now(timezone.utc))
    write_rows(path, rows)
    data = export(rows, cities)
    (ROOT / "site" / "data.json").write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(f"{len(rows)} baris, data sampai {data['sampai']}.")


if __name__ == "__main__":
    main()
