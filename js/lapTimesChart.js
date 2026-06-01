// Lap Time Distribution: every lap of the selected race as a dot.
// x = lap number, y = lap time (seconds), color = constructor.
// Outlier laps (pit / safety car) get a desaturated rendering so the
// race-pace cloud stands out cleanly.

import { state, set as setState, on } from './state.js';
import { constructorColor } from './data.js';
import * as tip from './tooltip.js';

const margin = { top: 16, right: 90, bottom: 32, left: 56 };
const TRANS = 600;

let host, svg, gAxisX, gAxisY, gGrid, gMedianLine, gPoints, gLegend, gEmpty;
let xScale, yScale;
let width = 0, height = 0;
let currentData = null;
let hasReceivedData = false;

export function init(selector) {
  host = d3.select(selector);
  svg = host.append('svg').attr('class', 'laptimes-svg');
  const root = svg.append('g').attr('class', 'root');
  gGrid = root.append('g').attr('class', 'grid');
  gMedianLine = root.append('g').attr('class', 'median');
  gAxisX = root.append('g').attr('class', 'axis x-axis');
  gAxisY = root.append('g').attr('class', 'axis y-axis');
  gPoints = root.append('g').attr('class', 'laptime-points');
  gLegend = root.append('g').attr('class', 'laptime-legend');

  gEmpty = svg.append('g').attr('class', 'empty-state');
  gEmpty.append('text').attr('class', 'empty-state-text')
    .attr('text-anchor', 'middle')
    .text('No lap-time data for this race.');

  new ResizeObserver(() => resize()).observe(host.node());
  resize();

  on('state:hoveredDriver', () => applyHighlight());
  on('state:selectedDrivers', () => applyHighlight());
  on('state:highlightedConstructor', () => applyHighlight());
}

function resize() {
  const rect = host.node().getBoundingClientRect();
  width = Math.max(400, rect.width);
  height = Math.max(280, rect.height);
  svg.attr('viewBox', `0 0 ${width} ${height}`);
  svg.select('.root').attr('transform', `translate(${margin.left},${margin.top})`);
  gEmpty.attr('transform', `translate(${width / 2}, ${height / 2})`);
  if (currentData) render(currentData);
}

export function setData(data) {
  currentData = data;
  hasReceivedData = true;
  render(data);
}

