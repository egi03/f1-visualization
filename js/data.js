// Data loading + aggregation utilities.
// Everything here is pure: takes CSV-derived inputs, returns plain objects.

const NA = '\\N';

const num = (v) => (v === NA || v === '' || v == null ? null : +v);
const str = (v) => (v === NA || v == null ? null : v);

export async function loadAll() {
  const base = 'data';
  const [
    drivers, constructors, races, results, lapTimes,
    driverStandings, constructorStandings, pitStops, status, circuits,
  ] = await Promise.all([
    d3.csv(`${base}/drivers.csv`, d => ({
      driverId: +d.driverId,
      ref: d.driverRef,
      code: str(d.code) || (d.surname || '').slice(0, 3).toUpperCase(),
      name: `${d.forename} ${d.surname}`,
      nationality: d.nationality,
    })),
    d3.csv(`${base}/constructors.csv`, d => ({
      constructorId: +d.constructorId,
      ref: d.constructorRef,
      name: d.name,
      nationality: d.nationality,
    })),
    d3.csv(`${base}/races.csv`, d => ({
      raceId: +d.raceId,
      year: +d.year,
      round: +d.round,
      circuitId: +d.circuitId,
      name: d.name,
      date: d.date,
    })),
    d3.csv(`${base}/results.csv`, d => ({
      raceId: +d.raceId,
      driverId: +d.driverId,
      constructorId: +d.constructorId,
      grid: num(d.grid),
      position: num(d.position),
      positionOrder: num(d.positionOrder),
      points: +d.points,
      laps: +d.laps,
      time: str(d.time),
      fastestLap: num(d.fastestLap),
      rank: num(d.rank),
      fastestLapTime: str(d.fastestLapTime),
      statusId: +d.statusId,
    })),
    d3.csv(`${base}/lap_times.csv`, d => ({
      raceId: +d.raceId,
      driverId: +d.driverId,
      lap: +d.lap,
      position: +d.position,
      milliseconds: +d.milliseconds,
    })),
    d3.csv(`${base}/driver_standings.csv`, d => ({
      raceId: +d.raceId,
      driverId: +d.driverId,
      points: +d.points,
      position: num(d.position),
      wins: +d.wins,
    })),
    d3.csv(`${base}/constructor_standings.csv`, d => ({
      raceId: +d.raceId,
      constructorId: +d.constructorId,
      points: +d.points,
      position: num(d.position),
      wins: +d.wins,
    })),
    d3.csv(`${base}/pit_stops.csv`, d => ({
      raceId: +d.raceId,
      driverId: +d.driverId,
      lap: +d.lap,
      milliseconds: num(d.milliseconds),
    })),
    d3.csv(`${base}/status.csv`, d => ({
      statusId: +d.statusId,
      status: d.status,
    })),
    d3.csv(`${base}/circuits.csv`, d => ({
      circuitId: +d.circuitId,
      ref: d.circuitRef,
      name: d.name,
      location: d.location,
      country: d.country,
      lat: +d.lat,
      lng: +d.lng,
    })),
  ]);

  const driverById = new Map(drivers.map(d => [d.driverId, d]));
  const constructorById = new Map(constructors.map(c => [c.constructorId, c]));
  const raceById = new Map(races.map(r => [r.raceId, r]));
  const statusById = new Map(status.map(s => [s.statusId, s.status]));
  const circuitById = new Map(circuits.map(c => [c.circuitId, c]));

  // Index raw data by race for quick lookup
  const lapsByRace = d3.group(lapTimes, d => d.raceId);
  const resultsByRace = d3.group(results, d => d.raceId);
  const pitsByRace = d3.group(pitStops, d => d.raceId);
  // ...and by driver, to avoid full-array filters when building per-driver views.
  const resultsByDriver = d3.group(results, d => d.driverId);
  const pitsByDriver = d3.group(pitStops, d => d.driverId);
  const driverStandingsByRace = d3.group(driverStandings, s => s.raceId);
  const constructorStandingsByRace = d3.group(constructorStandings, s => s.raceId);

  // Races by season (sorted by round)
  const racesByYear = new Map();
  for (const r of races) {
    if (!racesByYear.has(r.year)) racesByYear.set(r.year, []);
    racesByYear.get(r.year).push(r);
  }
  for (const list of racesByYear.values()) list.sort((a, b) => a.round - b.round);

  return {
    drivers, constructors, races, results, lapTimes, circuits,
    driverStandings, constructorStandings, pitStops,
    driverById, constructorById, raceById, statusById, circuitById,
    lapsByRace, resultsByRace, pitsByRace, racesByYear,
    resultsByDriver, pitsByDriver, driverStandingsByRace, constructorStandingsByRace,
  };
}

// ----- per-race aggregations -----

