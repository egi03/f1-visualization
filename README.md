# F1 Analytics

An interactive dashboard for exploring the modern era of Formula 1: lap-by-lap
race positions, season-long championship battles, driver season profiles and
constructor results. Built with plain JavaScript and [D3.js](https://d3js.org/),
with no build step.

## Features

- **Hero KPIs** - dataset totals (seasons, Grands Prix, drivers, constructors,
  circuits and laps recorded) with an animated count-up.
- **Race Pace & Position** - an animated bump chart of lap-by-lap track
  positions, with playback, a lap scrubber and pit-stop markers.
- **Lap Time Distribution** - a strip plot of every lap in the race, with pit
  and safety-car laps dimmed and a median pace baseline.
- **Championship Battle** - cumulative points across the season for the leading
  contenders; hover to inspect, click to pin.
- **Driver Profiler** - a radar chart comparing 2 to 4 drivers on average grid,
  average finish, pit time and reliability.
- **Standings** - a sortable bar chart for either drivers or constructors;
  click a bar to filter and highlight that constructor across the other charts.
- **Grid to Finish** - average positions gained or lost per race, per driver.
- **Race Globe** - pick a race by clicking its circuit on a rotating 3D globe.
- **Light / dark theme** with the choice stored between visits.

Charts are linked: selecting drivers or a constructor in one view highlights the
same entries in the others.

## Running locally

The app loads its data with `fetch` and uses native ES modules, so it must be
served over HTTP. Opening `index.html` directly from the filesystem will not
work.

From this directory, start any static file server and open the printed URL:

```bash
# Python 3
python -m http.server 8000

# or, with Node
npx serve
```

Then visit `http://localhost:8000`.

## Data

The dataset is derived from the [Ergast Developer API](https://ergast.com/mrd/)
and lives in `data/` as CSV files following the Ergast schema (drivers, races,
results, lap times, pit stops, standings, circuits and status). The globe uses
`data/countries-110m.json` for country borders.

## Project structure

```
index.html              Layout, controls and chart containers
css/style.css           Design system, theme variables and chart styling
js/
  main.js               Orchestrator: loads data, wires controls, playback loop
  data.js               CSV loading and all per-view data aggregation
  state.js              Shared state with a small pub/sub
  kpis.js               Hero KPI banner
  bumpChart.js          Race Pace & Position bump chart
  battleChart.js        Championship Battle line chart
  radarChart.js         Driver Profiler radar
  standingsChart.js     Standings bar chart
  lapTimesChart.js      Lap Time Distribution strip plot
  deltaChart.js         Grid to Finish delta chart
  globe.js              Race-picker globe
  tooltip.js            Shared tooltip
  vendor/               topojson-client (globe geometry)
data/                   Ergast CSV dataset + world TopoJSON
```

## Dependencies

- D3.js v7, loaded from a CDN in `index.html`.
- topojson-client, vendored under `js/vendor/`.

No package manager or build tooling is required.
