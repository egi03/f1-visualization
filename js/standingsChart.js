// Standings bar chart with sliding sort transitions and click-to-filter.
// Adds podium rank numbers for top 3 + a gradient on each bar.

import { state, set as setState, on } from './state.js';
import { constructorColor } from './data.js';
import * as tip from './tooltip.js';

const margin = { top: 14, right: 80, bottom: 44, left: 150 };
const TRANS = 700;
const ROW_HEIGHT = 26;

let svg, gAxisX, gAxisY, gBars, gValues, gMedals, gRanks, xTitle, host;
let xScale, yScale;
let width = 0, height = 0;
let currentRows = [];

export function init(selector) {
  host = d3.select(selector);
  svg = host.append('svg');
  const defs = svg.append('defs');

  // Per-bar gradient template; we'll create one gradient per row dynamically
  defs.attr('class', 'standings-defs');

  const root = svg.append('g').attr('class', 'root');
  gAxisX  = root.append('g').attr('class', 'axis x-axis');
  gAxisY  = root.append('g').attr('class', 'axis y-axis');
  gBars   = root.append('g').attr('class', 'bars');
  gValues = root.append('g').attr('class', 'values');
  gMedals = root.append('g').attr('class', 'medals');
  gRanks  = root.append('g').attr('class', 'ranks');
  xTitle  = root.append('text').attr('class', 'axis-title').attr('text-anchor', 'middle');

  const ro = new ResizeObserver(() => resize());
  ro.observe(host.node());
  resize();

  on('state:highlightedConstructor', () => applyHighlight());
}

function resize() {
  const rect = host.node().getBoundingClientRect();
  width = Math.max(360, rect.width);
  const rows = Math.max(currentRows.length, 10);
  height = Math.max(420, ROW_HEIGHT * rows + margin.top + margin.bottom + 12);
  svg.attr('viewBox', `0 0 ${width} ${height}`);
  svg.attr('preserveAspectRatio', 'xMinYMin meet');
  svg.style('height', `${height}px`);
  svg.select('.root').attr('transform', `translate(${margin.left},${margin.top})`);
  if (currentRows.length) render(currentRows, false);
}

export function setData(rows) {
  currentRows = rows.slice();
  sortRows();
  ensureGradients(currentRows);
  resize();
  render(currentRows, true);
}

export function setSort(sort) {
  sortRows(sort);
  render(currentRows, false);
}

function sortRows(sort = state.standingsSort) {
  if (sort === 'points') currentRows.sort((a, b) => d3.descending(a.points, b.points) || d3.descending(a.wins, b.wins));
  else if (sort === 'wins') currentRows.sort((a, b) => d3.descending(a.wins, b.wins) || d3.descending(a.points, b.points));
  else if (sort === 'alpha') currentRows.sort((a, b) => d3.ascending(a.label, b.label));
}

function gradId(cId) { return `bar-grad-${cId}`; }

function ensureGradients(rows) {
  const defs = svg.select('defs.standings-defs');
  const used = new Set(rows.map(r => r.constructorId));
  defs.selectAll('linearGradient')
    .data([...used], d => d)
    .join(
      enter => {
        const g = enter.append('linearGradient')
          .attr('id', d => gradId(d))
          .attr('x1', '0%').attr('x2', '100%')
          .attr('y1', '0%').attr('y2', '0%');
        g.append('stop').attr('offset', '0%').attr('stop-color', d => constructorColor(d)).attr('stop-opacity', 1);
        g.append('stop').attr('offset', '100%').attr('stop-color', d => constructorColor(d)).attr('stop-opacity', 0.55);
        return g;
      },
      update => update,
      exit => exit.remove()
    );
}

