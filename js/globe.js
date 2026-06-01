// Interactive orthographic globe for picking a race by clicking its circuit
// marker. Uses world-atlas TopoJSON + d3-geo. Supports drag-to-rotate and
// auto-spin. All path generation is delegated to d3.geoPath; styling is
// driven by CSS classes (.globe-sphere, .globe-graticule, .globe-country,
// .globe-marker).

import { state, on } from './state.js';
import { raceSummary } from './data.js';
import * as tip from './tooltip.js';

const WORLD_URL = 'data/countries-110m.json';
const SPHERE = { type: 'Sphere' };

let host, svg, gRoot, gSphere, gGraticule, gCountries, gMarkers, gPulse;
let projection, geoPath;
let world = null, countriesFeature = null, graticule = null;
let ds = null, onPickRace = null;

let markers = [];          // {raceId, lat, lng, country, ...}
let mode = 'season';       // 'season' | 'allTime'
let baseScale = 1;         // scale that fits the sphere to host; updated on resize
let zoomFactor = 1;        // user zoom multiplier, clamped to [MIN_ZOOM, MAX_ZOOM]
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 10;

let spinning = false, spinTimer = null, lastFrame = null;

// Modal DOM
let modalEl, allTimeChk, spinBtn, hintEl, selectionEl;

export async function init({ dataset, onPick }) {
  ds = dataset;
  onPickRace = onPick;

  modalEl = document.getElementById('globe-modal');
  allTimeChk = document.getElementById('globe-all-time');
  spinBtn = document.getElementById('globe-spin');
  hintEl = document.getElementById('globe-hint');
  selectionEl = document.getElementById('globe-selection');

  document.getElementById('open-globe').addEventListener('click', open);
  modalEl.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modalEl.classList.contains('hidden')) close();
  });
  allTimeChk.addEventListener('change', () => {
    mode = allTimeChk.checked ? 'allTime' : 'season';
    refreshMarkers();
  });
  spinBtn.addEventListener('click', toggleSpin);
  document.getElementById('globe-zoom-in').addEventListener('click', () => zoomBy(1.4, true));
  document.getElementById('globe-zoom-out').addEventListener('click', () => zoomBy(1 / 1.4, true));

  host = d3.select('#globe-host');
  svg = host.append('svg').attr('class', 'globe-svg');
  gRoot = svg.append('g').attr('class', 'globe-root');
  gSphere = gRoot.append('g');
  gGraticule = gRoot.append('g');
  gCountries = gRoot.append('g');
  gPulse = gRoot.append('g');
  gMarkers = gRoot.append('g');

  new ResizeObserver(() => resize()).observe(host.node());

  on('state:raceId', () => updateSelectedMarker());
  on('state:season', () => { if (mode === 'season') refreshMarkers(); });
}

async function loadWorld() {
  if (!graticule) graticule = d3.geoGraticule10();
  if (world) return;
  if (typeof topojson === 'undefined') {
    hintEl.textContent = 'topojson-client missing; country borders unavailable.';
    return;
  }
  try {
    world = await d3.json(WORLD_URL);
    countriesFeature = topojson.feature(world, world.objects.countries);
  } catch (err) {
    hintEl.textContent = 'Could not load world map. Markers still work on a blank globe.';
    console.error('[globe]', err);
  }
}

async function open() {
  modalEl.classList.remove('hidden');
  // Two rAFs so the modal is laid out before measuring host size.
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  resize();           // draw sphere + graticule with whatever we have
  await loadWorld(); // fetches countries on first open, cached after
  resize();           // draw countries
  refreshMarkers();
  rotateToSelected();
}

function close() {
  modalEl.classList.add('hidden');
  stopSpin();
  if (pulseTimer) { pulseTimer.stop(); pulseTimer = null; }
  gPulse && gPulse.selectAll('*').remove();
  tip.hide();
}

function resize() {
  if (modalEl.classList.contains('hidden')) return;
  const rect = host.node().getBoundingClientRect();
  const width = Math.max(300, rect.width || 600);
  const height = Math.max(300, rect.height || 500);
  svg.attr('viewBox', `0 0 ${width} ${height}`).attr('width', width).attr('height', height);

  baseScale = Math.min(width, height) / 2.2;
  if (!projection) {
    projection = d3.geoOrthographic()
      .clipAngle(90)
      .translate([width / 2, height / 2])
      .scale(baseScale * zoomFactor)
      .rotate([0, -10, 0]);
    geoPath = d3.geoPath(projection);

    svg.call(d3.drag()
      .on('start', stopSpin)
      .on('drag', (event) => {
        const k = 75 / projection.scale();
        const [lambda, phi] = projection.rotate();
        projection.rotate([lambda + event.dx * k, phi - event.dy * k]);
        redrawGeometry();
      }));

    svg.on('wheel', (event) => {
      event.preventDefault();
      zoomBy(Math.pow(1.0015, -event.deltaY), false);
    }, { passive: false });
  } else {
    projection.translate([width / 2, height / 2]).scale(baseScale * zoomFactor);
  }
  redrawGeometry();
}