export function buildBumpData(raceId, ds) {
  const laps = ds.lapsByRace.get(raceId) || [];
  const raceResults = ds.resultsByRace.get(raceId) || [];
  const pits = ds.pitsByRace.get(raceId) || [];

  // Map driverId -> constructorId for this race
  const driverConstructor = new Map(
    raceResults.map(r => [r.driverId, r.constructorId])
  );
  // Status per driver
  const driverStatus = new Map(
    raceResults.map(r => [r.driverId, r.statusId])
  );
  // Pit stops per driver -> [lap, lap, ...]
  const pitsByDriver = d3.group(pits, d => d.driverId);

  const byDriver = d3.group(laps, d => d.driverId);
  const drivers = [];
  for (const [driverId, rows] of byDriver) {
    rows.sort((a, b) => a.lap - b.lap);
    const drv = ds.driverById.get(driverId);
    if (!drv) continue;
    drivers.push({
      driverId,
      code: drv.code,
      name: drv.name,
      constructorId: driverConstructor.get(driverId) ?? null,
      statusId: driverStatus.get(driverId) ?? null,
      statusText: ds.statusById.get(driverStatus.get(driverId)) || '-',
      laps: rows.map(r => ({ lap: r.lap, position: r.position })),
      pits: (pitsByDriver.get(driverId) || []).map(p => p.lap).sort((a, b) => a - b),
      lastLap: rows[rows.length - 1].lap,
    });
  }

  const maxLap = d3.max(laps, d => d.lap) || 1;
  return { drivers, maxLap };
}

// Radar metrics across full SEASON for given driver
export function buildRadarData(season, driverIds, ds) {
  const seasonRaceIds = new Set(
    (ds.racesByYear.get(season) || []).map(r => r.raceId)
  );

  // Collect per-driver season stats
  const out = [];
  for (const driverId of driverIds) {
    const drv = ds.driverById.get(driverId);
    if (!drv) continue;

    const seasonResults = (ds.resultsByDriver.get(driverId) || [])
      .filter(r => seasonRaceIds.has(r.raceId));
    if (!seasonResults.length) {
      out.push({
        driverId, name: drv.name, code: drv.code,
        avgGrid: 20, avgFinish: 20, avgPit: 30, dnfPct: 100,
      });
      continue;
    }

    const grids = seasonResults.map(r => r.grid).filter(v => v != null && v > 0);
    const finishes = seasonResults.map(r => r.positionOrder).filter(v => v != null);
    const dnf = seasonResults.filter(r => r.statusId !== 1).length;

    // Exclude red-flag / garage-bound stops (often minutes long) so the
    // average reflects actual pit-crew work, not race suspensions.
    const seasonPits = (ds.pitsByDriver.get(driverId) || []).filter(
      p => seasonRaceIds.has(p.raceId) && p.milliseconds != null && p.milliseconds < 60000
    );
    const avgPitMs = seasonPits.length ? d3.median(seasonPits, p => p.milliseconds) : 30000;

    out.push({
      driverId,
      name: drv.name,
      code: drv.code,
      avgGrid: grids.length ? d3.mean(grids) : 20,
      avgFinish: finishes.length ? d3.mean(finishes) : 20,
      avgPit: avgPitMs / 1000, // seconds
      dnfPct: (dnf / seasonResults.length) * 100,
    });
  }
  return out;
}

// Build cumulative-points trajectory across a season for the top N contenders.
// Each entry has {driverId, name, code, constructorId, color, points[]}
// where points[i] is the cumulative championship points after round (i+1).
//
// Drivers are picked by their final-race standing (top finishers of the year),
// limited to topN for legibility on the chart.
export function buildBattleData(season, ds, topN = 6) {
  const seasonRaces = (ds.racesByYear.get(season) || []).slice().sort((a, b) => a.round - b.round);
  if (!seasonRaces.length) return { rounds: [], drivers: [] };

  const lastRaceId = seasonRaces[seasonRaces.length - 1].raceId;
  const seasonRaceIds = new Set(seasonRaces.map(r => r.raceId));
  // Top N drivers by final standings position
  const finalRanking = (ds.driverStandingsByRace.get(lastRaceId) || [])
    .filter(s => s.position != null)
    .sort((a, b) => a.position - b.position)
    .slice(0, topN);

  const drivers = finalRanking.map(s => {
    const drv = ds.driverById.get(s.driverId);
    // Find a representative constructor for that season (most common in their results).
    const seasonResults = (ds.resultsByDriver.get(s.driverId) || [])
      .filter(r => seasonRaceIds.has(r.raceId));
    const constructorId = mostCommon(seasonResults.map(r => r.constructorId));
    return {
      driverId: s.driverId,
      name: drv ? drv.name : `#${s.driverId}`,
      code: drv ? drv.code : '???',
      constructorId,
      finalPos: s.position,
      finalPoints: s.points,
    };
  });

  // Index driver_standings by (raceId, driverId) for O(1) lookup.
  const byKey = new Map();
  for (const s of ds.driverStandings) byKey.set(`${s.raceId}:${s.driverId}`, s);

  // Round-by-round series for each driver
  const rounds = seasonRaces.map(r => ({
    round: r.round,
    raceId: r.raceId,
    name: r.name,
    date: r.date,
  }));

  for (const d of drivers) {
    d.points = rounds.map((r) => {
      const s = byKey.get(`${r.raceId}:${d.driverId}`);
      return s ? s.points : null; // null gap if standings missing for round
    });
    // Detect wins per round (results.positionOrder === 1)
    d.wins = rounds.map((r) => {
      const res = (ds.resultsByRace.get(r.raceId) || [])
        .find(x => x.driverId === d.driverId);
      return res && res.positionOrder === 1;
    });
  }

  return { rounds, drivers };
}

