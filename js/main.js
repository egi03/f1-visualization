// Orchestrator: load data, wire up UI controls, manage playback loop,
// and coordinate cross-chart events.

import { state, set as setState, on } from './state.js';
import { loadAll, buildBumpData, buildRadarData, buildStandings, buildBattleData, buildLapTimeData, buildGridDelta } from './data.js';
import { renderKPIs } from './kpis.js';
import * as bump from './bumpChart.js';
import * as radar from './radarChart.js';
import * as standings from './standingsChart.js';
import * as battle from './battleChart.js';
import * as laptimes from './lapTimesChart.js';
import * as delta from './deltaChart.js';
import * as globe from './globe.js';

let ds = null;
let playInterval = null;
const PLAY_TICK_MS = 600;

const els = {
  loading: document.getElementById('loading'),
  season: document.getElementById('season-select'),
  race: document.getElementById('race-select'),
  type: document.getElementById('standings-type'),
  sort: document.getElementById('standings-sort'),
  reset: document.getElementById('reset-filter'),
  play: document.getElementById('play-pause'),
  restart: document.getElementById('restart'),
  scrub: document.getElementById('lap-scrubber'),
  lapLabel: document.getElementById('lap-label'),
  themeToggle: document.getElementById('theme-toggle'),
};

initTheme();
init();

function initTheme() {
  const apply = (t) => {
    document.documentElement.setAttribute('data-theme', t);
    els.themeToggle.textContent = t === 'light' ? 'Light' : 'Dark';
  };
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  apply(current);
  els.themeToggle.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    apply(next);
    try { localStorage.setItem('theme', next); } catch (e) { /* ignore */ }
  });
}

async function init() {
  // Init chart modules (DOM scaffolding ready before data arrives)
  bump.init('#bump-chart');
  radar.init('#radar-chart');
  standings.init('#standings-chart');
  battle.init('#battle-chart');
  laptimes.init('#laptimes-chart');
  delta.init('#delta-chart');

  try {
    ds = await loadAll();
  } catch (err) {
    console.error(err);
    els.loading.querySelector('.splash-title').textContent = 'Could not load data';
    els.loading.querySelector('.splash-sub').textContent =
      'Run from a local web server (e.g. python -m http.server) so /data is reachable.';
    return;
  }

  // Render KPIs (animated count-up) before we fade the splash so it's visible immediately.
  renderKPIs(ds);

  // Fade the loading splash
  els.loading.classList.add('hidden');
  setTimeout(() => { els.loading.style.display = 'none'; }, 500);

  populateSeasonOptions();
  wireControls();

  await globe.init({
    dataset: ds,
    onPick: (raceId) => {
      const race = ds.raceById.get(raceId);
      if (!race) return;
      if (race.year !== state.season) {
        els.season.value = race.year;
        setSeason(race.year);
      }
      els.race.value = raceId;
      setRace(raceId);
    },
  });

  // Default to the latest season's last race (most interesting/recent data)
  const years = [...ds.racesByYear.keys()].sort((a, b) => b - a);
  const initialSeason = years[0];
  els.season.value = initialSeason;
  setSeason(initialSeason);

  // Pick a race with lap data; fall back to latest.
  const seasonRaces = ds.racesByYear.get(initialSeason);
  const withLaps = seasonRaces.filter(r => ds.lapsByRace.has(r.raceId));
  const pickedRace = (withLaps[withLaps.length - 1] || seasonRaces[seasonRaces.length - 1]);
  els.race.value = pickedRace.raceId;
  setRace(pickedRace.raceId);
}

function populateSeasonOptions() {
  const years = [...ds.racesByYear.keys()].sort((a, b) => b - a);
  els.season.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
}

function populateRaceOptions(season) {
  const list = ds.racesByYear.get(season) || [];
  els.race.innerHTML = list.map(r =>
    `<option value="${r.raceId}">R${r.round}: ${r.name}</option>`
  ).join('');
}

function wireControls() {
  els.season.addEventListener('change', () => {
    setSeason(+els.season.value);
    const first = ds.racesByYear.get(+els.season.value)?.[0];
    if (first) {
      els.race.value = first.raceId;
      setRace(first.raceId);
    }
  });

  els.race.addEventListener('change', () => setRace(+els.race.value));

  els.type.addEventListener('change', () => {
    setState({ standingsType: els.type.value });
    refreshStandings();
  });

  els.sort.addEventListener('change', () => {
    setState({ standingsSort: els.sort.value });
    standings.setSort(els.sort.value);
  });

  els.reset.addEventListener('click', () => {
    setState({ highlightedConstructor: null });
  });

  els.play.addEventListener('click', togglePlay);
  els.restart.addEventListener('click', () => {
    stopPlay();
    setState({ currentLap: 1 });
    els.scrub.value = 1;
    bump.setLap(1);
    updateLapLabel();
  });

  els.scrub.addEventListener('input', () => {
    stopPlay();
    const lap = +els.scrub.value;
    setState({ currentLap: lap });
    bump.setLap(lap);
    updateLapLabel();
  });

  on('state:selectedDrivers', refreshRadar);
  on('state:maxLap', () => {
    els.scrub.max = state.maxLap;
    els.scrub.value = state.currentLap;
    updateLapLabel();
  });
  on('state:currentLap', updateLapLabel);
}

function setSeason(season) {
  // Clear cross-chart filter: a constructor from the old season may not exist
  // in the new one.
  setState({ season, highlightedConstructor: null });
  populateRaceOptions(season);
  refreshStandings();
  refreshRadar();
  refreshBattle();
  refreshDelta();
}

function setRace(raceId) {
  setState({
    raceId,
    currentLap: 1,
    selectedDrivers: new Set(),
    hoveredDriver: null,
    highlightedConstructor: null,
  });
  stopPlay();
  const data = buildBumpData(raceId, ds);
  bump.setData(data);
  laptimes.setData(buildLapTimeData(raceId, ds));
  els.scrub.min = 1;
  els.scrub.max = data.maxLap;
  els.scrub.value = 1;
  updateLapLabel();
  refreshRadar();
}

function refreshStandings() {
  if (!state.season) return;
  const rows = buildStandings(state.season, state.standingsType, ds);
  standings.setData(rows);
}

function refreshRadar() {
  if (!state.season) return;
  const ids = [...state.selectedDrivers];
  const data = buildRadarData(state.season, ids, ds);
  radar.setData(data);
}

function refreshBattle() {
  if (!state.season) return;
  const data = buildBattleData(state.season, ds, 6);
  battle.setData(data);
}

function refreshDelta() {
  if (!state.season) return;
  delta.setData(buildGridDelta(state.season, ds));
}

function togglePlay() {
  if (state.isPlaying) stopPlay();
  else startPlay();
}

function startPlay() {
  if (state.currentLap >= state.maxLap) {
    setState({ currentLap: 1 });
    els.scrub.value = 1;
    bump.setLap(1);
  }
  setState({ isPlaying: true });
  els.play.textContent = 'Pause';
  playInterval = setInterval(() => {
    if (state.currentLap >= state.maxLap) {
      stopPlay();
      return;
    }
    const nextLap = state.currentLap + 1;
    setState({ currentLap: nextLap });
    els.scrub.value = nextLap;
    bump.setLap(nextLap);
    updateLapLabel();
  }, PLAY_TICK_MS);
}

function stopPlay() {
  if (playInterval) clearInterval(playInterval);
  playInterval = null;
  setState({ isPlaying: false });
  els.play.textContent = 'Play';
}

function updateLapLabel() {
  els.lapLabel.textContent = `Lap ${state.currentLap} / ${state.maxLap}`;
}
