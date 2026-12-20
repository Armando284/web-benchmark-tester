import type { ComparisonResult, EnvironmentRunResult, MetricComparison, RunMetadata, ScenarioComparison } from '../../types/index.js';

export function renderHtmlReport(input: {
  metadata: RunMetadata;
  comparison: ComparisonResult;
  baseline: EnvironmentRunResult;
  optimized: EnvironmentRunResult;
}): string {
  const { metadata, comparison } = input;
  const title = `Performance Benchmark Report - ${escapeHtml(metadata.runId)}`;
  const summary = comparison.executiveSummary;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    :root {
      --bg: #f6f7f9; --card: #ffffff; --text: #1f2937; --muted: #5b6472; --border: #d9dee5;
      --good: #1f7a45; --good-bg:#ecf8f1; --bad:#b42318; --bad-bg:#fceceb; --warn:#9a6700; --warn-bg:#fff8e6;
      --accent:#234a7a; --accent-bg:#eef4fb;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: var(--text); background: var(--bg); line-height: 1.45; }
    .wrap { max-width: 1280px; margin: 0 auto; padding: 24px; }
    header { margin-bottom: 20px; }
    h1 { margin: 0 0 8px; font-size: 28px; line-height: 1.2; }
    h2 { margin: 0 0 12px; font-size: 20px; }
    h3 { margin: 0 0 10px; font-size: 16px; }
    p { margin: 0 0 10px; }
    .muted { color: var(--muted); }
    .grid { display: grid; gap: 16px; }
    .grid-2 { grid-template-columns: repeat(2, minmax(0,1fr)); }
    .grid-3 { grid-template-columns: repeat(3, minmax(0,1fr)); }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 18px; }
    .pill { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; border: 1px solid transparent; }
    .pill.good { color: var(--good); background: var(--good-bg); border-color: #cdebd8; }
    .pill.bad { color: var(--bad); background: var(--bad-bg); border-color: #f5cfc9; }
    .pill.warn { color: var(--warn); background: var(--warn-bg); border-color: #f3df9a; }
    .pill.neutral { color: var(--accent); background: var(--accent-bg); border-color: #d5e3f5; }
    ul { margin: 8px 0 0 18px; padding: 0; }
    li { margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; text-align: left; }
    th { background: #f2f5f8; font-weight: 600; position: sticky; top: 0; }
    .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 8px; }
    .kpi { font-size: 24px; font-weight: 700; margin-top: 6px; }
    .kpi-label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
    .verdict-improvement { color: var(--good); font-weight: 600; }
    .verdict-regression { color: var(--bad); font-weight: 600; }
    .verdict-inconclusive, .verdict-no-significant-change { color: #6b7280; font-weight: 600; }
    .section { margin-top: 20px; }
    .small { font-size: 12px; color: var(--muted); }
    code { background: #f3f4f6; padding: 1px 4px; border-radius: 4px; }
    .chart { margin: 10px 0 0; }
    .bar-row { margin: 8px 0; }
    .bar-label { font-size: 12px; margin-bottom: 4px; display:flex; justify-content:space-between; gap:12px; }
    .bar-track { background: #e9edf2; border-radius: 4px; height: 14px; overflow: hidden; position: relative; }
    .bar { height: 14px; border-radius: 4px; }
    .bar.baseline { background: #7a8ea8; }
    .bar.optimized { background: #2f6fb0; }
    .legend { display:flex; gap:16px; font-size:12px; color:var(--muted); margin-top:8px; }
    .swatch { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:6px; vertical-align:middle; }
    .meta { display:grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap:8px 16px; font-size: 13px; }
    .meta div { padding: 2px 0; }
    .footnote { margin-top: 10px; font-size: 12px; color: var(--muted); }
    @media (max-width: 900px) { .grid-2,.grid-3,.meta { grid-template-columns: 1fr; } }
    @media print {
      body { background: white; }
      .wrap { max-width: none; padding: 0; }
      .card { break-inside: avoid; box-shadow: none; }
      a { color: inherit; text-decoration: none; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>Performance Benchmark Report</h1>
      <p class="muted">Local-first benchmark comparing two deployments of the same web application. Measurements were collected with Playwright + Chromium.</p>
    </header>

    <section class="card">
      <h2>A. Executive summary</h2>
      <p><span class="pill ${assessmentPillClass(comparison.overallAssessment)}">${escapeHtml(comparison.overallAssessment.replace(/-/g, ' '))}</span></p>
      <p><strong>${escapeHtml(summary.headline)}</strong></p>
      <div class="note" style="margin-top:10px"><strong>Llamadas por mensaje para contar respuestas (menor es mejor):</strong> ${escapeHtml(primaryReplyMetric(comparison))}</div>
      <p>${escapeHtml(summary.overallImpact)}</p>
      <div class="grid grid-3 section">
        <div class="card">
          <div class="kpi-label">Main findings</div>
          <ul>${summary.mainFindings.map((f) => `<li>${escapeHtml(f)}</li>`).join('') || '<li>No findings.</li>'}</ul>
        </div>
        <div class="card">
          <div class="kpi-label">Improvements</div>
          <ul>${summary.improvements.map((f) => `<li>${escapeHtml(f)}</li>`).join('') || '<li>No clear improvements detected.</li>'}</ul>
        </div>
        <div class="card">
          <div class="kpi-label">Regressions / Risks</div>
          <ul>${summary.regressions.map((f) => `<li>${escapeHtml(f)}</li>`).join('') || '<li>No clear regressions detected.</li>'}</ul>
        </div>
      </div>
      <div class="grid grid-2 section">
        <div class="card">
          <div class="kpi-label">Remaining problems / investigation areas</div>
          <ul>${summary.remainingProblems.map((f) => `<li>${escapeHtml(f)}</li>`).join('') || '<li>No high-priority issues identified from available metrics.</li>'}</ul>
        </div>
        <div class="card">
          <div class="kpi-label">Recommended next steps</div>
          <ul>${summary.recommendedNextSteps.map((f) => `<li>${escapeHtml(f)}</li>`).join('') || '<li>No recommendations.</li>'}</ul>
        </div>
      </div>
      <p class="footnote">Note: This report compares measured browser behavior. It does not claim internal root causes without supporting evidence. A faster result that renders fewer messages is flagged as a potential functional regression.</p>
    </section>

    <section class="card section">
      <h2>Limitaciones del estado de servidor</h2>
      <ul>
        ${(() => { if (!metadata.serverStateCaveats || metadata.serverStateCaveats.length === 0) throw new Error('Missing metadata.serverStateCaveats (data bug)'); return metadata.serverStateCaveats.map(c=>`<li>${escapeHtml(c)}</li>`).join(''); })()}
        <li>${escapeHtml((metadata.workerCacheGapMs ?? 0) < 600000
          ? 'La caché en memoria del worker (30 s fresca, 10 min servible) puede estar caliente: el baseline puede emitir menos llamadas por mensaje de las que costaría en frío.'
          : 'Caché en memoria del worker caducada entre iteraciones del mismo entorno y escenario.')}</li>
        ${metadata.authUsers ? `<li>Usuarios QA (metadata): baseline=${escapeHtml(metadata.authUsers.baseline ?? 'n/a')}, optimized=${escapeHtml(metadata.authUsers.optimized ?? 'n/a')}</li>` : ''}
        ${metadata.observedWorkerBase ? `<li>Worker base observado: baseline=${escapeHtml(metadata.observedWorkerBase.baseline ?? 'n/a')}, optimized=${escapeHtml(metadata.observedWorkerBase.optimized ?? 'n/a')}</li>` : ''}
      </ul>
    </section>

    <section class="card section">
      <h2>Primera iteración medida</h2>
      ${renderFirstMeasuredTable(comparison)}
    </section>

    <section class="card section">
      <h2>Run metadata</h2>
      <div class="meta">
        <div><strong>Run ID:</strong> <code>${escapeHtml(metadata.runId)}</code></div>
        <div><strong>Generated:</strong> ${escapeHtml(metadata.finishedAt)}</div>
        <div><strong>Baseline:</strong> ${escapeHtml(metadata.baseline.label)} (${escapeHtml(metadata.baseline.url)})${metadata.baseline.commit ? ` [${escapeHtml(metadata.baseline.commit)}]` : ''}</div>
        <div><strong>Optimized:</strong> ${escapeHtml(metadata.optimized.label)} (${escapeHtml(metadata.optimized.url)})${metadata.optimized.commit ? ` [${escapeHtml(metadata.optimized.commit)}]` : ''}</div>
        <div><strong>Browser:</strong> Chromium ${escapeHtml(metadata.browserVersion)}</div>
        <div><strong>OS / Node:</strong> ${escapeHtml(metadata.os)} / ${escapeHtml(metadata.nodeVersion)}</div>
        <div><strong>Viewport:</strong> ${metadata.viewport.width}x${metadata.viewport.height}</div>
        <div><strong>Network:</strong> ${escapeHtml(metadata.networkThrottling)}</div>
        <div><strong>Iterations:</strong> warmup ${metadata.warmupIterations}, measured ${metadata.measuredIterations}, mode ${escapeHtml(metadata.runMode)}, alternating ${metadata.alternating}</div>
        <div><strong>Scenarios:</strong> ${escapeHtml(metadata.scenarios.join(', '))}</div>
      </div>
    </section>

    <section class="section">
      <div class="card">
        <h2>B. Engineering analysis</h2>
        <p class="muted">Detailed metric distributions and scenario-level evidence. Values shown as median (p50) unless otherwise noted. Use p75/p95 and confidence notes to interpret variance.</p>
      </div>
      ${comparison.scenarios.map(renderScenario).join('')}
    </section>

    <section class="card section">
      <h2>Evidence-based insights</h2>
      ${comparison.insights.length === 0 ? '<p class="muted">No automatic insights generated. Review raw metrics and scenario notes.</p>' : `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Priority</th><th>Scenario</th><th>Category</th><th>Potential bottleneck</th><th>Evidence</th><th>Recommended investigation</th><th>Confidence</th></tr></thead>
          <tbody>
            ${comparison.insights.map((i) => `
              <tr>
                <td>${escapeHtml(i.priority)}</td>
                <td>${escapeHtml(i.scenario)}</td>
                <td>${escapeHtml(i.category)}${i.isHypothesis ? ' (hypothesis)' : ''}</td>
                <td>${escapeHtml(i.potentialBottleneck)}</td>
                <td>${escapeHtml(i.evidence.join(' | '))}</td>
                <td>${escapeHtml(i.recommendation)}</td>
                <td>${escapeHtml(i.confidence)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`}
    </section>

    <section class="card section">
      <h2>Measurement limitations</h2>
      <ul>
        <li>Metrics are collected from real browser sessions (Playwright/Chromium) without modifying the target application.</li>
        <li>Worker-internal processing time is not measured (no app instrumentation). Network/DOM/long-task signals are proxies only.</li>
        <li>Network disappearance is not treated as proof of completion; DOM stability and network quiesce are proxies only.</li>
        <li>Scroll FPS is approximate, based on requestAnimationFrame deltas during scripted scrolling (not compositor ground truth). In headless runs prefer <code>maxFrameMs</code> and <code>longFrameCount</code> over <code>fpsApprox</code>.</li>
        <li>JS heap metrics are Chromium-specific and represent JS heap, not total process memory.</li>
        <li>Cold browser context does not imply cold server-side KV/caches/worker state.</li>
        <li>First measured iteration per environment/scenario is reported separately in JSON because warmups can prime worker/KV state.</li>
        <li>For virtualized message lists, DOM/message node counts reflect rendered window, not total history size; prefer app-reported totals when available.</li>
        <li>Results can vary with backend load, data changes, local machine load, and authentication/session state. Interpret alongside confidence notes.</li>
      </ul>
      ${metadata.notes?.length ? `<h3>Run notes</h3><ul>${metadata.notes.map(n=>`<li>${escapeHtml(n)}</li>`).join('')}</ul>` : ''}
    </section>
  </div>
</body>
</html>`;
}

function renderScenario(sc: ScenarioComparison): string {
  const keyNames = pickScenarioChartMetrics(sc);
  return `
    <section class="card section">
      <h3>${escapeHtml(humanScenario(sc.scenario))}</h3>
      ${sc.quality ? `<p class="small"><strong>Run quality:</strong> baseline ${sc.quality.baseline.successful}/${sc.quality.baseline.total} successful (${sc.quality.baseline.failed} failed, ${sc.quality.baseline.failureRate.toFixed(1)}%), optimized ${sc.quality.optimized.successful}/${sc.quality.optimized.total} successful (${sc.quality.optimized.failed} failed, ${sc.quality.optimized.failureRate.toFixed(1)}%)${sc.quality.failureRateGapPctPoints !== null ? `, gap ${sc.quality.failureRateGapPctPoints.toFixed(1)} pp` : ''}.</p>` : ''}
      ${keyNames.length ? `
      <div class="card" style="padding:12px; margin-bottom:12px;">
        <div class="kpi-label">Key medians (baseline vs optimized)</div>
        ${keyNames.map((name) => {
          const m = sc.metrics.find((x) => x.metricName === name);
          return m ? renderBarChart(m) : '';
        }).join('')}
        <div class="legend"><span><span class="swatch" style="background:#7a8ea8"></span>Baseline</span><span><span class="swatch" style="background:#2f6fb0"></span>Optimized</span></div>
      </div>` : ''}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Metric</th><th>Unit</th><th>Baseline median</th><th>Optimized median</th><th>Abs diff</th><th>% change</th><th>p75 (B/O)</th><th>p95 (B/O)</th><th>Verdict</th><th>Confidence / notes</th>
            </tr>
          </thead>
          <tbody>
            ${sc.metrics.map((m) => `
              <tr>
                <td>${escapeHtml(m.metricName)}</td>
                <td>${escapeHtml(m.unit)}</td>
                <td>${fmt(m.baseline?.median)}</td>
                <td>${fmt(m.optimized?.median)}</td>
                <td>${fmt(m.absoluteDifference)}</td>
                <td>${fmtPct(m.percentChange)}</td>
                <td>${fmt(m.baseline?.p75)} / ${fmt(m.optimized?.p75)}</td>
                <td>${fmt(m.baseline?.p95)} / ${fmt(m.optimized?.p95)}</td>
                <td class="verdict-${escapeHtml(m.verdict)}">${escapeHtml(m.verdict)}</td>
                <td class="small">${escapeHtml(m.confidenceNote)}${m.baseline?.limitation ? ` Baseline limitation: ${escapeHtml(m.baseline.limitation)}` : ''}${m.optimized?.limitation ? ` Optimized limitation: ${escapeHtml(m.optimized.limitation)}` : ''}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>`;
}

function pickScenarioChartMetrics(sc: ScenarioComparison): string[] {
  const preferred = ['timeToFirstVisibleMessageMs', 'timeToRenderingStableMs', 'largestContentfulPaintMs', 'domContentLoadedMs', 'totalTransferBytes', 'totalRequests', 'longTaskTotalMs', 'fpsApprox', 'cacheBenefitMs'];
  return preferred.filter((n) => {
    const m = sc.metrics.find((x) => x.metricName === n);
    return m && m.baseline?.median !== null && m.optimized?.median !== null;
  }).slice(0, 4);
}

function renderBarChart(m: MetricComparison): string {
  const b = m.baseline?.median ?? 0;
  const o = m.optimized?.median ?? 0;
  const max = Math.max(Math.abs(b), Math.abs(o), 1);
  const bw = (Math.abs(b) / max) * 100;
  const ow = (Math.abs(o) / max) * 100;
  return `
    <div class="chart">
      <div class="bar-label"><span>${escapeHtml(m.metricName)} (${escapeHtml(m.unit)})</span><span>${escapeHtml(m.verdict)}</span></div>
      <div class="bar-row">
        <div class="bar-label"><span>Baseline</span><span>${fmt(b)} ${escapeHtml(m.unit)}</span></div>
        <div class="bar-track"><div class="bar baseline" style="width:${bw}%"></div></div>
      </div>
      <div class="bar-row">
        <div class="bar-label"><span>Optimized</span><span>${fmt(o)} ${escapeHtml(m.unit)}</span></div>
        <div class="bar-track"><div class="bar optimized" style="width:${ow}%"></div></div>
      </div>
    </div>`;
}

function assessmentPillClass(a: ComparisonResult['overallAssessment']): string {
  switch (a) {
    case 'meaningful-improvement': return 'good';
    case 'performance-regression': return 'bad';
    case 'mixed-results': return 'warn';
    default: return 'neutral';
  }
}

function fmt(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'n/a';
  const abs = Math.abs(v);
  if (abs >= 1000) return v.toFixed(0);
  if (abs >= 100) return v.toFixed(2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
  if (abs >= 10) return v.toFixed(3).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
  return v.toFixed(4).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}
function fmtPct(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return 'n/a';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`;
}
function humanScenario(name: string): string { return name.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); }

function primaryReplyMetric(comparison: ComparisonResult): string {
  const lines: string[] = [];
  for (const sc of comparison.scenarios) {
    const m = sc.metrics.find(x => x.metricName === 'totalPerMessageReplyCalls');
    if (m && (m.baseline?.median != null || m.optimized?.median != null)) {
      lines.push(`${humanScenario(sc.scenario)}: ${m.baseline?.median ?? 'n/a'} -> ${m.optimized?.median ?? 'n/a'} (${m.percentChange == null ? 'n/a' : `${m.percentChange.toFixed(2)}%`})`);
    }
  }
  return lines.length ? lines.join('<br>') : 'n/d (sin Server-Timing en /messages o /reply-counts).';
}

function renderFirstMeasuredTable(comparison: ComparisonResult): string {
  const rows = comparison.scenarios.map(sc => {
    const b = sc.firstMeasuredIteration?.baseline;
    const o = sc.firstMeasuredIteration?.optimized;
    const pick = (it: any, name: string) => {
      if (!it) return 'n/d';
      if (it.success === false) return 'n/d (iteración fallida)';
      const v = (it.metrics || []).find((m: any) => m.name === name)?.value;
      return (v === null || v === undefined) ? 'n/d' : String(v);
    };
    return `<tr><td>${escapeHtml(humanScenario(sc.scenario))}</td>
      <td>${escapeHtml(String(b?.iteration ?? 'n/d'))}${b?.success===false ? ' (fallida)' : ''}</td>
      <td>${escapeHtml(pick(b,'timeToFirstVisibleMessageMs'))}</td><td>${escapeHtml(pick(b,'totalPerMessageReplyCalls'))}</td><td>${escapeHtml(pick(b,'messagePlatformCalls'))}</td><td>${escapeHtml(pick(b,'messagePlatformTimeMs'))}</td>
      <td>${escapeHtml(String(o?.iteration ?? 'n/d'))}${o?.success===false ? ' (fallida)' : ''}</td>
      <td>${escapeHtml(pick(o,'timeToFirstVisibleMessageMs'))}</td><td>${escapeHtml(pick(o,'totalPerMessageReplyCalls'))}</td><td>${escapeHtml(pick(o,'messagePlatformCalls'))}</td><td>${escapeHtml(pick(o,'messagePlatformTimeMs'))}</td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table><thead><tr><th>Scenario</th><th>Base iter</th><th>Base TTFMV</th><th>Base reply calls</th><th>Base platform calls</th><th>Base platform ms</th><th>Opt iter</th><th>Opt TTFMV</th><th>Opt reply calls</th><th>Opt platform calls</th><th>Opt platform ms</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
