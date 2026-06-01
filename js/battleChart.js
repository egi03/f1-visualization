// Championship Battle: cumulative-points trajectory of season's top contenders.
// Animated line chart with one path per driver, win markers, hover guide,
// and click-to-pin selection that syncs with the radar chart.

import { state, set as setState, on } from './state.js';
import { constructorColor } from './data.js';
import * as tip from './tooltip.js';

const margin = { top: 16, right: 100, bottom: 36, left: 50 };
const TRANS = 700;

let host, svg, gAxisX, gAxisY, gGrid, gHit, gLines, gDots, gLabels, gRoundTicks, gEmpty;
let hoverLine, hoverDot;
let xScale, yScale;
let width = 0, height = 0;
let currentData = { rounds: [], drivers: [] };
let hasReceivedData = false;

export function init(selector) {
  host = d3.select(selector);
  svg = host.append('svg').attr('class', 'battle-svg');
  const root = svg.append('g').attr('class', 'root');
  gGrid = root.append('g').attr('class', 'grid');
  gAxisX = root.append('g').attr('class', 'axis x-axis');
  gAxisY = root.append('g').attr('class', 'axis y-axis');
  gRoundTicks = root.append('g').attr('class', 'battle-round-ticks');
  gHit = root.append('g').attr('class', 'hit-area');
  gLines = root.append('g').attr('class', 'lines');
  gDots = root.append('g').attr('class', 'dots');
  gLabels = root.append('g').attr('class', 'labels');

  // Hover guide
  hoverLine = root.append('line').attr('class', 'battle-hover-line');

  gEmpty = svg.append('g').attr('class', 'empty-state');
  gEmpty.append('text')
    .attr('class', 'empty-state-text')
    .attr('text-anchor', 'middle')
    .text('No standings data for this season.');

  const ro = new ResizeObserver(() => resize());
  ro.observe(host.node());
  resize();

  on('state:selectedDrivers', () => applyHighlight());
  on('state:hoveredDriver', () => applyHighlight());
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
  render(currentData, true);
}

