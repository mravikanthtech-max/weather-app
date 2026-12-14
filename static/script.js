const $ = id => document.getElementById(id);
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
let here = { name: 'Bengaluru', lat: 12.97, lon: 77.59, live: true };
let liveNote = 'Finding your location...';
let nearby = [];
let requestId = 0;
let shownKey = '';

function make(tag, text = '', className = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

async function getJSON(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

function sky(code) {
  if (code === 0) return '☀️ Clear';
  if (code <= 3) return '⛅ Cloudy';
  if (code <= 48) return '🌫️ Fog';
  if (code <= 67 || (code >= 80 && code <= 82)) return '🌧️ Rain';
  if (code <= 86) return '❄️ Snow';
  return '⛈️ Storm';
}

function theme(code, isDay) {
  if (isDay === 0) return 'night';
  if (code >= 51) return 'rain';
  return code >= 2 ? 'cloud' : 'day';
}

const openCity = c =>
  location.hash = c.live ? '' : encodeURIComponent(`${c.lat},${c.lon},${c.name}`);

// ---------- Home cards ----------
function distance(a, b) {
  const r = x => x * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 +
    Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

async function loadCards() {
  const origin = here;
  try {
    const cities = await getJSON('/static/cities.json');
    const others = cities
      .filter(c => distance(here, c) > 10)
      .sort((a, b) => distance(here, a) - distance(here, b));
    const list = [here, ...others.slice(0, 5)];
    const data = await getJSON(`${FORECAST}?latitude=${list.map(c => c.lat)}` +
      `&longitude=${list.map(c => c.lon)}&current=temperature_2m,weather_code,is_day`);
    if (origin !== here) return; // a newer location arrived
    nearby = list.map((c, i) => ({ ...c, ...[data].flat()[i].current }));
    drawCards();
  } catch (err) {
    $('status').textContent = 'Could not load cities. Check your internet.';
  }
}

function drawCards() {
  const tests = {
    all: () => true,
    rain: c => sky(c.weather_code).includes('Rain') || c.weather_code >= 95,
    hot: c => c.temperature_2m >= 30,
    cool: c => c.temperature_2m < 22
  };
  const shown = nearby.filter(tests[$('filter').value]);
  const mine = nearby.find(c => c.live);
  if (mine && location.hash === '#cities')
    document.body.dataset.sky = theme(mine.weather_code, mine.is_day);
  $('cards').replaceChildren(...shown.map(c => {
    const card = make('button', '', `city ${theme(c.weather_code, c.is_day)}`);
    card.append(make('span', c.name),
      make('strong', `${Math.round(c.temperature_2m)}°`),
      make('span', sky(c.weather_code)));
    if (c.live) {
      card.style.gridColumn = '1 / -1';
      card.append(make('span', liveNote));
    }
    card.onclick = () => openCity(c);
    return card;
  }));
  if (!shown.length) $('cards').textContent = 'No cities match this filter.';
}

// ---------- Detail page ----------
function tile(title, note, value, visual = '') {
  const box = make('div', '', 'metric');
  const extra = make('div');
  extra.innerHTML = visual; // only our own markup built from numbers
  box.append(make('span', title), make('p', note), extra, make('strong', value));
  return box;
}

const bar = (percent, kind) =>
  `<div class="bar ${kind}"><i style="left:${Math.min(percent, 100)}%"></i></div>`;

const pick = (value, limits) =>
  (limits.find(l => value <= l[0]) || limits[limits.length - 1])[1];

function compass(from, speed) {
  return `<div class="dial"><b>N</b><em style="transform:rotate(${Number(from)}deg)"></em>
    <span>${Math.round(speed)}<small>km/h</small></span></div>`;
}

function gauge(pressure) {
  const p = Math.max(0, Math.min(100, (pressure - 970) / 70 * 100));
  return `<div class="dial ring" style="--p:${p}%">
    <span>${Math.round(pressure)}<small>mb</small></span></div>`;
}

function hourly(w) {
  const h = w.hourly, step = 68;
  const sunset = w.daily.sunset.find(t => t > h.time[0]);
  let points = '';
  const columns = h.time.map((t, i) => {
    const col = make('div', '', 'hour');
    const icon = h.is_day[i] === 0 && h.weather_code[i] < 2
      ? '🌙' : sky(h.weather_code[i]).split(' ')[0];
    col.append(make('div', t.slice(11)), make('div', icon),
      make('small', `☂ ${h.precipitation_probability[i] ?? 0}%`));
    return col;
  });
  const temps = h.temperature_2m;
  const max = Math.max(...temps), range = max - Math.min(...temps) || 1;
  let dots = '';
  temps.forEach((v, i) => {
    const x = i * step + step / 2, y = 12 + (max - v) / range * 36;
    points += `${x},${y} `;
    dots += `<circle cx="${x}" cy="${y}" r="4"/><text x="${x}" y="${y + 22}">${Math.round(v)}°</text>`;
  });
  const strip = make('div', '', 'strip');
  strip.append(...columns);
  const chart = make('div');
  chart.innerHTML = `<svg width="${temps.length * step}" height="80">
    <polyline points="${points}"/>${dots}</svg>`;
  const note = make('p', sunset ? `🌅 Sunset at ${sunset.slice(11)}` : '', 'sunset');
  $('hours').replaceChildren(strip, chart, note);
  $('hourPanel').querySelector('h3').textContent =
    `${sky(w.current.weather_code).split(' ')[1]}. Low ${Math.round(w.daily.temperature_2m_min[0])}°C.`;
}

// India's CPCB scale: [name, API field, hours averaged, limits, divisor]
const POLLUTANTS = [
  ['PM2.5', 'pm2_5', 24, [0, 30, 60, 90, 120, 250, 380]],
  ['PM10', 'pm10', 24, [0, 50, 100, 250, 350, 430, 510]],
  ['NO2', 'nitrogen_dioxide', 24, [0, 40, 80, 180, 280, 400, 520]],
  ['SO2', 'sulphur_dioxide', 24, [0, 40, 80, 380, 800, 1600, 2100]],
  ['Ozone', 'ozone', 8, [0, 50, 100, 168, 208, 748, 1000]],
  ['CO', 'carbon_monoxide', 8, [0, 1, 2, 10, 17, 34, 50], 1000] // µg to mg
];
const INDEX = [0, 50, 100, 200, 300, 400, 500];

function indianAQI(hourly) {
  let worst = null;
  for (const [name, field, hours, limits, divisor = 1] of POLLUTANTS) {
    const values = (hourly?.[field] || []).slice(-hours).filter(v => v != null);
    if (!values.length) continue;
    const avg = values.reduce((sum, v) => sum + v, 0) / values.length / divisor;
    let i = 1;
    while (i < 6 && avg > limits[i]) i++;
    const value = Math.min(500, Math.round(INDEX[i - 1] +
      (avg - limits[i - 1]) / (limits[i] - limits[i - 1]) * (INDEX[i] - INDEX[i - 1])));
    if (!worst || value > worst.value) worst = { value, name };
  }
  return worst;
}

function showWeather(w, air) {
  const c = w.current;
  document.body.dataset.sky = theme(c.weather_code, c.is_day);
  $('now').replaceChildren(
    make('strong', `${Math.round(c.temperature_2m)}°`),
    make('span', sky(c.weather_code), 'condition'),
    make('span', `↑ ${Math.round(w.daily.temperature_2m_max[0])}° / ↓ ${Math.round(w.daily.temperature_2m_min[0])}°`),
    make('span', `Feels like ${Math.round(c.apparent_temperature)}°`));

  hourly(w);
  const uv = pick(Math.round(c.uv_index), [[2, 'Low'], [5, 'Moderate'],
    [7, 'High'], [10, 'Very high'], [99, 'Extreme']]);
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const from = c.wind_direction_10m;
  const aqi = indianAQI(air?.hourly);
  const km = c.visibility / 1000;

  $('metrics').replaceChildren(
    tile('🔆 UV index', `UV ${c.uv_index}`, uv, bar(c.uv_index / 11 * 100, 'uv')),
    tile('💧 Humidity', 'Right now', `${c.relative_humidity_2m}%`,
      bar(c.relative_humidity_2m, 'water')),
    tile('🌬️ Wind', `From the ${points[Math.round(from / 45) % 8]}`, '',
      compass(from, c.wind_speed_10m)),
    tile('🌡️ Dew point', pick(c.dew_point_2m,
      [[10, 'Dry air'], [16, 'Comfortable'], [21, 'Humid'], [99, 'Very humid']]),
      `${Math.round(c.dew_point_2m)}°`),
    tile('↕ Pressure', 'At sea level', '', gauge(c.pressure_msl)),
    tile('👁 Visibility', km >= 8 ? 'Good right now' : 'Reduced', `${km.toFixed(1)} km`),
    tile('🍃 AQI (India, estimate)', !aqi ? 'Not available' : `${pick(aqi.value,
      [[50, 'Good'], [100, 'Satisfactory'], [200, 'Moderate'], [300, 'Poor'],
        [400, 'Very poor'], [500, 'Severe']])}. Mainly ${aqi.name}`,
      aqi ? aqi.value : '--', aqi ? bar(aqi.value / 5, 'uv') : ''),
    tile('🌇 Sunset', 'Local time', w.daily.sunset[0].slice(11)));
}

async function loadWeather(lat, lon) {
  const id = ++requestId;
  const key = `weather4:${lat},${lon}`;
  if (key !== shownKey) { // blank the page only for a different place
    shownKey = key;
    ['now', 'hours', 'metrics'].forEach(x => $(x).replaceChildren());
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved) showWeather(saved.w, saved.air);
    } catch (e) { /* ignore a bad cache */ }
  }

  $('status').textContent = 'Updating...';
  const place = `latitude=${lat}&longitude=${lon}&timezone=auto`;
  try {
    const [w, air] = await Promise.all([
      getJSON(`${FORECAST}?${place}&current=temperature_2m,relative_humidity_2m,` +
        'wind_speed_10m,wind_direction_10m,uv_index,weather_code,is_day,apparent_temperature,' +
        'dew_point_2m,pressure_msl,visibility' +
        '&hourly=temperature_2m,weather_code,is_day,precipitation_probability&forecast_hours=24&daily=sunset,temperature_2m_max,temperature_2m_min'),
      getJSON('https://air-quality-api.open-meteo.com/v1/air-quality?' +
        `${place}&past_hours=23&forecast_hours=1&hourly=` +
        POLLUTANTS.map(p => p[1])).catch(() => null)
    ]);
    if (id !== requestId) return; // user already opened another city
    showWeather(w, air);
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    $('status').textContent = `Updated ${time}${location.hash ? '' : ` · ${liveNote}`}`;
    try { localStorage.setItem(key, JSON.stringify({ w, air })); } catch (e) { /* storage full */ }
  } catch (err) {
    if (id === requestId)
      $('status').textContent = 'Could not update. Check your internet.';
  }
}

// ---------- Search and history ----------
function chips(box, cities, onPick) {
  $(box).replaceChildren(...cities.map(c => {
    const b = make('button', c.label || c.name);
    b.onclick = () => onPick(c);
    return b;
  }));
}

async function saveHistory(city) {
  try {
    const options = city && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(city)
    };
    chips('history', await getJSON('/api/history', options), openCity);
  } catch (e) { /* history is optional */ }
}