function zoomBy(factor, animate) {
  const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomFactor * factor));
  if (next === zoomFactor) return;
  if (!animate) {
    zoomFactor = next;
    projection.scale(baseScale * zoomFactor);
    redrawGeometry();
    return;
  }
  const from = zoomFactor;
  const interp = d3.interpolateNumber(from, next);
  d3.transition('globe-zoom').duration(220).tween('zoom', () => t => {
    zoomFactor = interp(t);
    projection.scale(baseScale * zoomFactor);
    redrawGeometry();
  });
}

function redrawGeometry() {
  if (!projection) return;

  // Sphere
  gSphere.selectAll('path.globe-sphere')
    .data([SPHERE])
    .join('path').attr('class', 'globe-sphere')
    .attr('d', geoPath);

  // Graticule
  if (graticule) {
    gGraticule.selectAll('path.globe-graticule')
      .data([graticule])
      .join('path').attr('class', 'globe-graticule')
      .attr('d', geoPath);
  }

  // Countries
  if (countriesFeature) {
    const racingCountries = new Set(
      markers.map(m => normalizeCountry(m.country)).filter(Boolean)
    );
    gCountries.selectAll('path.globe-country')
      .data(countriesFeature.features, d => d.id)
      .join('path').attr('class', 'globe-country')
      .attr('d', geoPath)
      .classed('has-race', d => {
        const name = (d.properties && d.properties.name) || '';
        return racingCountries.has(normalizeCountry(name));
      });
  }

  redrawMarkers();
  redrawPulse();
}

// Animated pulse ring on the currently-selected marker. Restarts whenever
// the selection moves (rotation makes "current position" change too).
let pulseTimer = null;
function redrawPulse() {
  if (!projection) return;
  const sel = markers.find(m => m.raceId === state.raceId);
  if (!sel || !isFrontFacing(sel.lng, sel.lat)) {
    gPulse.selectAll('*').remove();
    if (pulseTimer) { pulseTimer.stop(); pulseTimer = null; }
    return;
  }
  const [cx, cy] = projection([sel.lng, sel.lat]);

  // Keep a single ring; restart its animation each redraw.
  let ring = gPulse.selectAll('circle.globe-pulse').data([sel]);
  ring = ring.join('circle')
    .attr('class', 'globe-pulse')
    .attr('cx', cx).attr('cy', cy)
    .attr('stroke-width', 2);

  if (pulseTimer) { pulseTimer.stop(); pulseTimer = null; }
  const T = 1600;
  pulseTimer = d3.timer((elapsed) => {
    const t = (elapsed % T) / T;
    ring.attr('r', 4 + t * 18)
        .attr('stroke-opacity', 0.9 * (1 - t));
  });
}

function redrawMarkers() {
  // Markers are circles using raw projection coords. d3-geo's projection()
  // doesn't clip (only d3.geoPath does), so we filter back-facing points
  // ourselves via opacity.
  gMarkers.selectAll('circle.globe-marker')
    .data(markers, d => d.key)
    .join(
      enter => enter.append('circle').attr('class', 'globe-marker')
        .attr('r', 0).attr('opacity', 0)
        .attr('cx', d => projection([d.lng, d.lat])[0])
        .attr('cy', d => projection([d.lng, d.lat])[1])
        .attr('pointer-events', d => isFrontFacing(d.lng, d.lat) ? 'auto' : 'none')
        .on('mouseenter', (ev, d) => {
          tip.show(buildRacePopup(d), ev, 'race');
          d3.select(ev.currentTarget).transition().duration(150).attr('r', 7);
        })
        .on('mousemove', tip.move)
        .on('mouseleave', (ev, d) => {
          tip.hide();
          d3.select(ev.currentTarget).transition().duration(150)
            .attr('r', d.raceId === state.raceId ? 6 : 4);
        })
        .on('click', (ev, d) => {
          onPickRace && onPickRace(d.raceId);
          selectionEl.textContent = `Loaded: ${d.raceName} (${d.year})`;
          updateSelectedMarker();
          rotateTo(d.lng, d.lat);
          setTimeout(close, 350);
        })
        .call(e => e.transition().duration(400)
          .attr('r', d => d.raceId === state.raceId ? 6 : 4)
          .attr('opacity', d => isFrontFacing(d.lng, d.lat) ? 1 : 0)),
      update => update
        .attr('cx', d => projection([d.lng, d.lat])[0])
        .attr('cy', d => projection([d.lng, d.lat])[1])
        .attr('opacity', d => isFrontFacing(d.lng, d.lat) ? 1 : 0)
        .attr('pointer-events', d => isFrontFacing(d.lng, d.lat) ? 'auto' : 'none'),
      exit => exit.call(x => x.transition().duration(200).attr('r', 0).attr('opacity', 0).remove())
    )
    .classed('selected', d => d.raceId === state.raceId);
}

