// Grid → Finish delta: who outperformed or underperformed their starting
// grid slot, averaged across the selected season's races.
//
// Diverging horizontal bar chart, centred on zero. Negative delta = gained
// positions (green); positive = lost (red).

import { state, set as setState, on } from './state.js';
import { constructorColor } from './data.js';
import * as tip from './tooltip.js';

const margin = { top: 24, right: 36, bottom: 28, left: 130 };
const TRANS = 700;
const ROW_HEIGHT = 18;

let host, svg, gAxisTop, gBars, gValues, gZero, gLabels, gEmpty, gAxisLeft;
let xScale, yScale;
let width = 0, height = 0;
let currentRows = [];
let hasReceivedData = false;

export function init(selector) {
  host = d3.select(selector);
  svg = host.append('svg').attr('class', 'delta-svg');
  const root = svg.append('g').attr('class', 'root');

  gAxisTop  = root.append('g').attr('class', 'axis x-axis');
  gAxisLeft = root.append('g').attr('class', 'axis y-axis');
  gBars     = root.append('g').attr('class', 'delta-bars');
  gValues   = root.append('g').attr('class', 'delta-values');
  gZero     = root.append('g').attr('class', 'delta-zero-group');
  gLabels   = root.append('g').attr('class', 'delta-axis-labels');

  gZero.append('line').attr('class', 'delta-zero');
  gLabels.append('text').attr('class', 'delta-axis-label').attr('data-side', 'left');
  gLabels.append('text').attr('class', 'delta-axis-label').attr('data-side', 'right');

  gEmpty = svg.append('g').attr('class', 'empty-state');
  gEmpty.append('text').attr('class', 'empty-state-text')
    .attr('text-anchor', 'middle')
    .text('No grid data for this season.');

  new ResizeObserver(() => resize()).observe(host.node());
  resize();

  on('state:highlightedConstructor', () => applyHighlight());
}

function resize() {
  const rect = host.node().getBoundingClientRect();
  width = Math.max(360, rect.width);
  const rows = Math.max(currentRows.length, 12);
  height = Math.max(360, ROW_HEIGHT * rows + margin.top + margin.bottom + 8);
  svg.attr('viewBox', `0 0 ${width} ${height}`);
  svg.attr('preserveAspectRatio', 'xMinYMin meet');
  svg.style('height', `${height}px`);
  svg.select('.root').attr('transform', `translate(${margin.left},${margin.top})`);
  if (currentRows.length) render(currentRows);
}

export function setData(rows) {
  currentRows = rows.slice();
  hasReceivedData = true;
  resize();
  render(currentRows);
}

