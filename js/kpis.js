const KPI_DEFS = [
  { key: 'seasons',       label: 'Seasons',       sub: 'span of data' },
  { key: 'races',         label: 'Grands Prix',   sub: 'races analysed' },
  { key: 'drivers',       label: 'Drivers',       sub: 'who started a race' },
  { key: 'constructors',  label: 'Constructors',  sub: 'teams competed' },
  { key: 'circuits',      label: 'Circuits',      sub: 'around the world' },
  { key: 'laps',          label: 'Laps Recorded', sub: 'in the dataset' },
];

export function renderKPIs(ds) {
  const host = document.getElementById('kpis');
  if (!host || !ds) return;

  const totals = computeTotals(ds);
  host.innerHTML = KPI_DEFS.map((def) => `
    <div class="kpi" data-key="${def.key}">
      <div class="kpi-label">${def.label}</div>
      <div class="kpi-value" data-target="${totals[def.key]}">0</div>
      <div class="kpi-sub">${def.sub}</div>
    </div>
  `).join('');

  host.querySelectorAll('.kpi-value').forEach((el) => {
    const target = +el.dataset.target;
    animateCount(el, target);
  });
}

function computeTotals(ds) {
  const driverIds = new Set();
  const constructorIds = new Set();
  for (const r of ds.results) {
    driverIds.add(r.driverId);
    constructorIds.add(r.constructorId);
  }
  return {
    seasons: ds.racesByYear.size,
    races: ds.races.length,
    drivers: driverIds.size,
    constructors: constructorIds.size,
    circuits: ds.circuits.length,
    laps: ds.lapTimes.length,
  };
}

function animateCount(el, target) {
  const dur = 1100 + Math.random() * 300; // randomised so the 6 KPIs don't all finish counting at the same instant
  const start = performance.now();
  const fmt = (v) => target >= 10000 ? Math.round(v).toLocaleString() : Math.round(v).toString();
  function frame(now) {
    const t = Math.min(1, (now - start) / dur);
    const e = 1 - Math.pow(1 - t, 3);
    el.textContent = fmt(target * e);
    if (t < 1) requestAnimationFrame(frame);
    else el.textContent = fmt(target);
  }
  requestAnimationFrame(frame);
}