$('searchForm').onsubmit = async e => {
  e.preventDefault();
  $('status').textContent = 'Searching...';
  try {
    const data = await getJSON('https://geocoding-api.open-meteo.com/v1/search' +
      `?count=5&name=${encodeURIComponent($('search').value.trim())}`);
    const found = (data.results || []).map(r => ({
      name: r.name, lat: r.latitude, lon: r.longitude,
      label: [r.name, r.admin1, r.country].filter(Boolean).join(', ')
    }));
    chips('results', found, c => { saveHistory(c); openCity(c); });
    $('status').textContent = found.length ? '' : 'City not found.';
  } catch (err) {
    $('status').textContent = 'Search failed. Check your internet.';
  }
};

// ---------- Navigation and live location ----------
function route() {
  const hash = decodeURIComponent(location.hash.slice(1));
  const list = hash === 'cities';
  $('home').hidden = !list;
  $('detail').hidden = list;
  $('status').textContent = '';
  if (list) { requestId++; if (nearby.length) drawCards(); return; }
  const [lat, lon, ...name] = hash
    ? hash.split(',')
    : [here.lat.toFixed(3), here.lon.toFixed(3), here.name];
  $('cityName').textContent = name.join(',');
  loadWeather(lat, lon);
}

function locationFailed(message) {
  liveNote = message;
  loadCards();
  if (!location.hash) route();
}

function locate() {
  if (!navigator.geolocation)
    return locationFailed('Location not supported. Showing default city.');
  let last;
  navigator.geolocation.watchPosition(async pos => {
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    if (last && distance(last, { lat, lon }) < 0.5) return; // barely moved
    last = { lat, lon };
    let name = 'Your location';
    try {
      const p = await getJSON('https://api.bigdatacloud.net/data/' +
        `reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
      name = p.locality || p.city || name;
    } catch (e) { /* keep the default name */ }
    liveNote = `📍 Live location (within about ${Math.round(accuracy)} m)`;
    here = { name, lat, lon, live: true };
    loadCards();
    if (!location.hash) route();
  }, err => {
    if (!last) locationFailed(err.code === 1
      ? 'Location blocked. Showing default city.'
      : 'Location not found. Showing default city.');
  }, { enableHighAccuracy: true, timeout: 15000 });
}

$('filter').onchange = drawCards;
window.addEventListener('hashchange', route);
function refresh() {
  if (document.hidden) return; // save data while the app is in the background
  if (location.hash === '#cities') loadCards();
  else route();
}
setInterval(refresh, 2 * 60 * 1000);
document.addEventListener('visibilitychange', refresh);
route();
loadCards();
locate();
saveHistory();