function render(data) {
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const hasData = data && data.points && data.points.length > 0;
  gEmpty.style('display', hasData || !hasReceivedData ? 'none' : null);
  if (!hasData) {
    gPoints.selectAll('*').remove();
    gAxisX.selectAll('*').remove();
    gAxisY.selectAll('*').remove();
    gMedianLine.selectAll('*').remove();
    gGrid.selectAll('*').remove();
    return;
  }

  const maxLap = d3.max(data.points, d => d.lap) || 1;
  // Y-domain: race-pace cloud, with some headroom for outliers
  const fastestSec = data.fastest / 1000;
  const medianSec = data.median / 1000;
  // Cap top at 1.5x median or actual slowest, whichever is smaller
  const topSec = Math.min(data.slowest / 1000, medianSec * 1.6);

  xScale = d3.scaleLinear().domain([1, maxLap]).range([0, innerW]);
  yScale = d3.scaleLinear()
    .domain([fastestSec * 0.995, topSec * 1.005])
    .range([innerH, 0])
    .nice();

  gAxisX
    .attr('transform', `translate(0, ${innerH})`)
    .transition().duration(TRANS)
    .call(d3.axisBottom(xScale).ticks(Math.min(12, maxLap)).tickFormat(d3.format('d')));

  gAxisY
    .transition().duration(TRANS)
    .call(d3.axisLeft(yScale)
      .ticks(6)
      .tickFormat(s => formatSec(s)));

  // Horizontal grid
  const yTicks = yScale.ticks(6);
  gGrid.selectAll('line.h')
    .data(yTicks)
    .join(
      enter => enter.append('line').attr('class', 'h')
        .attr('x1', 0).attr('x2', innerW)
        .attr('y1', d => yScale(d)).attr('y2', d => yScale(d)),
      update => update.transition().duration(TRANS)
        .attr('x2', innerW)
        .attr('y1', d => yScale(d)).attr('y2', d => yScale(d)),
      exit => exit.remove()
    );

  // Median line: the visual baseline of "race pace"
  gMedianLine.selectAll('line.median-line').data([medianSec])
    .join(
      enter => enter.append('line').attr('class', 'median-line')
        .attr('x1', 0).attr('x2', innerW)
        .attr('y1', d => yScale(d)).attr('y2', d => yScale(d))
        .attr('opacity', 0)
        .call(e => e.transition().duration(TRANS).attr('opacity', 1)),
      update => update.transition().duration(TRANS)
        .attr('x2', innerW)
        .attr('y1', d => yScale(d)).attr('y2', d => yScale(d)),
      exit => exit.remove()
    );
  gMedianLine.selectAll('text.median-label').data([medianSec])
    .join(
      enter => enter.append('text').attr('class', 'median-label')
        .attr('x', innerW + 4)
        .attr('y', d => yScale(d))
        .attr('dy', '0.35em')
        .text(d => `median ${formatSec(d)}`),
      update => update.transition().duration(TRANS)
        .attr('x', innerW + 4)
        .attr('y', d => yScale(d))
        .text(d => `median ${formatSec(d)}`),
      exit => exit.remove()
    );

  // Cap outliers at the top of the visible domain so they render as a strip
  // along the chart top (still hoverable, not lost off-screen).
  const yMax = yScale.domain()[1];

  gPoints.selectAll('circle.laptime-dot')
    .data(data.points, d => `${d.driverId}:${d.lap}`)
    .join(
      enter => enter.append('circle')
        .attr('class', 'laptime-dot')
        .classed('outlier', d => d.isOutlier)
        .attr('data-driver', d => d.driverId)
        .attr('data-constructor', d => d.constructorId)
        .attr('cx', d => xScale(d.lap))
        .attr('cy', d => yScale(Math.min(d.seconds, yMax)))
        .attr('r', 0)
        .attr('fill', d => constructorColor(d.constructorId))
        .on('mouseenter', (ev, d) => {
          setState({ hoveredDriver: d.driverId });
          const drv = data.drivers.find(x => x.driverId === d.driverId);
          tip.show(`
            <div class="t-title">${drv ? drv.name : '-'} (${drv ? drv.code : '???'})</div>
            <div class="t-row"><span>Lap</span><b>${d.lap}</b></div>
            <div class="t-row"><span>Time</span><b>${formatSec(d.seconds)}</b></div>
            <div class="t-row"><span>Δ to median</span><b>${(d.seconds - medianSec >= 0 ? '+' : '')}${(d.seconds - medianSec).toFixed(3)}s</b></div>
            ${d.isOutlier ? '<div class="t-row hint" style="margin-top:4px"><span></span><span>Likely pit / SC / in-out lap</span></div>' : ''}
          `, ev);
        })
        .on('mousemove', tip.move)
        .on('mouseleave', () => { setState({ hoveredDriver: null }); tip.hide(); })
        .call(e => e.transition().duration(TRANS)
          .delay((_, i) => i * 0.4)
          .attr('r', d => d.isOutlier ? 2 : 2.6)),
      update => update
        .classed('outlier', d => d.isOutlier)
        .attr('data-constructor', d => d.constructorId)
        .attr('fill', d => constructorColor(d.constructorId))
        .call(u => u.transition().duration(TRANS)
          .attr('cx', d => xScale(d.lap))
          .attr('cy', d => yScale(Math.min(d.seconds, yMax)))
          .attr('r', d => d.isOutlier ? 2 : 2.6)),
      exit => exit.call(x => x.transition().duration(200).attr('r', 0).remove())
    );

  applyHighlight();
}

function formatSec(s) {
  // seconds → "1:32.456" or "92.456"
  if (s < 60) return s.toFixed(3) + 's';
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(3).padStart(6, '0')}`;
}

function applyHighlight() {
  const hovered = state.hoveredDriver;
  const selected = state.selectedDrivers;
  const constructor = state.highlightedConstructor;
  gPoints.selectAll('circle.laptime-dot').classed('dimmed', d => {
    if (hovered != null) return d.driverId !== hovered;
    if (constructor != null) return d.constructorId !== constructor;
    if (selected.size > 0) return !selected.has(d.driverId);
    return false;
  });
}
