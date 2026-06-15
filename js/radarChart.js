import { state, on } from './state.js';
import { driverColor } from './data.js';
import * as tip from './tooltip.js';

const margin = { top: 30, right: 30, bottom: 30, left: 30 };

const AXES = [
  { key: 'avgGrid',   label: 'Grid (avg)',     min: 1,  max: 20, invert: true,  format: v => v.toFixed(1) },
  { key: 'avgFinish', label: 'Finish (avg)',   min: 1,  max: 20, invert: true,  format: v => v.toFixed(1) },
  { key: 'avgPit',    label: 'Pit time',       min: 18, max: 40, invert: true,  format: v => `${v.toFixed(2)}s` },
  { key: 'dnfPct',    label: 'Reliability',    min: 0,  max: 60, invert: true,  format: v => `${v.toFixed(0)}% DNF` },
];

let svg, gAxes, gRings, gAreas, gVertices, gRingLabels, gHelp, host;
let radius = 100;
let centerX = 0, centerY = 0;
let scales = new Map();
let currentData = [];

const TRANS = 700;

export function init(selector) {
  host = d3.select(selector);
  svg = host.append('svg').attr('class', 'radar-svg');
  const root = svg.append('g').attr('class', 'root');
  gRings = root.append('g').attr('class', 'radar-rings');
  gAxes = root.append('g').attr('class', 'radar-axis');
  gRingLabels = root.append('g').attr('class', 'radar-ring-labels');
  gAreas = root.append('g').attr('class', 'radar-areas');
  gVertices = root.append('g').attr('class', 'radar-vertices');
  gHelp = root.append('g').attr('class', 'radar-help');

  svg.append('defs').attr('class', 'radar-defs');

  const ro = new ResizeObserver(() => resize());
  ro.observe(host.node());
  resize();
}

function resize() {
  const rect = host.node().getBoundingClientRect();
  const w = Math.max(280, rect.width);
  const h = Math.max(280, rect.height);
  svg.attr('viewBox', `0 0 ${w} ${h}`);
  centerX = w / 2;
  centerY = h / 2;
  radius = Math.min(w, h) / 2 - 50;
  svg.select('.root').attr('transform', `translate(${centerX}, ${centerY})`);

  for (const ax of AXES) {
    scales.set(ax.key, d3.scaleLinear().domain([ax.min, ax.max]).range([0, 1]));
  }

  drawSkeleton();
  if (currentData.length) render(currentData, false);
  else renderEmpty();
}

function angleFor(i) {
  return (Math.PI * 2 * i) / AXES.length - Math.PI / 2;
}

