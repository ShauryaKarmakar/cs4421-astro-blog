import type { TimelinePoint } from './investments';

const SVG = 'http://www.w3.org/2000/svg';
const HEIGHT = 240;
const MARGIN = { top: 14, right: 8, bottom: 28, left: 8 };

export interface ChartText {
  money: (cents: bigint) => string;
  date: (date: string) => string;
}

function shape(name: string, attributes: Record<string, string | number>, text?: string): SVGElement {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Round steps for the vertical axis: 1, 2 or 5 times a power of ten. */
export function axisTicks(low: number, high: number): number[] {
  const raw = Math.max((high - low) / 3, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((times) => times * power).find((size) => size >= raw) ?? raw;
  const first = Math.max(0, Math.floor(low / step) * step);
  const ticks = [first];
  while (ticks[ticks.length - 1] < high) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

/** Draws what was put in and what it is worth. Returns a function that removes the listeners. */
export function drawChart(box: HTMLElement, tip: HTMLElement, points: readonly TimelinePoint[], text: ChartText): () => void {
  const width = Math.max(box.clientWidth, 240);
  const times = points.map(({ date }) => Date.parse(date));
  const amounts = points.flatMap(({ investedCents, valueCents }) => [Number(investedCents), Number(valueCents)]);
  const ticks = axisTicks(Math.min(...amounts) / 100, Math.max(...amounts) / 100);
  const [low, high] = [ticks[0] * 100, ticks[ticks.length - 1] * 100];
  const x = (time: number) =>
    MARGIN.left + ((time - times[0]) / (times[times.length - 1] - times[0])) * (width - MARGIN.left - MARGIN.right);
  const y = (cents: number) => MARGIN.top + (1 - (cents - low) / (high - low || 1)) * (HEIGHT - MARGIN.top - MARGIN.bottom);

  const svg = shape('svg', { viewBox: `0 0 ${width} ${HEIGHT}`, width, height: HEIGHT, 'aria-hidden': 'true' });
  for (const tick of ticks) {
    svg.append(shape('line', { class: 'grid', x1: 0, x2: width, y1: y(tick * 100), y2: y(tick * 100) }));
  }
  svg.append(
    shape('text', { class: 'tick', x: 0, y: HEIGHT - 6 }, text.date(points[0].date)),
    shape('text', { class: 'tick', x: width, y: HEIGHT - 6, 'text-anchor': 'end' }, text.date(points[points.length - 1].date)),
  );
  for (const series of ['invested', 'value'] as const) {
    const at = (point: TimelinePoint) => y(Number(series === 'value' ? point.valueCents : point.investedCents));
    svg.append(shape('polyline', {
      class: `line ${series}`,
      points: points.map((point, index) => `${x(times[index])},${at(point)}`).join(' '),
    }));
    const last = points.length - 1;
    svg.append(shape('circle', { class: `dot ${series}`, cx: x(times[last]), cy: at(points[last]), r: 4.5 }));
  }
  // On top of the lines, so that they stay readable.
  for (const tick of ticks) {
    svg.append(shape('text', { class: 'tick', x: 0, y: y(tick * 100) - 5 }, text.money(BigInt(Math.round(tick * 100)))));
  }
  const cross = shape('line', { class: 'cross', y1: MARGIN.top, y2: HEIGHT - MARGIN.bottom });
  cross.setAttribute('visibility', 'hidden');
  svg.append(cross);
  box.querySelector('svg')?.remove();
  box.prepend(svg);

  const hide = () => {
    cross.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  };
  const show = (index: number) => {
    const at = x(times[index]);
    for (const name of ['x1', 'x2']) cross.setAttribute(name, String(at));
    cross.setAttribute('visibility', 'visible');
    const { date, valueCents, investedCents } = points[index];
    const row = (name: string, className: string, cents: bigint) => {
      const line = document.createElement('span');
      line.className = `key ${className}`;
      line.append(`${name} `, Object.assign(document.createElement('strong'), { textContent: text.money(cents) }));
      return line;
    };
    tip.replaceChildren(text.date(date), row('Worth', 'value', valueCents), row('Put in', 'invested', investedCents));
    tip.hidden = false;
    tip.style.left = `${Math.min(Math.max(at - tip.offsetWidth / 2, 0), width - tip.offsetWidth)}px`;
  };
  const move = (event: PointerEvent) => {
    const at = event.clientX - box.getBoundingClientRect().left;
    show(times.reduce((best, time, index) => (Math.abs(x(time) - at) < Math.abs(x(times[best]) - at) ? index : best), 0));
  };
  box.addEventListener('pointermove', move);
  box.addEventListener('pointerdown', move);
  box.addEventListener('pointerleave', hide);
  hide();
  return () => {
    box.removeEventListener('pointermove', move);
    box.removeEventListener('pointerdown', move);
    box.removeEventListener('pointerleave', hide);
  };
}