function render(rows) {
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const hasData = rows && rows.length > 0;
  gEmpty.style('display', hasData || !hasReceivedData ? 'none' : null);
  if (!hasData) {
    gBars.selectAll('*').remove();
    gValues.selectAll('*').remove();
    gAxisTop.selectAll('*').remove();
    gAxisLeft.selectAll('*').remove();
    return;
  }

  // Symmetric domain: same x-range on both sides of zero
  const maxAbs = d3.max(rows, r => Math.abs(r.delta)) || 1;
  xScale = d3.scaleLinear().domain([-maxAbs, maxAbs]).nice().range([0, innerW]);
  yScale = d3.scaleBand().domain(rows.map(r => r.driverId)).range([0, innerH]).padding(0.25);

  // X axis (positions gained/lost)
  gAxisTop
    .attr('transform', `translate(0, 0)`)
    .transition().duration(TRANS)
    .call(d3.axisTop(xScale).ticks(5).tickFormat(d => `${d > 0 ? '+' : ''}${d.toFixed(1)}`));

  // Y axis (driver codes)
  gAxisLeft
    .transition().duration(TRANS)
    .call(d3.axisLeft(yScale).tickFormat(id => {
      const r = rows.find(x => x.driverId === id);
      return r ? `${r.code} · ${r.name.split(' ').slice(-1)[0]}` : id;
    }));

  // Zero line
  gZero.select('line.delta-zero')
    .transition().duration(TRANS)
    .attr('x1', xScale(0)).attr('x2', xScale(0))
    .attr('y1', -8).attr('y2', innerH);

  // "Gained" / "Lost" axis labels (above the chart)
  gLabels.select('text[data-side="left"]')
    .attr('text-anchor', 'start').attr('x', 0).attr('y', -14).text('← Positions gained');
  gLabels.select('text[data-side="right"]')
    .attr('text-anchor', 'end').attr('x', innerW).attr('y', -14).text('Positions lost →');

  // Bars
  gBars.selectAll('rect.delta-bar')
    .data(rows, d => d.driverId)
    .join(
      enter => enter.append('rect')
        .attr('class', d => `delta-bar ${d.delta < 0 ? 'gainer' : 'loser'}`)
        .attr('data-constructor', d => d.constructorId)
        .attr('y', d => yScale(d.driverId))
        .attr('height', yScale.bandwidth())
        .attr('x', d => d.delta < 0 ? xScale(d.delta) : xScale(0))
        .attr('width', 0)
        .attr('fill', d => constructorColor(d.constructorId))
        .on('mouseenter', (ev, d) => {
          tip.show(`
            <div class="t-title">${d.name} (${d.code})</div>
            <div class="t-row"><span>Avg grid</span><b>P${d.avgGrid.toFixed(1)}</b></div>
            <div class="t-row"><span>Avg finish</span><b>P${d.avgFinish.toFixed(1)}</b></div>
            <div class="t-row"><span>Δ over ${d.races} races</span><b>${d.delta < 0 ? '−' : '+'}${Math.abs(d.delta).toFixed(2)}</b></div>
          `, ev);
        })
        .on('mousemove', tip.move)
        .on('mouseleave', () => tip.hide())
        .on('click', (_, d) => {
          const cur = state.highlightedConstructor;
          setState({ highlightedConstructor: cur === d.constructorId ? null : d.constructorId });
        })
        .call(e => e.transition().duration(TRANS)
          .attr('width', d => Math.abs(xScale(d.delta) - xScale(0)))),
      update => update
        .attr('class', d => `delta-bar ${d.delta < 0 ? 'gainer' : 'loser'}`)
        .attr('data-constructor', d => d.constructorId)
        .attr('fill', d => constructorColor(d.constructorId))
        .call(u => u.transition().duration(TRANS)
          .attr('y', d => yScale(d.driverId))
          .attr('height', yScale.bandwidth())
          .attr('x', d => d.delta < 0 ? xScale(d.delta) : xScale(0))
          .attr('width', d => Math.abs(xScale(d.delta) - xScale(0)))),
      exit => exit.call(x => x.transition().duration(TRANS).attr('width', 0).style('opacity', 0).remove())
    );

  // Value labels
  gValues.selectAll('text.delta-value')
    .data(rows, d => d.driverId)
    .join(
      enter => enter.append('text')
        .attr('class', 'delta-value')
        .attr('y', d => yScale(d.driverId) + yScale.bandwidth() / 2)
        .attr('dy', '0.35em')
        .attr('x', d => d.delta < 0 ? xScale(d.delta) - 4 : xScale(d.delta) + 4)
        .attr('text-anchor', d => d.delta < 0 ? 'end' : 'start')
        .attr('opacity', 0)
        .text(d => `${d.delta < 0 ? '−' : '+'}${Math.abs(d.delta).toFixed(2)}`)
        .call(e => e.transition().duration(TRANS).attr('opacity', 1)),
      update => update
        .text(d => `${d.delta < 0 ? '−' : '+'}${Math.abs(d.delta).toFixed(2)}`)
        .call(u => u.transition().duration(TRANS)
          .attr('y', d => yScale(d.driverId) + yScale.bandwidth() / 2)
          .attr('x', d => d.delta < 0 ? xScale(d.delta) - 4 : xScale(d.delta) + 4)
          .attr('text-anchor', d => d.delta < 0 ? 'end' : 'start')
          .attr('opacity', 1)),
      exit => exit.call(x => x.transition().duration(TRANS).attr('opacity', 0).remove())
    );

  applyHighlight();
}

function applyHighlight() {
  const cId = state.highlightedConstructor;
  gBars.selectAll('rect.delta-bar')
    .classed('dimmed', d => cId != null && d.constructorId !== cId);
}
