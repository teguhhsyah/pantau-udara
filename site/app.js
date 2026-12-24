const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const svg = (tag, attrs, text) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text !== undefined) n.textContent = text; return n; };
const utc = s => new Date(s + 'T00:00:00Z');
const tanggal = (s, month = 'long') => utc(s).toLocaleDateString('id-ID', { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' });
const angka = v => v.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Ambang antara memakai target antara (interim target) WHO.
const SKALA = {
  pm25: [[15, 'var(--c0)', '≤15 pedoman WHO'], [25, 'var(--c1)', '15–25'], [37.5, 'var(--c2)', '25–37,5'],
         [55, 'var(--c3)', '37,5–55'], [Infinity, 'var(--bad)', '>55 melebihi baku mutu nasional']],
  pm10: [[45, 'var(--c0)', '≤45 pedoman WHO'], [50, 'var(--c1)', '45–50'], [75, 'var(--c2)', '50–75'],
         [Infinity, 'var(--bad)', '>75 melebihi baku mutu nasional']],
};
const WILAYAH = ['Seluruh Indonesia', 'Sumatera', 'Jawa', 'Bali & Nusa Tenggara', 'Kalimantan', 'Sulawesi', 'Maluku & Papua'];

let data, dates, map, timer;
const markers = new Map();
const state = { p: 'pm25', i: 0, region: WILAYAH[0], city: null, q: '' };

const column = () => state.p === 'pm25' ? 1 : 2;
const color = v => v === undefined ? 'var(--muted)' : SKALA[state.p].find(s => v <= s[0])[1];
const value = city => city.byDate.get(dates[state.i])?.[column()];
const inRegion = city => state.region === WILAYAH[0] || city.wilayah === state.region;
const visible = () => data.kota.filter(inRegion);

function card(label, big, note, tint) {
  const c = el('div', 'panel card');
  const v = el('div', 'value', big);
  if (tint) v.style.color = tint;
  c.append(el('div', 'label', label), v, el('div', 'note muted', note));
  return c;
}

function renderCards(rows) {
  if (!rows.length) { $('cards').replaceChildren(card('Tidak ada data', '–', 'pada tanggal ini')); return; }
  const limit = data.batas[state.p];
  const mean = rows.reduce((s, r) => s + r.v, 0) / rows.length;
  const above = rows.filter(r => r.v > limit.who).length;
  const top = rows[0], low = rows[rows.length - 1];
  $('cards').replaceChildren(
    card(`Rata-rata ${rows.length} kota`, angka(mean), 'µg/m³', color(mean)),
    card('Di atas pedoman WHO', `${above} / ${rows.length}`, `${rows.filter(r => r.v > limit.nasional).length} melebihi baku mutu nasional`),
    card('Tertinggi', angka(top.v), top.city.nama, color(top.v)),
    card('Terendah', angka(low.v), low.city.nama, color(low.v)),
  );
}

function renderList(rows) {
  const max = Math.max(data.batas[state.p].nasional, ...rows.map(r => r.v));
  const q = state.q.toLowerCase();
  const items = [];
  rows.forEach((r, n) => {
    if (q && !`${r.city.nama} ${r.city.provinsi}`.toLowerCase().includes(q)) return;
    const button = el('button');
    button.type = 'button';
    button.setAttribute('aria-current', r.city === state.city);
    const bar = el('span', 'bar');
    bar.style.width = `${r.v / max * 100}%`;
    bar.style.background = color(r.v);
    button.append(el('span', 'rank', n + 1), el('span', '', r.city.nama), el('span', 'val', angka(r.v)), bar);
    button.onclick = () => choose(r.city, true);
    const li = el('li'); li.append(button); items.push(li);
  });
  $('list').replaceChildren(...(items.length ? items : [el('li', 'muted', 'Tidak ditemukan.')]));
}

function tooltip(city) {
  const v = value(city);
  const box = el('div');
  box.append(el('strong', '', city.nama), el('div', '', city.provinsi),
             el('div', '', v === undefined ? 'Tidak ada data' : `${state.p === 'pm25' ? 'PM2.5' : 'PM10'}: ${angka(v)} µg/m³`));
  return box;
}

function renderMap() {
  if (!map) return;
  for (const city of data.kota) {
    const marker = markers.get(city);
    const v = value(city), on = inRegion(city), chosen = city === state.city;
    marker.setStyle({ fillColor: color(v), color: chosen ? 'var(--text)' : '#fff', weight: chosen ? 3 : 1.5,
                      fillOpacity: on ? .92 : .2, opacity: on ? 1 : .25 });
    const size = innerWidth < 600 ? .55 : 1; // layar sempit: titik kecil supaya tidak bertumpuk
    marker.setRadius((7 + Math.min(10, (v || 0) / data.batas[state.p].nasional * 10) + (chosen ? 2 : 0)) * size);
    marker.setTooltipContent(tooltip(city));
    if (chosen) marker.bringToFront();
  }
}

function focusRegion() {
  if (!map) return;
  map.fitBounds(L.latLngBounds(visible().map(c => [c.lintang, c.bujur])), { padding: [28, 28], maxZoom: 8, animate: false });
}

function renderDetail() {
  const city = state.city, limit = data.batas[state.p], col = column(), end = dates[state.i];
  const days = city.hari.filter(h => h[0] <= end).slice(-90);
  const since = new Date(utc(end) - 29 * 864e5).toISOString().slice(0, 10);
  const recent = days.filter(h => h[0] >= since);
  $('title').textContent = city.nama;
  $('subtitle').textContent = `${city.provinsi} · ${city.wilayah}`;
  const stat = (label, big, tint) => { const d = el('div'); const dd = el('dd', '', big); if (tint) dd.style.color = tint; d.append(el('dt', '', label), dd); return d; };
  const now = value(city);
  const mean = recent.length ? recent.reduce((s, h) => s + h[col], 0) / recent.length : undefined;
  $('stats').replaceChildren(
    stat(tanggal(end, 'short'), now === undefined ? '–' : angka(now), color(now)),
    stat('Rata-rata 30 hari', mean === undefined ? '–' : angka(mean), color(mean)),
    stat('Hari di atas WHO (30 hari)', `${recent.filter(h => h[col] > limit.who).length} / ${recent.length}`),
    stat('Hari di atas nasional', String(recent.filter(h => h[col] > limit.nasional).length)),
  );
  if (!days.length) { $('chart').replaceChildren(el('p', 'muted', 'Tidak ada data.')); return; }

  const W = Math.max(320, $('chart').clientWidth), H = 240, l = 36, r = 8, t = 10, b = 24;
  const top = Math.max(limit.nasional, ...days.map(d => d[col])) * 1.1;
  const t0 = +utc(days[0][0]), span = Math.max(1, +utc(end) - t0);
  const x = s => l + (+utc(s) - t0) / span * (W - l - r);
  const y = v => t + (1 - v / top) * (H - t - b);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Grafik harian ${city.nama}` });
  const text = (content, attrs) => root.append(svg('text', { 'font-size': 12, fill: 'var(--muted)', ...attrs }, content));
  for (const [v, tint] of [[limit.who, 'var(--c0)'], [limit.nasional, 'var(--bad)']]) {
    root.append(svg('line', { x1: l, x2: W - r, y1: y(v), y2: y(v), stroke: tint, 'stroke-dasharray': '6 5' }));
    text(v, { x: l - 6, y: y(v) + 4, 'text-anchor': 'end' });
  }
  const line = days.map(d => `${x(d[0])},${y(d[col])}`).join(' ');
  root.append(svg('polygon', { points: `${x(days[0][0])},${y(0)} ${line} ${x(days[days.length - 1][0])},${y(0)}`, fill: 'var(--accent)', opacity: .12 }));
  root.append(svg('polyline', { points: line, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  for (const d of days) {
    const dot = svg('circle', { cx: x(d[0]), cy: y(d[col]), r: d[0] === end ? 6 : 3, fill: color(d[col]) });
    dot.append(svg('title', {}, `${tanggal(d[0])}: ${angka(d[col])} µg/m³`));
    root.append(dot);
  }
  text(tanggal(days[0][0], 'short'), { x: l, y: H - 5 });
  text(tanggal(end, 'short'), { x: W - r, y: H - 5, 'text-anchor': 'end' });
  $('chart').replaceChildren(root);
}

function render() {
  const rows = visible().map(city => ({ city, v: value(city) })).filter(r => r.v !== undefined).sort((a, b) => b.v - a.v);
  $('datelabel').textContent = tanggal(dates[state.i]);
  $('legend').replaceChildren(...SKALA[state.p].map(([, tint, label]) => {
    const li = el('li'); const dot = el('span', 'dot'); dot.style.background = tint; li.append(dot, label); return li;
  }));
  renderCards(rows);
  renderList(rows);
  renderMap();
  renderDetail();
}

function choose(city, pan) {
  state.city = city;
  render();
  if (pan && map) map.panTo([city.lintang, city.bujur]);
}

function stop() { clearInterval(timer); timer = undefined; $('play').textContent = '▶'; }

function play() {
  if (timer) return stop();
  if (state.i === dates.length - 1) state.i = Math.max(0, dates.length - 30);
  $('play').textContent = '❚❚';
  timer = setInterval(() => {
    $('date').value = state.i;
    render();
    if (state.i === dates.length - 1) stop(); else state.i++;
  }, 500);
}

function initMap() {
  // Peta memakai pustaka luar; kalau gagal dimuat, daftar dan grafik tetap jalan.
  if (!window.L) { $('map').replaceChildren(el('p', 'muted', 'Peta tidak bisa dimuat.')); return; }
  map = L.map('map', { scrollWheelZoom: false, zoomSnap: .25 });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 12, minZoom: 3, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  for (const city of data.kota) {
    const marker = L.circleMarker([city.lintang, city.bujur], { radius: 9 }).addTo(map);
    marker.bindTooltip('', { direction: 'top' });
    marker.on('click', () => choose(city));
    markers.set(city, marker);
  }
}

function start(json) {
  data = json;
  for (const city of data.kota) city.byDate = new Map(city.hari.map(h => [h[0], h]));
  dates = [...new Set(data.kota.flatMap(c => c.hari.map(h => h[0])))].sort().slice(-90);
  state.i = dates.length - 1;
  state.city = data.kota.filter(c => value(c) !== undefined).sort((a, b) => value(b) - value(a))[0];

  $('until').textContent = `Data sampai ${tanggal(data.sampai)}.`;
  if ((Date.now() - utc(data.sampai)) / 864e5 > 3.5) {
    $('status').textContent = `Perhatian: data belum diperbarui sejak ${tanggal(data.sampai)}.`;
  } else $('status').hidden = true;
  $('app').hidden = false;

  Object.assign($('date'), { min: 0, max: dates.length - 1, value: state.i });
  $('date').oninput = e => { stop(); state.i = +e.target.value; render(); };
  $('play').onclick = play;
  $('search').oninput = e => { state.q = e.target.value; render(); };
  for (const button of $('pollutant').children) button.onclick = () => {
    state.p = button.dataset.p;
    for (const other of $('pollutant').children) other.setAttribute('aria-pressed', other === button);
    render();
  };
  $('regions').replaceChildren(...WILAYAH.map(name => {
    const button = el('button', '', name);
    button.type = 'button';
    button.setAttribute('aria-pressed', name === state.region);
    button.onclick = () => {
      state.region = name;
      for (const other of $('regions').children) other.setAttribute('aria-pressed', other === button);
      if (!inRegion(state.city)) state.city = visible().sort((a, b) => (value(b) || 0) - (value(a) || 0))[0];
      render();
      focusRegion();
    };
    return button;
  }));

  initMap();
  focusRegion();
  render();
  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; renderDetail(); } });
}

fetch('data.json', { cache: 'no-store' })
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(start)
  .catch(error => { console.error(error); $('status').hidden = false; $('status').textContent = 'Data tidak bisa dimuat. Coba muat ulang halaman.'; });