function buildRacePopup(d) {
  const s = raceSummary(d.raceId, ds);
  const drvLine = (p) => p ? `${p.code}${p.team ? ` <span class="rp-muted">· ${p.team}</span>` : ''}` : null;
  const block = (label, value) => value
    ? `<div class="rp-block">
         <div><div class="rp-label">${label}</div><div class="rp-value">${value}</div></div>
       </div>` : '';

  return `<div class="race-popup-card">
    <div class="rp-header">
      <div class="rp-round">R${d.round}</div>
      <div>
        <div class="rp-title">${d.raceName}</div>
        <div class="rp-sub">${d.year} · ${d.circuitName} · ${d.country}</div>
      </div>
    </div>
    <div class="rp-body">
      ${block('Winner', s && s.winner ? `${drvLine(s.winner)}${s.winner.time ? ` <span class="rp-muted">(${s.winner.time})</span>` : ''}` : null)}
      ${block('Fastest lap', s && s.fastest ? `${drvLine(s.fastest)}${s.fastest.time ? ` <span class="rp-muted">· ${s.fastest.time}</span>` : ''}` : null)}
      ${block('Pole', s && s.pole ? drvLine(s.pole) : null)}
      ${block('Laps', s && s.laps ? String(s.laps) : null)}
    </div>
  </div>`;
}

// Bridges the gap between F1 circuit country labels (UK, USA, UAE, Korea...)
// and natural-earth country names baked into the world TopoJSON
// (United Kingdom, United States of America, United Arab Emirates, South
// Korea...). Without this, those countries never get the .has-race tint.
const COUNTRY_ALIASES = {
  'uk': 'united kingdom',
  'usa': 'united states of america',
  'united states': 'united states of america',
  'uae': 'united arab emirates',
  'korea': 'south korea',
  'russia': 'russian federation',
};
function normalizeCountry(name) {
  if (!name) return null;
  const k = name.trim().toLowerCase();
  return COUNTRY_ALIASES[k] || k;
}

function isFrontFacing(lng, lat) {
  // cos(angular distance from projection center) > 0 ⇒ on the visible hemisphere.
  const [rx, ry] = projection.rotate();
  const lambda = -rx * Math.PI / 180;
  const phi = -ry * Math.PI / 180;
  const lng2 = lng * Math.PI / 180;
  const lat2 = lat * Math.PI / 180;
  return Math.sin(phi) * Math.sin(lat2)
       + Math.cos(phi) * Math.cos(lat2) * Math.cos(lng2 - lambda) > 0;
}

function refreshMarkers() {
  if (!ds) return;
  if (mode === 'allTime') {
    const seen = new Set();
    markers = [...ds.races]
      .sort((a, b) => b.year - a.year || b.round - a.round)
      .filter(r => {
        const c = ds.circuitById.get(r.circuitId);
        if (!c || c.lat == null || Number.isNaN(c.lat)) return false;
        if (seen.has(r.circuitId)) return false;
        seen.add(r.circuitId);
        return true;
      })
      .map(r => buildMarker(r, ds.circuitById.get(r.circuitId)));
  } else {
    markers = (ds.racesByYear.get(state.season) || [])
      .map(r => {
        const c = ds.circuitById.get(r.circuitId);
        return c ? buildMarker(r, c) : null;
      })
      .filter(Boolean);
  }
  redrawGeometry();
  updateSelectedMarker();
}

function buildMarker(race, circuit) {
  return {
    key: String(race.raceId),
    raceId: race.raceId,
    raceName: race.name,
    year: race.year,
    round: race.round,
    circuitId: circuit.circuitId,
    circuitName: circuit.name,
    country: circuit.country,
    lat: circuit.lat,
    lng: circuit.lng,
  };
}

function updateSelectedMarker() {
  gMarkers.selectAll('circle.globe-marker')
    .classed('selected', d => d.raceId === state.raceId)
    .transition().duration(250)
    .attr('r', d => d.raceId === state.raceId ? 6 : 4);
  redrawPulse();
}

function rotateToSelected() {
  const m = markers.find(x => x.raceId === state.raceId);
  if (m) rotateTo(m.lng, m.lat);
}

function rotateTo(lng, lat) {
  if (!projection) return;
  const interp = d3.interpolate(projection.rotate(), [-lng, -lat, 0]);
  d3.transition('globe-rotate').duration(900).tween('rotate', () => t => {
    projection.rotate(interp(t));
    redrawGeometry();
  });
}

function toggleSpin() {
  if (spinning) stopSpin(); else startSpin();
}

function startSpin() {
  spinning = true;
  spinBtn.classList.replace('ghost', 'primary');
  lastFrame = performance.now();
  const tick = (now) => {
    if (!spinning) return;
    const dt = (now - lastFrame) / 1000;
    lastFrame = now;
    const [lambda, phi] = projection.rotate();
    projection.rotate([lambda + 18 * dt, phi]);
    redrawGeometry();
    spinTimer = requestAnimationFrame(tick);
  };
  spinTimer = requestAnimationFrame(tick);
}

function stopSpin() {
  spinning = false;
  spinBtn.classList.replace('primary', 'ghost');
  if (spinTimer) cancelAnimationFrame(spinTimer);
  spinTimer = null;
}