function point(value, axis, i) {
  const s = scales.get(axis.key);
  let norm = s(value);
  norm = Math.max(0, Math.min(1, norm));
  if (axis.invert) norm = 1 - norm; // lower raw value is better (grid pos, finish pos, pit time, DNF%); invert so bigger polygon = better driver
  const r = norm * radius;
  const a = angleFor(i);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

function polygon(d) {
  return AXES.map((ax, i) => point(d[ax.key], ax, i));
}

function pathFor(d) {
  const pts = polygon(d);
  return 'M' + pts.map(p => p.join(',')).join('L') + 'Z';
}

function drawSkeleton() {
  const RINGS = 5;

  // Concentric rings
  gRings.selectAll('circle.radar-ring')
    .data(d3.range(1, RINGS + 1))
    .join(
      enter => enter.append('circle').attr('class', 'radar-ring')
        .attr('r', d => (radius * d) / RINGS),
      update => update.transition().duration(TRANS).attr('r', d => (radius * d) / RINGS),
      exit => exit.remove()
    );

  gRingLabels.selectAll('text.radar-ring-label')
    .data(d3.range(1, RINGS + 1))
    .join(
      enter => enter.append('text').attr('class', 'radar-ring-label')
        .attr('x', 4)
        .attr('y', d => -(radius * d) / RINGS + 3)
        .text(d => `${Math.round((d / RINGS) * 100)}%`),
      update => update.transition().duration(TRANS)
        .attr('y', d => -(radius * d) / RINGS + 3)
        .text(d => `${Math.round((d / RINGS) * 100)}%`),
      exit => exit.remove()
    );

  // Axis lines
  gAxes.selectAll('line.axis-line')
    .data(AXES)
    .join(
      enter => enter.append('line').attr('class', 'axis-line')
        .attr('x1', 0).attr('y1', 0)
        .attr('x2', (_, i) => Math.cos(angleFor(i)) * radius)
        .attr('y2', (_, i) => Math.sin(angleFor(i)) * radius),
      update => update
        .attr('x2', (_, i) => Math.cos(angleFor(i)) * radius)
        .attr('y2', (_, i) => Math.sin(angleFor(i)) * radius),
      exit => exit.remove()
    );

  const anchorFor = (i) => {
    const c = Math.cos(angleFor(i));
    if (c > 0.2) return 'start';
    if (c < -0.2) return 'end';
    return 'middle';
  };
  gAxes.selectAll('text.axis-label')
    .data(AXES)
    .join(
      enter => enter.append('text').attr('class', 'axis-label')
        .attr('text-anchor', (_, i) => anchorFor(i))
        .attr('dy', '0.32em')
        .attr('x', (_, i) => Math.cos(angleFor(i)) * (radius + 22))
        .attr('y', (_, i) => Math.sin(angleFor(i)) * (radius + 22))
        .text(ax => ax.label),
      update => update
        .attr('text-anchor', (_, i) => anchorFor(i))
        .attr('x', (_, i) => Math.cos(angleFor(i)) * (radius + 22))
        .attr('y', (_, i) => Math.sin(angleFor(i)) * (radius + 22))
        .text(ax => ax.label),
      exit => exit.remove()
    );
}

export function setData(driverEntries) {
  currentData = driverEntries;
  render(driverEntries, true);
  renderLegend(driverEntries);
}

function renderEmpty() {
  gHelp.selectAll('*').remove();
  gAreas.selectAll('path.radar-area').call(x => x.transition().duration(200).style('opacity', 0).remove());
  gVertices.selectAll('circle.radar-vertex').call(x => x.transition().duration(200).attr('r', 0).remove());

  const help = gHelp.append('g').attr('class', 'radar-empty');
  help.append('circle')
    .attr('r', 28)
    .attr('fill', 'none')
    .style('stroke', 'var(--accent)')
    .attr('stroke-dasharray', '3 4')
    .attr('opacity', 0.6);
  help.append('text')
    .attr('text-anchor', 'middle')
    .attr('y', -42)
    .style('fill', 'var(--muted)')
    .attr('font-size', 12)
    .text('Pick 2-4 drivers to compare');
  help.append('text')
    .attr('text-anchor', 'middle')
    .attr('dy', '0.35em')
    .style('fill', 'var(--accent)')
    .attr('font-size', 16)
    .attr('font-weight', 700)
    .text('+');
}

function render(driverEntries, fullRebuild) {
  if (!driverEntries.length) { renderEmpty(); return; }
  gHelp.selectAll('*').remove();

  // Collapsed path at the origin used as the enter/exit state so polygons
  // morph in from (and shrink back to) the center rather than popping.
  const emptyPath = 'M' + AXES.map(() => '0,0').join('L') + 'Z';

  gAreas.selectAll('path.radar-area')
    .data(driverEntries, d => d.driverId)
    .join(
      enter => enter.append('path')
        .attr('class', 'radar-area')
        .attr('data-driver', d => d.driverId)
        .attr('d', emptyPath)
        .attr('stroke', d => driverColor(d.driverId))
        .attr('fill', d => driverColor(d.driverId))
        .style('color', d => driverColor(d.driverId))
        .on('mouseenter', (ev, d) => {
          d3.select(ev.currentTarget).raise();
          tip.show(buildTooltip(d), ev);
          gAreas.selectAll('path.radar-area')
            .transition().duration(200)
            .attr('fill-opacity', e => e.driverId === d.driverId ? 0.45 : 0.05)
            .attr('stroke-opacity', e => e.driverId === d.driverId ? 1 : 0.25);
        })
        .on('mousemove', (ev) => tip.move(ev))
        .on('mouseleave', () => {
          tip.hide();
          gAreas.selectAll('path.radar-area')
            .transition().duration(200)
            .attr('fill-opacity', 0.22)
            .attr('stroke-opacity', 1);
        })
        .call(e => e.transition().duration(TRANS).attr('d', d => pathFor(d))),
      update => update
        .attr('stroke', d => driverColor(d.driverId))
        .attr('fill', d => driverColor(d.driverId))
        .style('color', d => driverColor(d.driverId))
        .call(u => u.transition().duration(TRANS).attr('d', d => pathFor(d))),
      exit => exit
        .call(x => x.transition().duration(TRANS).attr('d', emptyPath).style('opacity', 0).remove())
    );

  // Vertex dots
  const vertexData = driverEntries.flatMap((d) =>
    AXES.map((ax, i) => {
      const [x, y] = point(d[ax.key], ax, i);
      return {
        key: `${d.driverId}:${ax.key}`,
        driverId: d.driverId,
        axisLabel: ax.label,
        value: d[ax.key],
        formatted: ax.format(d[ax.key]),
        x, y,
        color: driverColor(d.driverId),
      };
    })
  );

  gVertices.selectAll('circle.radar-vertex')
    .data(vertexData, v => v.key)
    .join(
      enter => enter.append('circle')
        .attr('class', 'radar-vertex')
        .attr('r', 0)
        .attr('cx', 0).attr('cy', 0)
        .attr('fill', v => v.color)
        .on('mouseenter', (ev, v) => {
          const d = currentData.find(x => x.driverId === v.driverId);
          if (d) tip.show(buildTooltip(d), ev);
        })
        .on('mousemove', tip.move)
        .on('mouseleave', () => tip.hide())
        .call(e => e.transition().duration(TRANS).attr('r', 4).attr('cx', v => v.x).attr('cy', v => v.y)),
      update => update
        .attr('fill', v => v.color)
        .call(u => u.transition().duration(TRANS).attr('cx', v => v.x).attr('cy', v => v.y)),
      exit => exit.call(x => x.transition().duration(TRANS).attr('r', 0).remove())
    );
}

function buildTooltip(d) {
  const rows = AXES.map(ax =>
    `<div class="t-row"><span>${ax.label}</span><b>${ax.format(d[ax.key])}</b></div>`
  ).join('');
  return `<div class="t-title">${d.name} (${d.code})</div>${rows}`;
}

function renderLegend(driverEntries) {
  const legend = d3.select('#radar-legend');
  legend.selectAll('span.chip')
    .data(driverEntries, d => d.driverId)
    .join(
      enter => enter.append('span').attr('class', 'chip selected')
        .html(d => `<span class="swatch" style="background:${driverColor(d.driverId)}"></span>${d.code} · ${d.name}`),
      update => update.html(d => `<span class="swatch" style="background:${driverColor(d.driverId)}"></span>${d.code} · ${d.name}`),
      exit => exit.remove()
    );
  if (!driverEntries.length) {
    legend.html('<span class="hint">Click 2-4 driver lines in the bump or battle chart to compare.</span>');
  }
}
