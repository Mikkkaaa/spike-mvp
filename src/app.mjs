import { analyze, buildSummary, findHistoricalSignals } from './analysis.mjs';
import { findGaps, parseCSV } from './csv.mjs';

const $ = id => document.getElementById(id);
let rows = [];
let metadata = {};
let cadence = 'week';
let loadToken = 0;

const format = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value);

function prettyDate(date) {
  return new Intl.DateTimeFormat('ru-RU', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

function clearResult() {
  for (const id of ['deviation', 'percent', 'actual', 'baseline', 'period-label']) {
    $(id).textContent = '—';
  }
  $('chart').replaceChildren();
  $('report-summary').textContent = '';
  $('radar-list').replaceChildren();
  $('radar-count').textContent = '—';
  $('quality').textContent = '';
  $('provenance').textContent = '';
  $('period-unit').textContent = 'на период';
  $('unit-label').textContent = 'единица измерения: запросы';
}

function clearReport() {
  for (const id of ['deviation', 'percent', 'actual', 'baseline', 'period-label']) $(id).textContent = '—';
  $('chart').replaceChildren();
  $('report-summary').textContent = '';
}

function setError(message = '') {
  $('error').hidden = !message;
  $('error').textContent = message;
  if (message) clearReport();
}

function setBusy(busy) {
  $('example-btn').disabled = busy;
  $('csv-file').disabled = busy;
  $('cadence').disabled = busy;
  if (busy) $('source-label').textContent = 'Загружается…';
  else if (!rows.length) $('source-label').textContent = 'Источник не выбран';
}

function beginLoad() {
  const token = ++loadToken;
  rows = [];
  metadata = {};
  clearResult();
  $('start-date').value = '';
  $('end-date').value = '';
  setError();
  setBusy(true);
  return token;
}

function endLoad(token) {
  if (token === loadToken) setBusy(false);
}

function render() {
  if (!rows.length) return;

  try {
    renderRadar();
    const start = $('start-date').value;
    const end = $('end-date').value;
    if (!start || !end) throw new Error('Выберите первый и последний период кампании.');
    const result = analyze(rows, start, end, 4);
    setError();

    const shortUnit = metadata.unit === 'пункты индекса'
      ? 'п. индекса'
      : metadata.unit || 'запр.';
    $('deviation').textContent = `${result.deviation > 0 ? '+' : ''}${format(result.deviation)} ${shortUnit}`;
    $('percent').textContent = result.percent === null
      ? '% не рассчитывается: базовый уровень равен нулю'
      : `${result.percent > 0 ? '+' : ''}${format(result.percent)}% к базовому уровню`;
    $('actual').textContent = format(result.actual);
    $('baseline').textContent = format(result.baseline);
    $('period-label').textContent = `${prettyDate(start)} — ${prettyDate(end)}`;
    $('unit-label').textContent = `единица измерения: ${metadata.unit || 'запросы'}`;
    $('period-unit').textContent = `среднее за ${cadence === 'month' ? 'месяц' : 'неделю'}`;
    $('quality').textContent = `Загружено ${rows.length} периодов. Шаг: ${cadence === 'month' ? 'месяц' : 'неделя'}.`;
    $('provenance').innerHTML = metadata.source
      ? `Источник: <a href="${metadata.sourceUrl}" target="_blank" rel="noreferrer">${metadata.source}</a>. ${metadata.description || ''}`
      : '';
    const summaryUnit = metadata.unit === 'пункты индекса' ? 'п. индекса' : metadata.unit || 'запросов';
    $('report-summary').textContent = buildSummary(rows, result, start, end, summaryUnit);
    drawChart(result, start, end);
  } catch (error) {
    setError(error.message);
  }
}

function renderRadar() {
  const signals = findHistoricalSignals(rows);
  $('radar-count').textContent = `${signals.length} сигналов`;
  $('radar-list').replaceChildren(...signals.map(signal => {
    const item = document.createElement('li');
    item.textContent = signal.unscorable
      ? `${signal.date}: значение ${format(signal.value)} после нулевой базы; процент не рассчитан.`
      : `${signal.date}: ${format(signal.value)} против ${format(signal.baseline)} за предыдущие 4 периода (${signal.percent > 0 ? '+' : ''}${format(signal.percent)}%).`;
    return item;
  }));
  if (!signals.length) {
    const item = document.createElement('li');
    item.textContent = rows.length < 5 ? 'Нужно минимум 5 периодов для первого сравнения.' : 'Сигналов выше порога нет.';
    $('radar-list').append(item);
  }
}

function drawChart(result, start, end) {
  const view = rows.filter(row => row.date <= end);
  const width = 700;
  const height = 205;
  const padding = { left: 38, right: 8, top: 14, bottom: 24 };
  const values = view.map(row => row.value).concat(result.baseline);
  let max = Math.max(...values) * 1.12 || 1;
  let min = Math.min(...values) * 0.88;
  if (max === min) max = min + 1;

  const x = index => padding.left + index * (width - padding.left - padding.right) / Math.max(1, view.length - 1);
  const y = value => padding.top + (max - value) * (height - padding.top - padding.bottom) / (max - min);
  const points = view.map((row, index) => `${x(index)},${y(row.value)}`).join(' ');
  const baselineY = y(result.baseline);
  const campaignStartIndex = view.findIndex(row => row.date >= start);
  const grid = [0, 0.5, 1].map(position => {
    const lineY = padding.top + position * (height - padding.top - padding.bottom);
    return `<line x1="${padding.left}" x2="${width}" y1="${lineY}" y2="${lineY}" stroke="#ffffff12"/><text x="0" y="${lineY + 3}" fill="#75809b" font-size="9">${format(max - position * (max - min))}</text>`;
  }).join('');
  const dots = view.map((row, index) => `
    <circle cx="${x(index)}" cy="${y(row.value)}" r="3.2" fill="${row.date >= start ? '#C6F135' : '#76819b'}">
      <title>${row.date}: ${format(row.value)}</title>
    </circle>`).join('');
  const stepWidth = (width - padding.left - padding.right) / Math.max(1, view.length - 1);
  const dividerX = x(campaignStartIndex) - stepWidth / 2;
  const divider = campaignStartIndex > 0 && campaignStartIndex < view.length
    ? `<line x1="${dividerX}" x2="${dividerX}" y1="${padding.top}" y2="${height - padding.bottom}" stroke="#C6F135" stroke-dasharray="3 4"/>`
    : '';

  $('chart').innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
      ${grid}${divider}
      <line x1="${padding.left}" x2="${width}" y1="${baselineY}" y2="${baselineY}" stroke="#8A93A8" stroke-dasharray="4 5"/>
      <polyline points="${points}" fill="none" stroke="#C6F135" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}
      <text x="${width - 4}" y="${baselineY - 5}" text-anchor="end" fill="#a0a8bb" font-size="9">База ${format(result.baseline)}</text>
      <text x="${padding.left}" y="${height - 3}" fill="#75809b" font-size="9">${prettyDate(view[0].date)}</text>
      <text x="${width - 4}" y="${height - 3}" text-anchor="end" fill="#75809b" font-size="9">${prettyDate(view.at(-1).date)}</text>
    </svg>`;
}

function load(text, sourceMetadata = {}, label = 'Загруженный файл', selectedCadence = $('cadence').value) {
  const parsedRows = parseCSV(text, selectedCadence);
  const gaps = findGaps(parsedRows, selectedCadence);
  if (gaps.length) {
    const missing = gaps.slice(0, 4).join(', ');
    const more = gaps.length > 4 ? '…' : '';
    throw new Error(`В CSV есть пропущенные периоды: ${missing}${more}. Заполните их или исправьте диапазон.`);
  }

  cadence = selectedCadence;
  rows = parsedRows;
  metadata = sourceMetadata;
  $('source-label').textContent = label;
  $('start-date').value = metadata.campaignStart || rows.at(-1).date;
  $('end-date').value = metadata.campaignEnd || rows.at(-1).date;
  render();
}

$('example-btn').addEventListener('click', async () => {
  const token = beginLoad();
  try {
    const [csvResponse, metadataResponse] = await Promise.all([
      fetch('./examples/public.csv'),
      fetch('./examples/public.json'),
    ]);
    if (token !== loadToken) return;
    if (!csvResponse.ok || !metadataResponse.ok) throw new Error('Не удалось загрузить публичный пример.');

    const [text, sourceMetadata] = await Promise.all([csvResponse.text(), metadataResponse.json()]);
    if (token !== loadToken) return;
    const selectedCadence = sourceMetadata.cadence === 'monthly' ? 'month' : 'week';
    load(text, sourceMetadata, 'Публичный пример', selectedCadence);
  } catch (error) {
    if (token === loadToken) setError(error.message);
  } finally {
    endLoad(token);
  }
});

$('csv-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';

  const token = beginLoad();
  try {
    const text = await file.text();
    if (token !== loadToken) return;
    load(text, {}, file.name, $('cadence').value);
  } catch (error) {
    if (token === loadToken) setError(error.message);
  } finally {
    endLoad(token);
  }
});

$('start-date').addEventListener('change', render);
$('end-date').addEventListener('change', render);

function initTelegram() {
  if (!window.Telegram?.WebApp) return;
  window.Telegram.WebApp.ready();
  window.Telegram.WebApp.expand();
}

window.addEventListener('load', initTelegram, { once: true });
if (document.readyState === 'complete') initTelegram();