function render(data, animate) {
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const hasData = data.drivers.length > 0 && data.rounds.length > 0;
  gEmpty.style('display', hasData || !hasReceivedData ? 'none' : null);
  if (!hasData) {
    gLines.selectAll('*').remove();
    gHit.selectAll('*').remove();
    gDots.selectAll('*').remove();
    gLabels.selectAll('*').remove();
    gAxisX.selectAll('*').remove();
    gAxisY.selectAll('*').remove();
    gRoundTicks.selectAll('*').remove();
    gGrid.selectAll('*').remove();
    renderLegend();
    return;
  }

  const maxRound = data.rounds.length;
  const maxPoints = d3.max(data.drivers, d => d3.max(d.points) || 0) || 1;

  xScale = d3.scaleLinear().domain([1, Math.max(2, maxRound)]).range([0, innerW]);
  yScale = d3.scaleLinear().domain([0, maxPoints * 1.05 || 1]).nice().range([innerH, 0]);

  // Axes
  gAxisX
    .attr('transform', `translate(0, ${innerH})`)
    .transition().duration(TRANS)
    .call(d3.axisBottom(xScale).ticks(Math.min(maxRound, 12)).tickFormat(d3.format('d')));

  gAxisY.transition().duration(TRANS)
    .call(d3.axisLeft(yScale).ticks(6).tickFormat(d3.format('d')));

  // Y grid
  const gridVals = yScale.ticks(6);
  gGrid.selectAll('line.h')
    .data(gridVals)
    .join(
      enter => enter.append('line').attr('class', 'h')
        .attr('x1', 0).attr('x2', innerW)
        .attr('y1', d => yScale(d)).attr('y2', d => yScale(d)),
      update => update.transition().duration(TRANS)
        .attr('x2', innerW)
        .attr('y1', d => yScale(d)).attr('y2', d => yScale(d)),
      exit => exit.remove()
    );

  // Round ticks at the bottom + race name on hover (very subtle)
  gRoundTicks.selectAll('g.tick')
    .data(data.rounds, d => d.raceId)
    .join(
      enter => {
        const g = enter.append('g').attr('class', 'tick battle-race-tick')
          .attr('transform', d => `translate(${xScale(d.round)}, 0)`);
        g.append('line')
          .attr('y1', 0).attr('y2', innerH);
        return g;
      },
      update => update.transition().duration(TRANS)
        .attr('transform', d => `translate(${xScale(d.round)}, 0)`),
      exit => exit.remove()
    );

  // Line generator (skip nulls; driver may not have had a result yet)
  const lineGen = d3.line()
    .defined(d => d.value != null)
    .x(d => xScale(d.round))
    .y(d => yScale(d.value))
    .curve(d3.curveMonotoneX);

  const series = data.drivers.map(d => ({
    ...d,
    series: d.points.map((p, i) => ({ round: data.rounds[i].round, value: p })),
  }));

  // Hover hit-area paths
  const onLineEnter = (ev, d) => {
    setState({ hoveredDriver: d.driverId });
    tip.show(buildTooltip(d, data), ev);
  };
  const onLineLeave = () => { setState({ hoveredDriver: null }); tip.hide(); };

  gHit.selectAll('path.battle-hit')
    .data(series, d => d.driverId)
    .join(
      enter => enter.append('path')
        .attr('class', 'battle-hit')
        .attr('d', d => lineGen(d.series))
        .on('mouseenter', onLineEnter)
        .on('mousemove', tip.move)
        .on('mouseleave', onLineLeave)
        .on('click', (_, d) => toggleSelection(d.driverId)),
      update => update.call(u => u.transition().duration(TRANS)
        .attr('d', d => lineGen(d.series))),
      exit => exit.remove()
    );

  // Visible lines
  gLines.selectAll('path.battle-line')
    .data(series, d => d.driverId)
    .join(
      enter => enter.append('path')
        .attr('class', 'battle-line')
        .attr('stroke', d => constructorColor(d.constructorId))
        .attr('d', d => lineGen(d.series))
        .attr('opacity', 0)
        .call(e => {
          // Draw-on animation: clip with stroke-dasharray
          e.each(function() {
            const len = this.getTotalLength ? this.getTotalLength() : 0;
            d3.select(this)
              .attr('stroke-dasharray', `${len} ${len}`)
              .attr('stroke-dashoffset', len)
              .attr('opacity', 1)
              .transition().duration(900)
              .attr('stroke-dashoffset', 0)
              .on('end', function() { d3.select(this).attr('stroke-dasharray', null); });
          });
        }),
      update => update
        .attr('stroke', d => constructorColor(d.constructorId))
        .call(u => u.transition().duration(TRANS)
          .attr('d', d => lineGen(d.series))
          .attr('opacity', 1)),
      exit => exit.call(x => x.transition().duration(300).attr('opacity', 0).remove())
    );

  // Round dots: bigger + glowing on race wins
  const dotData = series.flatMap(d =>
    d.series
      .filter(p => p.value != null)
      .map((p, i) => ({
        key: `${d.driverId}:${p.round}`,
        driverId: d.driverId,
        constructorId: d.constructorId,
        round: p.round,
        value: p.value,
        win: !!d.wins[i],
      }))
  );

  gDots.selectAll('circle.battle-dot')
    .data(dotData, d => d.key)
    .join(
      enter => enter.append('circle')
        .attr('class', 'battle-dot')
        .classed('win', d => d.win)
        .attr('cx', d => xScale(d.round))
        .attr('cy', d => yScale(d.value))
        .attr('r', 0)
        .attr('fill', d => constructorColor(d.constructorId))
        .call(e => e.transition().duration(TRANS).delay((_, i) => i * 4)
          .attr('r', d => d.win ? 5 : 3)),
      update => update
        .classed('win', d => d.win)
        .attr('fill', d => constructorColor(d.constructorId))
        .call(u => u.transition().duration(TRANS)
          .attr('cx', d => xScale(d.round))
          .attr('cy', d => yScale(d.value))
          .attr('r', d => d.win ? 5 : 3)),
      exit => exit.call(x => x.transition().duration(200).attr('r', 0).remove())
    );

  // End-of-line driver labels (collision-avoided)
  const labelItems = computeLabelLayout(series, yScale, innerW);
  gLabels.selectAll('text.battle-end-label')
    .data(labelItems, d => d.driverId)
    .join(
      enter => enter.append('text')
        .attr('class', 'battle-end-label')
        .attr('fill', d => constructorColor(d.constructorId))
        .attr('x', d => d.x)
        .attr('y', d => d.y)
        .text(d => d.code)
        .attr('opacity', 0)
        .call(e => e.transition().duration(TRANS).delay(700).attr('opacity', 1)),
      update => update
        .attr('fill', d => constructorColor(d.constructorId))
        .text(d => d.code)
        .call(u => u.transition().duration(TRANS)
          .attr('x', d => d.x).attr('y', d => d.y).attr('opacity', 1)),
      exit => exit.call(x => x.transition().duration(200).attr('opacity', 0).remove())
    );

  applyHighlight();
  renderLegend();
}

