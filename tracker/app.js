const BOAT_STORAGE_KEY = 'doom_tracer_boat_number';
const TARGET_STORAGE_KEY = 'doom_tracer_targets_v2';

let activeBoat = null;
let targetCoords = null; // { lat, lng } or null
let userPos = null;
let map = null;
let targetCircle = null;
let userMarker = null;
let watchId = null;

const boatPanel = document.getElementById('boat-panel');
const radarPanel = document.getElementById('radar-panel');
const boatLabel = document.getElementById('boat-label');
const locStatus = document.getElementById('loc-status');
const distReadout = document.getElementById('dist-readout');
const bearingReadout = document.getElementById('bearing-readout');
const noLocOverlay = document.getElementById('no-loc-overlay');
const boatError = document.getElementById('boat-error');

function initMap() {
  if (map) return;
  map = L.map('tracker-map', { zoomControl: true, attributionControl: false }).setView([20.5937, 78.9629], 4);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20 }).addTo(map);
}

function getLocalTargets() {
  try {
    return JSON.parse(localStorage.getItem(TARGET_STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveLocalTarget(boatNum, lat, lng) {
  const all = getLocalTargets();
  all[String(boatNum)] = { lat, lng };
  localStorage.setItem(TARGET_STORAGE_KEY, JSON.stringify(all));
}

function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const dist = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  const brg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { dist: Math.round(dist), brg: Math.round(brg) };
}

function renderState() {
  boatLabel.textContent = `SAILBOAT #${activeBoat}`;
  initMap();

  if (!targetCoords) {
    noLocOverlay.classList.remove('hidden');
    noLocOverlay.style.display = 'flex';
    locStatus.textContent = 'Location not registered';
    locStatus.style.color = '#eab308';
    bearingReadout.textContent = '--°';
    if (targetCircle) {
      map.removeLayer(targetCircle);
      targetCircle = null;
    }
    return;
  }

  noLocOverlay.classList.add('hidden');
  noLocOverlay.style.display = 'none';
  locStatus.textContent = `Target Locked • 5m Relic Zone`;
  locStatus.style.color = '#10b981';

  if (targetCircle) map.removeLayer(targetCircle);
  targetCircle = L.circle([targetCoords.lat, targetCoords.lng], {
    radius: 5,
    color: '#10b981',
    weight: 2,
    fillColor: '#10b981',
    fillOpacity: 0.25,
  }).addTo(map);

  if (userPos) {
    const { dist, brg } = haversine(userPos.lat, userPos.lng, targetCoords.lat, targetCoords.lng);
    distReadout.textContent =
      dist <= 5 ? `WITHIN 5M ZONE (${dist}m) — SEARCH AREA` : `Distance: ${dist}m (±${userPos.acc}m)`;
    distReadout.style.color = dist <= 5 ? '#eab308' : '#10b981';
    bearingReadout.textContent = `${brg}°`;
    if (userMarker) map.removeLayer(userMarker);
    userMarker = L.circleMarker([userPos.lat, userPos.lng], {
      radius: 7,
      color: '#38bdf8',
      fillColor: '#38bdf8',
      fillOpacity: 0.9,
    }).addTo(map);
  } else {
    bearingReadout.textContent = '--°';
    map.setView([targetCoords.lat, targetCoords.lng], 18);
  }
}

async function loadBoatTarget(boatNum) {
  targetCoords = null;
  try {
    const res = await fetch(`/api/team-target?boat=${encodeURIComponent(boatNum)}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (
        data.registered !== false &&
        typeof data.target_lat === 'number' &&
        typeof data.target_lng === 'number'
      ) {
        targetCoords = { lat: data.target_lat, lng: data.target_lng };
        saveLocalTarget(boatNum, targetCoords.lat, targetCoords.lng);
      }
    }
  } catch {
    // Offline / static host fallback: only check explicitly saved target for THIS boat number
  }

  if (!targetCoords) {
    const saved = getLocalTargets()[String(boatNum)];
    if (saved && typeof saved.lat === 'number' && typeof saved.lng === 'number') {
      targetCoords = saved;
    }
  }

  renderState();
  if (targetCoords && map) {
    map.setView([targetCoords.lat, targetCoords.lng], 18);
  }
}

function startGps() {
  if (!('geolocation' in navigator)) {
    distReadout.textContent = 'GPS unavailable on this device';
    return;
  }
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      userPos = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        acc: Math.round(pos.coords.accuracy || 0),
      };
      if (!targetCoords) {
        distReadout.textContent = `GPS active (±${userPos.acc}m) • waiting for boat target`;
      }
      renderState();
    },
    (err) => {
      distReadout.textContent = `GPS error: ${err.message}`;
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
  );
}

async function activateBoat(boatNum) {
  activeBoat = boatNum;
  localStorage.setItem(BOAT_STORAGE_KEY, String(boatNum));
  boatPanel.classList.add('hidden');
  radarPanel.classList.remove('hidden');
  initMap();
  setTimeout(() => map && map.invalidateSize(), 150);
  await loadBoatTarget(boatNum);
  startGps();
}

document.getElementById('boat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const val = parseInt(document.getElementById('in-boat').value, 10);
  if (!val || val < 1 || val > 5) {
    boatError.textContent = 'Enter a valid Sailboat Number from 1 to 5.';
    return;
  }
  boatError.textContent = '';
  await activateBoat(val);
});

document.getElementById('btn-change-boat').addEventListener('click', () => {
  localStorage.removeItem(BOAT_STORAGE_KEY);
  activeBoat = null;
  targetCoords = null;
  radarPanel.classList.add('hidden');
  boatPanel.classList.remove('hidden');
});

document.getElementById('btn-refresh').addEventListener('click', () => {
  if (activeBoat) loadBoatTarget(activeBoat);
});

document.getElementById('btn-set-tgt').addEventListener('click', () => {
  if (!activeBoat) return;
  const applyCoords = (lat, lng) => {
    targetCoords = { lat, lng };
    saveLocalTarget(activeBoat, lat, lng);
    renderState();
    if (map) map.setView([lat, lng], 19);
  };
  if (userPos) {
    applyCoords(userPos.lat, userPos.lng);
  } else if ('geolocation' in navigator) {
    distReadout.textContent = 'Acquiring GPS to set target...';
    navigator.geolocation.getCurrentPosition(
      (pos) => applyCoords(pos.coords.latitude, pos.coords.longitude),
      (err) => {
        distReadout.textContent = `GPS error: ${err.message}`;
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }
});

// Auto-restore persisted Sailboat Number on reload
window.addEventListener('load', () => {
  const savedBoat = parseInt(localStorage.getItem(BOAT_STORAGE_KEY) || '', 10);
  if (savedBoat >= 1 && savedBoat <= 5) {
    activateBoat(savedBoat);
  }
});
