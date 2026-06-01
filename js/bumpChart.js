// Animated bump chart: lap-by-lap position over the course of one race.
// Uses strict enter/update/exit pattern via .join(). All updates are transitioned.
// Adds pit-stop markers (gold dots on the line) and a lap-cursor guideline.

import { state, set as setState, on } from './state.js';
import { constructorColor } from './data.js';
import * as tip from './tooltip.js';

const margin = { top: 20, right: 110, bottom: 38, left: 44 };

let svg, gAxisX, gAxisY, gGrid, gHit, gLines, gLabels, gPits, gCursor, gEmpty;
let xTitle, yTitle, host;
let xScale, yScale, lineGen;
let width = 0, height = 0;
let currentData = { drivers: [], maxLap: 1 };
let hasReceivedData = false;
let lastMaxLap = -1;
let lastInnerW = -1, lastInnerH = -1;

const TRANS = 600;       // race change / resize
const TRANS_LAP = 220;   // scrub / play tick, short so transitions don't pile up

export function init(selector) {
  host = d3.select(selector);
  svg = host.append('svg').attr('class', 'bump-svg');

  const root = svg.append('g').attr('class', 'root');
  gGrid = root.append('g').attr('class', 'grid');
  gAxisX = root.append('g').attr('class', 'axis x-axis');
  gAxisY = root.append('g').attr('class', 'axis y-axis');
  gHit = root.append('g').attr('class', 'hit-area');
  gLines = root.append('g').attr('class', 'lines');
  gPits = root.append('g').attr('class', 'pits');
  gLabels = root.append('g').attr('class', 'labels');
  gCursor = root.append('g').attr('class', 'cursor');
  gCursor.append('line').attr('class', 'lap-cursor');

  xTitle = root.append('text').attr('class', 'axis-title axis-title-x')
    .attr('text-anchor', 'middle').text('Lap');
  yTitle = root.append('text').attr('class', 'axis-title axis-title-y')
    .attr('text-anchor', 'middle').text('Position');

  gEmpty = svg.append('g').attr('class', 'empty-state');
  gEmpty.append('text')
    .attr('class', 'empty-state-text')
    .attr('text-anchor', 'middle')
    .text('No lap-by-lap data for this race.');

  const ro = new ResizeObserver(() => resize());
  ro.observe(host.node());
  resize();

  on('state:hoveredDriver', () => applyHighlight());
  on('state:selectedDrivers', () => applyHighlight());
  on('state:highlightedConstructor', () => applyHighlight());
}

function resize() {
  const rect = host.node().getBoundingClientRect();
  width = Math.max(400, rect.width);
  height = Math.max(360, rect.height);
  svg.attr('viewBox', `0 0 ${width} ${height}`);
  svg.select('.root').attr('transform', `translate(${margin.left},${margin.top})`);
  gEmpty.attr('transform', `translate(${width / 2}, ${height / 2})`);
  render(currentData, false);
}

export function setData(data) {
  currentData = data;
  hasReceivedData = true;
  setState({ maxLap: data.maxLap, currentLap: Math.min(state.currentLap, data.maxLap) });
  render(currentData, true);
}

export function setLap(lap) {
  if (!currentData.drivers.length) return;
  // Interrupt in-flight transitions so rapid scrubbing doesn't queue.
  gLines.selectAll('path.bump-line').interrupt();
  gLabels.selectAll('text.bump-end-label').interrupt();
  gPits.selectAll('circle.pit-marker').interrupt();
  gCursor.select('line.lap-cursor').interrupt();
  render(currentData, false);
}