function buildTooltip(d, data) {
  const finalPts = d.finalPoints;
  // Best result narrative
  const rounds = d.series ? d.series.filter(p => p.value != null) : [];
  const lastPts = rounds.length ? rounds[rounds.length - 1].value : 0;
  const wins = d.wins ? d.wins.filter(Boolean).length : 0;

  return `
    <div class="t-title">${d.name} (${d.code})</div>
    <div class="t-row"><span>Final position</span><b>P${d.finalPos}</b></div>
    <div class="t-row"><span>Final points</span><b>${finalPts}</b></div>
    <div class="t-row"><span>Race wins</span><b>${wins}</b></div>
    <div class="t-row"><span>Latest round shown</span><b>${lastPts} pts</b></div>
  `;
}

function computeLabelLayout(series, yScale, innerW) {
  const ROW = 14;
  const x = innerW + 6;
  const items = series.map(d => {
    const last = d.series.filter(p => p.value != null).slice(-1)[0];
    return {
      driverId: d.driverId,
      constructorId: d.constructorId,
      code: d.code,
      x,
      y: last ? yScale(last.value) + 4 : 0,
    };
  }).sort((a, b) => a.y - b.y);
  for (let i = 1; i < items.length; i++) {
    if (items[i].y - items[i - 1].y < ROW) items[i].y = items[i - 1].y + ROW;
  }
  return items;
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
  const hovered = state.hoveredDriver;
  const selected = state.selectedDrivers;
  const constructor = state.highlightedConstructor;
  const dimFn = (d) => {
    if (hovered != null) return d.driverId !== hovered;
    if (constructor != null) return d.constructorId !== constructor;
    if (selected.size > 0) return !selected.has(d.driverId);
    return false;
  };
  gLines.selectAll('path.battle-line')
    .classed('selected', d => selected.has(d.driverId))
    .classed('dimmed', dimFn);
  gDots.selectAll('circle.battle-dot').classed('dimmed', dimFn);
  gLabels.selectAll('text.battle-end-label').classed('dimmed', dimFn);

  // Keep the legend chips in sync so a clicked driver shows as selected.
  d3.select('#battle-legend').selectAll('span.chip')
    .classed('selected', d => selected.has(d.driverId));
}

function renderLegend() {
  const legend = d3.select('#battle-legend');
  legend.selectAll('span.chip')
    .data(currentData.drivers, d => d.driverId)
    .join(
      enter => enter.append('span')
        .attr('class', 'chip')
        .html(d => chipHtml(d))
        .on('click', (_, d) => toggleSelection(d.driverId))
        .on('mouseenter', (_, d) => setState({ hoveredDriver: d.driverId }))
        .on('mouseleave', () => setState({ hoveredDriver: null })),
      update => update.html(d => chipHtml(d)),
      exit => exit.remove()
    )
    .classed('selected', d => state.selectedDrivers.has(d.driverId));
}

function chipHtml(d) {
  const color = constructorColor(d.constructorId);
  return `<span class="swatch" style="background:${color}"></span>P${d.finalPos} · ${d.code} · ${d.finalPoints}`;
}