function render(rows, fullRebuild) {
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const metric = state.standingsSort === 'wins' ? 'wins' : 'points';
  const maxV = d3.max(rows, d => d[metric]) || 1;
  xScale = d3.scaleLinear().domain([0, maxV * 1.08 || 1]).range([0, innerW]);
  xTitle
    .attr('x', innerW / 2)
    .attr('y', innerH + 24)
    .text(metric === 'wins' ? 'Wins' : 'Points');
  yScale = d3.scaleBand()
    .domain(rows.map(r => r.id))
    .range([0, innerH])
    .padding(0.18);

  gAxisX
    .attr('transform', `translate(0, ${innerH})`)
    .transition().duration(TRANS)
    .call(d3.axisBottom(xScale).ticks(6));

  gAxisY.transition().duration(TRANS)
    .call(d3.axisLeft(yScale).tickFormat(id => {
      const r = rows.find(x => x.id === id);
      if (!r) return id;
      const lbl = r.label;
      // Truncate very long labels (e.g., "Constructor #123 · Long Name")
      return lbl.length > 22 ? lbl.slice(0, 21) + '...' : lbl;
    }));

  // BARS
  gBars.selectAll('rect.bar')
    .data(rows, d => d.id)
    .join(
      enter => enter.append('rect')
        .attr('class', 'bar')
        .attr('data-constructor', d => d.constructorId)
        .attr('x', 0)
        .attr('y', d => yScale(d.id))
        .attr('width', 0)
        .attr('height', yScale.bandwidth())
        .attr('fill', d => `url(#${gradId(d.constructorId)})`)
        .attr('rx', 4)
        .on('click', (ev, d) => onBarClick(d))
        .on('mouseenter', (ev, d) => {
          const rank = rows.findIndex(r => r.id === d.id) + 1;
          tip.show(
            `<div class="t-title">P${rank} · ${d.label}</div>
             <div class="t-row"><span>Points</span><b>${d.points}</b></div>
             <div class="t-row"><span>Wins</span><b>${d.wins}</b></div>
             ${d.teamName && d.label !== d.teamName ? `<div class="t-row"><span>Team</span><b>${d.teamName}</b></div>` : ''}`,
            ev);
        })
        .on('mousemove', (ev) => tip.move(ev))
        .on('mouseleave', () => tip.hide())
        .call(e => e.transition().duration(TRANS)
          .attr('width', d => xScale(d[metric]))),
      update => update
        .attr('fill', d => `url(#${gradId(d.constructorId)})`)
        .call(u => u.transition().duration(TRANS)
          .attr('y', d => yScale(d.id))
          .attr('height', yScale.bandwidth())
          .attr('width', d => xScale(d[metric]))),
      exit => exit.call(x => x.transition().duration(TRANS)
        .attr('width', 0).style('opacity', 0).remove())
    );

  // VALUE labels at right
  gValues.selectAll('text.bar-value')
    .data(rows, d => d.id)
    .join(
      enter => enter.append('text')
        .attr('class', 'bar-value')
        .attr('y', d => yScale(d.id) + yScale.bandwidth() / 2)
        .attr('dy', '0.35em')
        .attr('x', d => xScale(d[metric]) + 8)
        .attr('opacity', 0)
        .text(d => formatValue(d, metric))
        .call(e => e.transition().duration(TRANS).attr('opacity', 1)),
      update => update
        .text(d => formatValue(d, metric))
        .call(u => u.transition().duration(TRANS)
          .attr('y', d => yScale(d.id) + yScale.bandwidth() / 2)
          .attr('x', d => xScale(d[metric]) + 8)),
      exit => exit.call(x => x.transition().duration(TRANS).attr('opacity', 0).remove())
    );

  // Podium rank numbers: visible only when sorted by a metric, top 3 only
  const isRanked = state.standingsSort !== 'alpha';
  const ranked = rows.map((r, i) => ({ ...r, rank: i + 1 }));

  gMedals.selectAll('text.bar-rank')
    .data(isRanked ? ranked.filter(r => r.rank <= 3) : [], d => d.id)
    .join(
      enter => enter.append('text').attr('class', 'bar-rank')
        .attr('y', d => yScale(d.id) + yScale.bandwidth() / 2)
        .attr('dy', '0.36em')
        .attr('x', -8)
        .attr('text-anchor', 'end')
        .text(d => d.rank)
        .attr('opacity', 0)
        .call(e => e.transition().duration(TRANS).attr('opacity', 1)),
      update => update
        .text(d => d.rank)
        .call(u => u.transition().duration(TRANS)
          .attr('y', d => yScale(d.id) + yScale.bandwidth() / 2)
          .attr('opacity', 1)),
      exit => exit.call(x => x.transition().duration(TRANS).attr('opacity', 0).remove())
    );

  applyHighlight();
}

function formatValue(d, metric) {
  if (metric === 'wins') return `${d.wins}W · ${d.points}pts`;
  return `${d.points}pts · ${d.wins}W`;
}

function onBarClick(d) {
  const cur = state.highlightedConstructor;
  if (cur === d.constructorId) {
    setState({ highlightedConstructor: null });
  } else {
    setState({ highlightedConstructor: d.constructorId });
  }
}

function applyHighlight() {
  const cId = state.highlightedConstructor;
  gBars.selectAll('rect.bar')
    .classed('dimmed', d => cId != null && d.constructorId !== cId);
  let label = '';
  if (cId != null) {
    const row = currentRows.find(r => r.constructorId === cId);
    label = `Filtered: ${row ? row.teamName || row.label : `#${cId}`}`;
  }
  d3.select('#filter-label').text(label);
}