function render(data, fullRebuild) {
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const hasData = data.drivers.length > 0;
  gEmpty.style('display', hasData || !hasReceivedData ? 'none' : null);
  if (!hasData) {
    gGrid.selectAll('*').remove();
    gLines.selectAll('*').remove();
    gHit.selectAll('*').remove();
    gLabels.selectAll('*').remove();
    gPits.selectAll('*').remove();
    gCursor.select('line').attr('opacity', 0);
    gAxisX.selectAll('*').remove();
    gAxisY.selectAll('*').remove();
    xTitle.style('display', 'none');
    yTitle.style('display', 'none');
    lastMaxLap = -1; lastInnerW = -1; lastInnerH = -1;
    renderLegend();
    return;
  }
  xTitle.style('display', null).attr('x', innerW / 2).attr('y', innerH + 32);
  yTitle.style('display', null)
    .attr('transform', `translate(${-32}, ${innerH / 2}) rotate(-90)`);

  // Scales, recomputed every call (cheap); used by line generator and pit dots.
  xScale = d3.scaleLinear().domain([1, Math.max(2, data.maxLap)]).range([0, innerW]);
  const maxPos = d3.max(data.drivers, d => d3.max(d.laps, p => p.position)) || 20;
  const yMax = Math.max(20, maxPos);
  yScale = d3.scaleLinear().domain([0.5, yMax + 0.5]).range([0, innerH]);

  lineGen = d3.line()
    .x(d => xScale(d.lap))
    .y(d => yScale(d.position))
    .curve(d3.curveMonotoneX);

  // Only redraw axes/grid when the layout (maxLap, size) actually changed.
  // Per-lap scrubbing/playback leaves these untouched, a big smoothness win.
  const layoutChanged = fullRebuild
    || data.maxLap !== lastMaxLap
    || innerW !== lastInnerW
    || innerH !== lastInnerH;

  if (layoutChanged) {
    gAxisX
      .attr('transform', `translate(0, ${innerH})`)
      .transition().duration(TRANS)
      .call(d3.axisBottom(xScale).ticks(Math.min(15, data.maxLap)).tickFormat(d3.format('d')));

    gAxisY.transition().duration(TRANS)
      .call(d3.axisLeft(yScale).tickValues(d3.range(1, yMax + 1)).tickFormat(d3.format('d')));

    const gridRows = d3.range(1, Math.floor(yScale.domain()[1]) + 1);
    gGrid.selectAll('line.h')
      .data(gridRows)
      .join(
        enter => enter.append('line').attr('class', 'h')
          .attr('x1', 0).attr('x2', innerW)
          .attr('y1', d => yScale(d)).attr('y2', d => yScale(d)),
        update => update.transition().duration(TRANS)
          .attr('x2', innerW)
          .attr('y1', d => yScale(d)).attr('y2', d => yScale(d)),
        exit => exit.remove()
      );

    lastMaxLap = data.maxLap;
    lastInnerW = innerW;
    lastInnerH = innerH;
  }

  // Per-update transition duration: short for lap ticks, long for race changes.
  const T = fullRebuild ? TRANS : TRANS_LAP;

  // Filter driver lap points up to currentLap
  const isFinisher = (sid) => sid === 1 || (sid >= 11 && sid <= 19);
  const lap = state.currentLap;
  const visible = data.drivers.map(d => {
    const pts = d.laps.filter(p => p.lap <= lap);
    const dnf = lap > d.lastLap && !isFinisher(d.statusId);
    return { ...d, points: pts, isDnf: dnf };
  }).filter(d => d.points.length > 0);

  const onLineEnter = (ev, d) => {
    setState({ hoveredDriver: d.driverId });
    const stops = d.pits ? d.pits.length : 0;
    tip.show(
      `<div class="t-title">${d.name} (${d.code})</div>
       <div class="t-row"><span>Position at lap ${state.currentLap}</span><b>${posAt(d, state.currentLap)}</b></div>
       <div class="t-row"><span>Status</span><b>${d.statusText}</b></div>
       <div class="t-row"><span>Laps completed</span><b>${d.lastLap}</b></div>
       <div class="t-row"><span>Pit stops</span><b>${stops}</b></div>`, ev);
  };
  const onLineLeave = () => { setState({ hoveredDriver: null }); tip.hide(); };

  gHit.selectAll('path.bump-hit')
    .data(visible, d => d.driverId)
    .join(
      enter => enter.append('path')
        .attr('class', 'bump-hit')
        .attr('data-driver', d => d.driverId)
        .attr('d', d => lineGen(d.points))
        .on('mouseenter', onLineEnter)
        .on('mousemove', tip.move)
        .on('mouseleave', onLineLeave)
        .on('click', (ev, d) => toggleSelection(d.driverId)),
      update => update.call(u => u.transition().duration(T)
        .attr('d', d => lineGen(d.points))),
      exit => exit.remove()
    );

  gLines.selectAll('path.bump-line')
    .data(visible, d => d.driverId)
    .join(
      enter => enter.append('path')
        .attr('class', 'bump-line')
        .attr('data-driver', d => d.driverId)
        .attr('stroke', d => constructorColor(d.constructorId))
        .attr('d', d => lineGen(d.points))
        .attr('opacity', 0)
        .call(e => e.transition().duration(T).attr('opacity', 1)),
      update => update
        .attr('stroke', d => constructorColor(d.constructorId))
        .call(u => u.transition().duration(T)
          .attr('d', d => lineGen(d.points))
          .attr('opacity', 1)),
      exit => exit
        .call(x => x.transition().duration(T)
          .attr('opacity', 0).remove())
    )
    .classed('dnf', d => d.isDnf)
    .classed('selected', d => state.selectedDrivers.has(d.driverId));

  // Pit-stop markers: gold dots sitting on the line at the lap of each stop.
  // Position taken from the previous-lap data point (close enough visually).
  const pitDots = [];
  for (const d of visible) {
    if (!d.pits) continue;
    for (const pl of d.pits) {
      if (pl > lap) continue;
      // Find position at that lap (closest data point at or before pl)
      const pp = d.laps.filter(x => x.lap <= pl).slice(-1)[0];
      if (!pp) continue;
      pitDots.push({
        key: `${d.driverId}:${pl}`,
        driverId: d.driverId,
        constructorId: d.constructorId,
        lap: pl,
        position: pp.position,
        isDnf: d.isDnf,
      });
    }
  }
  gPits.selectAll('circle.pit-marker')
    .data(pitDots, d => d.key)
    .join(
      enter => enter.append('circle')
        .attr('class', 'pit-marker')
        .attr('cx', d => xScale(d.lap))
        .attr('cy', d => yScale(d.position))
        .attr('r', 0)
        .call(e => e.transition().duration(T).attr('r', 3)),
      update => update.call(u => u.transition().duration(T)
        .attr('cx', d => xScale(d.lap))
        .attr('cy', d => yScale(d.position))
        .attr('r', 3)),
      exit => exit.call(x => x.transition().duration(200).attr('r', 0).remove())
    );

  // Lap cursor: vertical line at current lap. Snap during scrub (T is short)
  // so it tracks the slider, glide on race change.
  gCursor.select('line.lap-cursor')
    .attr('opacity', 1)
    .transition().duration(T).ease(d3.easeCubicOut)
    .attr('x1', xScale(lap)).attr('x2', xScale(lap))
    .attr('y1', 0).attr('y2', innerH);

  // End-of-line labels
  const labelData = computeLabelLayout(visible, yScale, innerW);
  gLabels.selectAll('text.bump-end-label')
    .data(labelData, d => d.driverId)
    .join(
      enter => enter.append('text')
        .attr('class', 'bump-end-label')
        .attr('data-driver', d => d.driverId)
        .attr('fill', d => constructorColor(d.constructorId))
        .attr('x', d => d.x)
        .attr('y', d => d.y)
        .attr('opacity', 0)
        .text(d => d.code)
        .call(e => e.transition().duration(T)
          .attr('opacity', d => d.isDnf ? 0.45 : 1)),
      update => update
        .attr('fill', d => constructorColor(d.constructorId))
        .text(d => d.code)
        .call(u => u.transition().duration(T)
          .attr('x', d => d.x)
          .attr('y', d => d.y)
          .attr('opacity', d => d.isDnf ? 0.45 : 1)),
      exit => exit.call(x => x.transition().duration(T).attr('opacity', 0).remove())
    );

  applyHighlight();
  // Legend only depends on the driver list (one race), not on the current lap.
  // Re-render only on race change to avoid pointless DOM churn while scrubbing.
  if (fullRebuild) renderLegend();
}