// Build season-level standings (last race of the season)
export function buildStandings(season, type, ds) {
  const seasonRaces = ds.racesByYear.get(season) || [];
  if (!seasonRaces.length) return [];
  const lastRaceId = seasonRaces[seasonRaces.length - 1].raceId;

  const seasonRaceIds = new Set(seasonRaces.map(r => r.raceId));
  if (type === 'drivers') {
    const rows = ds.driverStandingsByRace.get(lastRaceId) || [];
    return rows.map(s => {
      const drv = ds.driverById.get(s.driverId);
      // Find constructor for that season (most common in results)
      const seasonResults = (ds.resultsByDriver.get(s.driverId) || [])
        .filter(r => seasonRaceIds.has(r.raceId));
      const constructorId = mostCommon(seasonResults.map(r => r.constructorId));
      const cons = ds.constructorById.get(constructorId);
      return {
        id: s.driverId,
        constructorId,
        label: drv ? drv.name : `#${s.driverId}`,
        code: drv ? drv.code : '???',
        teamName: cons ? cons.name : '',
        points: s.points,
        wins: s.wins,
        position: s.position,
      };
    });
  } else {
    const rows = ds.constructorStandingsByRace.get(lastRaceId) || [];
    return rows.map(s => {
      const c = ds.constructorById.get(s.constructorId);
      return {
        id: s.constructorId,
        constructorId: s.constructorId,
        label: c ? c.name : `#${s.constructorId}`,
        code: c ? c.ref.toUpperCase() : '???',
        teamName: c ? c.name : '',
        points: s.points,
        wins: s.wins,
        position: s.position,
      };
    });
  }
}

// Per-race lap-time strip data. Returns flat array of points keyed by
// {driverId, lap, ms, seconds, constructorId, code, isOutlier}.
// `isOutlier` flags laps slower than the race median by `outlierFactor`
// (default 1.25x the median lap of the same race); these are pit-in,
// safety-car or in/out laps you want to visually downplay.
export function buildLapTimeData(raceId, ds, opts = {}) {
  const outlierFactor = opts.outlierFactor ?? 1.25;
  const laps = ds.lapsByRace.get(raceId) || [];
  const raceResults = ds.resultsByRace.get(raceId) || [];

  if (!laps.length) return { points: [], drivers: [], median: 0, fastest: 0, slowest: 0 };

  const driverConstructor = new Map(
    raceResults.map(r => [r.driverId, r.constructorId])
  );

  // Per-driver fastest lap so we can scale the chart sensibly.
  const fastestPerDriver = new Map();
  for (const l of laps) {
    const cur = fastestPerDriver.get(l.driverId);
    if (cur == null || l.milliseconds < cur) fastestPerDriver.set(l.driverId, l.milliseconds);
  }

  const median = d3.median(laps, d => d.milliseconds) || 0;
  const fastest = d3.min(laps, d => d.milliseconds) || 0;
  const slowest = d3.max(laps, d => d.milliseconds) || 0;
  const outlierThreshold = median * outlierFactor;

  // Driver list, sorted by their fastest lap (fastest first)
  const driverIds = [...new Set(laps.map(l => l.driverId))];
  const drivers = driverIds.map(id => {
    const drv = ds.driverById.get(id);
    return {
      driverId: id,
      code: drv ? drv.code : '???',
      name: drv ? drv.name : `#${id}`,
      constructorId: driverConstructor.get(id) ?? null,
      fastestLapMs: fastestPerDriver.get(id),
    };
  }).sort((a, b) => (a.fastestLapMs || Infinity) - (b.fastestLapMs || Infinity));

  const points = laps.map(l => ({
    driverId: l.driverId,
    lap: l.lap,
    ms: l.milliseconds,
    seconds: l.milliseconds / 1000,
    constructorId: driverConstructor.get(l.driverId) ?? null,
    isOutlier: l.milliseconds > outlierThreshold,
  }));

  return { points, drivers, median, fastest, slowest, outlierThreshold };
}