function computeLabelLayout(visible, yScale, innerW) {
  const ROW = 12;
  const x = innerW + 6;
  const items = visible.map(d => {
    const last = d.points[d.points.length - 1];
    return {
      driverId: d.driverId,
      constructorId: d.constructorId,
      code: d.code,
      isDnf: d.isDnf,
      x,
      y: yScale(last.position) + 3,
      _pos: last.position,
    };
  }).sort((a, b) => a.y - b.y);
  for (let i = 1; i < items.length; i++) {
    if (items[i].y - items[i - 1].y < ROW) items[i].y = items[i - 1].y + ROW;
  }
  return items;
}

function posAt(d, lap) {
  const p = d.points && d.points.length
    ? d.points[d.points.length - 1]
    : d.laps.filter(x => x.lap <= lap).slice(-1)[0];
  return p ? p.position : '-';
}

function toggleSelection(driverId) {
  const next = new Set(state.selectedDrivers);
  if (next.has(driverId)) next.delete(driverId);
  else {
    if (next.size >= 4) {
      const first = next.values().next().value;
      next.delete(first);
    }
    next.add(driverId);
  }
  setState({ selectedDrivers: next });
}

function applyHighlight() {
  if (!gLines) return;
  const hovered = state.hoveredDriver;
  const selected = state.selectedDrivers;
  const constructor = state.highlightedConstructor;
  const dimFn = (d) => {
    if (hovered != null) return d.driverId !== hovered;
    if (constructor != null) return d.constructorId !== constructor;
    if (selected.size > 0) return !selected.has(d.driverId);
    return false;
  };

  gLines.selectAll('path.bump-line')
    .classed('selected', d => selected.has(d.driverId))
    .classed('dimmed', dimFn);

  gLabels.selectAll('text.bump-end-label').classed('dimmed', dimFn);
  gPits.selectAll('circle.pit-marker').classed('dimmed', dimFn);

  // Keep the legend chips in sync so a clicked driver shows as selected.
  d3.select('#bump-legend').selectAll('span.chip')
    .classed('selected', d => selected.has(d.driverId));
}

function renderLegend() {
  const legend = d3.select('#bump-legend');
  legend.selectAll('span.chip')
    .data(currentData.drivers, d => d.driverId)
    .join(
      enter => enter.append('span')
        .attr('class', 'chip')
        .attr('data-driver', d => d.driverId)
        .html(d => `<span class="swatch" style="background:${constructorColor(d.constructorId)}"></span>${d.code}`)
        .on('click', (ev, d) => toggleSelection(d.driverId))
        .on('mouseenter', (ev, d) => setState({ hoveredDriver: d.driverId }))
        .on('mouseleave', () => setState({ hoveredDriver: null })),
      update => update
        .html(d => `<span class="swatch" style="background:${constructorColor(d.constructorId)}"></span>${d.code}`),
      exit => exit.remove()
    )
    .classed('selected', d => state.selectedDrivers.has(d.driverId));
}