// Per-season "Grid → Finish" delta. Positive means the driver lost positions
// vs. their grid slot on average; negative means they gained.
export function buildGridDelta(season, ds) {
  const seasonRaces = ds.racesByYear.get(season) || [];
  if (!seasonRaces.length) return [];
  const seasonRaceIds = new Set(seasonRaces.map(r => r.raceId));

  // Group results by driverId
  const byDriver = new Map();
  for (const r of ds.results) {
    if (!seasonRaceIds.has(r.raceId)) continue;
    if (r.grid == null || r.grid === 0) continue; // skip pit-lane starts
    if (r.positionOrder == null) continue;
    if (!byDriver.has(r.driverId)) byDriver.set(r.driverId, []);
    byDriver.get(r.driverId).push(r);
  }

  const rows = [];
  for (const [driverId, results] of byDriver) {
    if (results.length < 3) continue; // need a minimum sample
    const grids = results.map(r => r.grid);
    const finishes = results.map(r => r.positionOrder);
    const avgGrid = d3.mean(grids);
    const avgFinish = d3.mean(finishes);
    const delta = avgFinish - avgGrid; // positive = lost spots
    const drv = ds.driverById.get(driverId);
    const constructorId = mostCommon(results.map(r => r.constructorId));
    rows.push({
      driverId,
      code: drv ? drv.code : '???',
      name: drv ? drv.name : `#${driverId}`,
      constructorId,
      avgGrid,
      avgFinish,
      delta,
      races: results.length,
    });
  }

  return rows.sort((a, b) => a.delta - b.delta); // best gainers first
}

// Compact summary for a race: winner, pole, fastest lap, lap count.
// Returned object is null-friendly (any field may be missing if the data is
// incomplete for older seasons).
export function raceSummary(raceId, ds) {
  const results = ds.resultsByRace.get(raceId) || [];
  if (!results.length) return null;
  const race = ds.raceById.get(raceId);
  const drv = id => ds.driverById.get(id);
  const con = id => ds.constructorById.get(id);
  const pack = (r) => r && {
    name: drv(r.driverId) ? drv(r.driverId).name : '-',
    code: drv(r.driverId) ? drv(r.driverId).code : '???',
    team: con(r.constructorId) ? con(r.constructorId).name : null,
  };

  // positionOrder may be null for older/partial data; sort nulls to the end
  // so the actual winner (positionOrder === 1) is always picked first.
  const cmp = (a, b) => {
    const av = a.positionOrder, bv = b.positionOrder;
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    return av - bv;
  };
  const winner = [...results].sort(cmp)[0];
  const pole = results.find(r => r.grid === 1);
  const fastest = results.find(r => r.rank === 1);

  return {
    race,
    laps: winner ? winner.laps : null,
    winner: winner ? { ...pack(winner), time: winner.time } : null,
    pole: pack(pole),
    fastest: fastest ? { ...pack(fastest), time: fastest.fastestLapTime } : null,
  };
}

function mostCommon(arr) {
  const counts = new Map();
  for (const v of arr) {
    if (v == null) continue;
    counts.set(v, (counts.get(v) || 0) + 1);
  }
  let best = null, max = 0;
  for (const [k, v] of counts) if (v > max) { max = v; best = k; }
  return best;
}

// Stable, vivid palette mapped per constructorId
const TEAM_PALETTE = [
  '#e10600', '#00d2be', '#0090ff', '#ff8700', '#9b00ff',
  '#005aff', '#ffc300', '#43b02a', '#b6babd', '#900000',
  '#37bedd', '#f596c8', '#469bff', '#cccccc', '#2b4562',
  '#dfbe48', '#990000', '#1e41ff', '#f58020', '#52e252',
];

const constructorColorCache = new Map();
export function constructorColor(constructorId) {
  if (constructorId == null) return '#8b949e';
  if (constructorColorCache.has(constructorId)) return constructorColorCache.get(constructorId);
  const idx = constructorColorCache.size % TEAM_PALETTE.length;
  const c = TEAM_PALETTE[idx];
  constructorColorCache.set(constructorId, c);
  return c;
}

// For driver-coloured contexts (radar, etc.). Stable per-driverId.
const DRIVER_PALETTE = d3.schemeTableau10;
const driverColorCache = new Map();
export function driverColor(driverId) {
  if (driverColorCache.has(driverId)) return driverColorCache.get(driverId);
  const idx = driverColorCache.size % DRIVER_PALETTE.length;
  const c = DRIVER_PALETTE[idx];
  driverColorCache.set(driverId, c);
  return c;
}
