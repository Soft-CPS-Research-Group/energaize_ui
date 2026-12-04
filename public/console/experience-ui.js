/* Chart-first workspaces with compact configuration status and the KPI scorecard. */
"use strict";
// KPI scorecard: measured values from the KPI module, asked through the Community API, which
// checks who may see which community or house (GET /api/recs/{rec}/kpi-scorecard).
// The period is the last N whole UTC days; the change is against the BAU (the simulated
// scenario without a controller), only on the houses and hours that simulation covers.
const kpiScorecards = new Map();
const expandedScorecards = new Set();
const KPI_EXPAND_LABEL = "All KPIs";
const KPI_COLLAPSE_LABEL = "Key KPIs";
const KPI_SCORECARD_TTL = 10 * 60 * 1000;
// While the KPI module completes missing days in the background, ask again this often
const KPI_SCORECARD_BACKFILL_RETRY = 30 * 1000;
// Answers that mean the Community API does not offer the scorecard (yet), not a failure
const KPI_SCORECARD_ABSENT = [403, 404, 405, 501];
const KPI_CARDS = [
  ["EnergyCostKPI", "Energy cost", "lower", "Cost of the energy bought, with the community's sharing rules."],
  ["SelfSufficiencyRateKPI", "Self-sufficiency", "higher", "Share of the consumption covered without the grid."],
  ["SolarSelfConsumptionRateKPI", "Solar self-consumption", "higher", "Share of the solar energy generated that was used locally."],
  ["PeakDemandKPI", "Peak demand", "lower", "Highest power imported from the grid in a quarter-hour."],
];
const KPI_GROUPS = [
  ["Grid & storage", [
    ["BatteryThroughputKPI", "Battery throughput", "Energy charged plus discharged by the batteries."],
    ["DailyLoadFactorKPI", "Load factor", "How flat the daily grid profile is: average over peak (1 is flat)."]]],
  ["Energy", [
    ["SolarGenerationKPI", "Solar generation", "Solar energy generated during the period."],
    ["AverageHourlyImportedEnergyKPI", "Grid import", "Energy imported from the grid during the period."],
    ["AverageHourlyExportedEnergyKPI", "Grid export", "Energy exported to the grid during the period."],
    ["SelfConsumptionKPI", "Net grid exchange", "Imports minus exports during the period."]]],
  ["EV service", [
    ["ChargingSuccessRateKPI", "Minimum service met", "Departures that reached the requested state of charge."],
    ["ChargingOptimizationRateKPI", "Within target tolerance", "Departures within ±5% of the requested state of charge."]]],
  ["Fairness", [
    ["NoHarmIndicatorKPI", "Members worse off", "Share of members paying more inside the community than on their own. 0% is best."],
    ["GiniBenefitsKPI", "Benefit inequality", "Gini index of the members' benefits: 0 is equal, 1 is all to one member."],
    ["BenefitParityRatioKPI", "Benefit parity", "Benefit of members without equipment relative to members with it. 1 is parity."],
    ["BenefitConcentrationCR20KPI", "Top-20% benefit share", "Share of the benefits that goes to the 20% who gain most."]]],
];
const KPI_DECIMALS = { "€": 2, "%": 1, kW: 1, kWh: 1 };

function kpiScorecardKey(recId, siteId, days) { return [recId, siteId || "", days].join("|"); }

function updateScorecard(node) {
  const siteId = node.dataset.kpiSite;
  const active = document.activeElement;
  const restoreFocus = node.contains(active);
  const replacement = document.createElement("div");
  replacement.innerHTML = energyIndicators(
    siteId ? "site" : "community", node.dataset.kpiCompact === "true", siteId ? { id: siteId } : null,
  );
  const next = replacement.firstElementChild;
  node.replaceWith(next);
  if (restoreFocus) {
    const expandedControl = active.matches("[data-kpi-expand]") && next.querySelector("[data-kpi-expand]");
    (expandedControl || next.querySelector('[data-kpi-days][aria-pressed="true"]'))?.focus({ preventScroll: true });
  }
}

function refreshScorecard(key) {
  const node = [...document.querySelectorAll("[data-kpi-scorecard]")].find(n => n.dataset.kpiScorecard === key);
  if (node) updateScorecard(node);
}

function kpiScorecard(recId, siteId, days) {
  const key = kpiScorecardKey(recId, siteId, days), entry = kpiScorecards.get(key);
  const ttl = entry?.data?.backfill?.pending_days ? KPI_SCORECARD_BACKFILL_RETRY : KPI_SCORECARD_TTL;
  if (entry && (entry.status === "loading" || Date.now() - entry.at < ttl)) return entry;
  // Keep showing the previous values while the new ones load
  const loading = { status: "loading", at: Date.now(), data: entry?.data };
  kpiScorecards.set(key, loading);
  const query = `?days=${days}${siteId ? "&site_id=" + encodeURIComponent(siteId) : ""}`;
  B.request("community", `/api/recs/${encodeURIComponent(recId)}/kpi-scorecard${query}`)
    .then((data) => {
      kpiScorecards.set(key, { status: "ready", data, at: Date.now() });
      // Missing days are being computed: look again shortly, if the scorecard is still on screen
      if (data?.backfill?.pending_days) setTimeout(() => refreshScorecard(key), KPI_SCORECARD_BACKFILL_RETRY);
    })
    .catch((error) => kpiScorecards.set(key, {
      status: KPI_SCORECARD_ABSENT.includes(error?.status) ? "absent" : "error", error, at: Date.now() }))
    .finally(() => refreshScorecard(key));
  return loading;
}

function kpiValue(value, unit) {
  if (value == null) return "—";
  return `${num(value, KPI_DECIMALS[unit] ?? 2)} <small>${esc(unit || "")}</small>`;
}

function kpiTrend(kpi, direction) {
  const bau = kpi?.bau;
  if (!Number.isFinite(bau?.delta_pct)) return `<span class="kpi-trend is-neutral">No BAU comparison yet</span>`;
  const d = bau.delta_pct, still = Math.abs(d) < 0.05;
  const tone = "neutral";
  const meaning = still ? "Same as the BAU" : d < 0 ? "Lower than the BAU" : "Higher than the BAU";
  const sign = still ? "" : d < 0 ? "−" : "+";
  return `<span class="kpi-trend is-${tone}" title="${meaning}: the real value against the simulated scenario without a controller, on the houses and hours it covers"><span aria-hidden="true">${still ? "→" : d < 0 ? "↓" : "↑"}</span> ${sign}${num(Math.abs(d), 1)}% vs BAU<span class="chart-sr-only"> · ${meaning}</span></span>`;
}

function scorecardDelta(kpi, showUnavailable = false) {
  const delta = kpi?.bau?.delta_pct;
  if (kpi?.value == null || !Number.isFinite(delta)) {
    if (!showUnavailable) return "";
    const unavailable = "No BAU comparison for this indicator and period";
    return `<span class="scorecard-delta is-unavailable" title="${unavailable}"><span aria-hidden="true">—</span><span class="chart-sr-only">${unavailable}</span></span>`;
  }
  const flat = Math.abs(delta) < 0.05;
  const trend = flat ? "flat" : delta > 0 ? "up" : "down";
  const arrow = flat ? "→" : delta > 0 ? "↑" : "↓";
  const change = num(Math.abs(delta), 1) + "%";
  const summary = flat ? "No change" : `${delta > 0 ? "Up" : "Down"} ${change}`;
  const comparison = `${summary} compared with BAU, the simulated scenario without a controller, for the houses and hours it covers.`;
  return `<span class="scorecard-delta is-${trend}" title="${esc(comparison)}"><span class="scorecard-delta-arrow" aria-hidden="true">${arrow}</span><span aria-hidden="true">${change}</span><span class="chart-sr-only">${esc(comparison)}</span></span>`;
}

function kpiPeriod(card) {
  const fmt = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const last = new Date(Date.parse(card.period.end) - 1).toISOString();
  const cov = card.coverage, bau = card.bau, site = card.scope !== "community";
  const parts = [`${fmt(card.period.start)} – ${fmt(last)} (UTC)`];
  if (!site) parts.push(`${cov.houses_reporting} of ${cov.houses_total} houses reporting`);
  if (cov.hours_with_data < cov.hours_expected) parts.push(`data for ${cov.hours_with_data} of ${cov.hours_expected} hours`);
  if (bau) {
    const houses = !site && Number.isFinite(bau.houses_simulated) ? `on ${bau.houses_simulated} houses` : "";
    const days = Number.isFinite(bau.days_with_bau) && Number.isFinite(bau.days_expected) ? `${bau.days_with_bau} of ${bau.days_expected} days` : "";
    if (houses) parts.push(`BAU ${houses}${days ? ", " + days : ""}`);
    else if (days) parts.push(`BAU for ${days}`);
  } else if (!Object.values(card.kpis || {}).some(kpi => Number.isFinite(kpi?.bau?.delta_pct))) parts.push("no BAU comparison yet");
  const asked = card.bau_recovery?.pending_days || 0;
  if (asked) parts.push(`BAU requested for ${asked} more day${asked === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function scorecardCoverage(card) {
  const { coverage, bau } = card;
  const format = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const period = format.formatRange(new Date(card.period.start), new Date(Date.parse(card.period.end) - 1));
  const comparison = bau
    ? [card.scope === 'community' && Number.isFinite(bau.houses_simulated) ? `${bau.houses_simulated} houses` : '',
      Number.isFinite(bau.days_with_bau) && Number.isFinite(bau.days_expected) ? `${bau.days_with_bau} of ${bau.days_expected} days` : ''].filter(Boolean).join(' · ')
    : '';
  const pending = card.bau_recovery?.pending_days;
  const updated = coverage.updated_at && new Date(coverage.updated_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return `<span>${esc(period)} (UTC)</span><details class="scorecard-coverage"><summary>${comparison ? `BAU coverage <span>${esc(comparison)}</span>` : 'Data coverage'}</summary><div class="scorecard-coverage-detail"><dl>
    ${card.scope === 'community' ? `<div><dt>Houses in the scorecard</dt><dd>${esc(coverage.houses_reporting)} of ${esc(coverage.houses_total)} reporting</dd></div>` : ''}
    <div><dt>Measured hours</dt><dd>${esc(coverage.hours_with_data)} of ${esc(coverage.hours_expected)}</dd></div>
    <div><dt>BAU comparison</dt><dd>${comparison ? esc(comparison) : 'Coverage unavailable'}</dd></div>
    ${pending ? `<div><dt>Additional BAU requested</dt><dd>${esc(pending)} ${pending === 1 ? 'day' : 'days'}</dd></div>` : ''}
    ${updated ? `<div><dt>Scorecard updated</dt><dd>${esc(updated)} UTC</dd></div>` : ''}
    </dl><small>BAU compares the same houses and hours with a simulation without a controller.</small></div></details>`;
}

function kpiSupporting(kpis, showAll = false, showTrends = false) {
  const groups = KPI_GROUPS.map(([name, items]) => [name, items.filter(([key]) => showAll || key in kpis)])
    .filter(([, items]) => items.length);
  if (!groups.length) return "";
  return `<div class="supporting-indicators">${groups.map(([name, items]) => `<section><h3>${name}</h3><dl>${items.map(([key, label, help]) => {
    const k = kpis[key] ?? {}, sessions = k.sessions ? ` · ${k.sessions} departures` : "";
    const empty = k.value == null ? " · No value in this period" : "";
    const value = kpiValue(k.value, k.unit);
    const reading = showTrends ? `<span>${value}</span>${scorecardDelta(k, true)}` : value;
    return `<div title="${esc(help + sessions + empty)}"><dt>${label}</dt><dd>${reading}</dd></div>`;
  }).join("")}</dl></section>`).join("")}</div>`;
}

function energyIndicators(scope = "community", compact = false, site = null, pendingAccess = false) {
  const days = state.kpiDays || 7, recId = comm()?.recId, siteId = scope === "site" ? (site?.backendId || site?.id) : null;
  const key = kpiScorecardKey(recId, siteId, days);
  const head = (subtitle, toggle = "") => `<div class="sectionhead rec-section-heading"><div><div class="kpi-section-title"><h2>Scorecard</h2>${toggle}</div><div class="subtitle scorecard-context">${subtitle}</div></div><div class="pilltabs" role="group" aria-label="KPI period">${[7, 30].map((n) => `<button data-kpi-days="${n}" aria-pressed="${n === days}" class="${n === days ? "active" : ""}">Last ${n} days</button>`).join("")}</div></div>`;
  const shell = (status, body) => `<section class="energy-indicators${compact ? " overview-scorecard" : ""}" data-values="${status}" data-kpi-scorecard="${esc(key)}" data-kpi-compact="${compact}"${siteId ? ` data-kpi-site="${esc(siteId)}"` : ""} aria-label="${scope === "site" ? "Site" : "Community"} energy indicators">${body}</section>`;
  const preview = (message) => `<div class="energy-indicator-row scorecard-loading" aria-hidden="true">${KPI_CARDS.map(([,label]) => `<div><span>${label}</span><i class="workspace-skeleton"></i></div>`).join("")}</div><p class="muted" role="status">${message}</p>`;
  if (pendingAccess) return shell("loading", head(`Last ${days} days`) + preview("Waiting for community access…"));
  if (!recId) return shell("absent", head("Measured KPIs") + `<p class="muted">KPIs are calculated for communities registered in the platform.</p>`);
  const entry = kpiScorecard(recId, siteId, days);
  if (entry.status === "loading" && !entry.data) return shell("loading", head(`Last ${days} days`) + preview("Loading the KPIs…"));
  if (entry.status === "absent") return shell("absent", head(`Last ${days} days`) + `<p class="muted">KPIs are not available for this ${scope === "site" ? "house" : "community"} yet.</p>`);
  if (entry.status === "error") return shell("error", head(`Last ${days} days`) + `<p class="muted" role="alert">The KPIs could not be loaded. <button class="btn text" data-kpi-retry="${esc(key)}">Try again</button></p>`);

  const card = entry.data, kpis = card.kpis || {}, pending = card.backfill?.pending_days || 0;
  // Values of a period still being completed would look final while they are not: show none until it is
  if (pending) return shell("computing", head(`Last ${days} days`) + preview(`Calculating the KPIs for this period… ${esc(pending)} of ${days} days still to calculate.`));
  const updated = card.coverage?.updated_at ? ` · updated ${new Date(card.coverage.updated_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC` : "";
  const cards = KPI_CARDS.map(([keyName, label, direction, help]) => {
    const k = kpis[keyName];
    if (compact) return `<div title="${esc(help)}"><span>${label}</span><div class="scorecard-reading"><strong>${kpiValue(k?.value, k?.unit)}</strong>${scorecardDelta(k)}</div></div>`;
    const bau = k?.bau;
    const reference = bau && bau.bau != null && bau.real != null
      ? `<small class="kpi-reference" title="Only the houses and hours the BAU simulates">On the simulated houses: ${num(bau.real, KPI_DECIMALS[k.unit] ?? 2)} vs BAU ${num(bau.bau, KPI_DECIMALS[k.unit] ?? 2)} ${esc(k.unit || "")}</small>` : "";
    return `<div title="${esc(help)}"><span>${label}</span><strong>${kpiValue(k?.value, k?.unit)}</strong>${kpiTrend(k, direction)}${reference}</div>`;
  }).join("");
  const supporting = kpiSupporting(kpis, scope === "community" && compact, compact);
  let details = supporting;
  let toggle = "";
  if (compact && supporting) {
    const scopeKey = kpiScorecardKey(recId, siteId, "");
    const detailsId = scope + "-kpi-details";
    const expanded = expandedScorecards.has(scopeKey);
    toggle = `<button type="button" class="scorecard-expand" data-kpi-expand="${esc(scopeKey)}" aria-expanded="${expanded}" aria-controls="${detailsId}"><span>${expanded ? KPI_COLLAPSE_LABEL : KPI_EXPAND_LABEL}</span>${icon("down")}</button>`;
    details = `<div class="scorecard-details" id="${detailsId}"${expanded ? "" : " hidden"}>${supporting}</div>`;
  }
  const body = head(compact ? scorecardCoverage(card) : kpiPeriod(card) + updated, toggle) + `<div class="energy-indicator-row">${cards}</div>` + details;
  return shell("measured", body);
}
function identityIcon(label, action, symbol='edit') {
 return `<button type="button" class="identity-icon" data-action="${action}" aria-label="${label}" title="${label}">${icon(symbol)}</button>`;
}
function isDeploymentView() {
  return state.page==='sites'&&state.site&&state.tab==='deployment'&&!state.equipment;
}
const reportingByScope = new Map();
const REPORTING_REFRESH_MS = 5 * 60 * 1000;
paths.reporting = 'M2 12h5l3-7 4 14 3-7h5';
function reportingScope() {
  const manager = person().role === 'manager';
  return manager ? { manager, id: comm()?.recId } : { manager, id: selectedPersonalSite()?.id };
}
function siteReportingState(siteId, showReviews = false) {
  const entry = reportingByScope.get(reportingScope().id);
  const site = entry?.sites?.get(siteId);
  const equipment = site?.equipment || [];
  const missing = equipment.filter(asset => asset.state === 'missing');
  const gaps = equipment.filter(asset => asset.state === 'gaps');
  const unknown = equipment.filter(asset => asset.state === 'unknown');
  const pending = showReviews ? pendingInventoryReviews(siteId).length : 0;
  let tone = 'unknown';
  let label = entry?.failed ? 'Reading status unavailable' : site ? 'No monitored equipment' : 'Checking readings';
  if (equipment.length) {
    if (missing.length) {
      tone = 'missing';
      label = `${missing.length} of ${equipment.length} devices without readings in the last hour`;
    } else if (gaps.length) {
      tone = 'gaps';
      label = `${gaps.length} of ${equipment.length} devices with reading gaps in the last hour`;
    } else if (unknown.length) {
      label = 'Some equipment could not be checked';
    } else {
      tone = 'reporting';
      label = equipment.length === 1 ? 'Monitored device reporting' : `All ${equipment.length} monitored devices reporting`;
    }
  }
  if (pending) {
    if (!missing.length) tone = 'review';
    label += ` · ${pending} inventory ${pending === 1 ? 'change' : 'changes'} awaiting review`;
  }
  return { tone, label, missing: missing.length, gaps: gaps.length, pending, issues: [...missing, ...gaps, ...unknown] };
}
function reportingMarker(siteId, reporting = siteReportingState(siteId, true), withLabel = false) {
  return `<span class="site-reporting-marker" data-reporting-marker="${esc(siteId)}" data-tone="${reporting.tone}" title="${esc(reporting.label)}" ${withLabel ? '' : 'aria-hidden="true"'}><i aria-hidden="true"></i>${withLabel ? `<span>${esc(reporting.label)}</span>` : ''}</span>`;
}
function reportingDetails(reporting, siteId) {
  const manager = person().role === 'manager';
  const states = { missing: 'No readings in the last hour', gaps: 'Gaps in the last hour', unknown: 'Could not be checked' };
  return `<h3>Equipment reporting</h3><p>${esc(reporting.label)}</p>${reporting.issues.length ? `<ul class="site-reporting-issues">${reporting.issues.map(item=>`<li><strong>${esc(item.name)}</strong><small>${states[item.state]}${Number.isInteger(item.channels) ? ` · ${item.complete_channels} of ${item.channels} channels reporting` : ''}</small></li>`).join('')}</ul>` : ''}${manager ? reporting.issues.length ? `<button class="btn text" data-deployment-readings="${esc(siteId)}">Inspect reading issues</button>` : '<button class="btn text" data-tab="deployment">View deployment</button>' : ''}`;
}
function siteReportingNotice(site) {
  const reporting = siteReportingState(site.id);
  return `<details class="configuration-notice site-reporting-notice" data-reporting-notice="${esc(site.id)}" data-tone="${reporting.tone}"><summary aria-label="${esc('Equipment reporting · ' + reporting.label)}" title="${esc(reporting.label)}">${icon('reporting')}</summary><div class="configuration-popover">${reportingDetails(reporting, site.id)}</div></details>`;
}
function syncReportingIndicators() {
  document.querySelectorAll('[data-reporting-marker]').forEach(node => {
    const reporting = siteReportingState(node.dataset.reportingMarker, true);
    node.dataset.tone = reporting.tone;
    node.title = reporting.label;
    node.closest('[data-site]')?.setAttribute('aria-description', reporting.label);
    const label = node.querySelector('span');
    if (label) label.textContent = reporting.label;
  });
  document.querySelectorAll('[data-reporting-notice]').forEach(node => {
    const reporting = siteReportingState(node.dataset.reportingNotice);
    const summary = node.querySelector('summary');
    node.dataset.tone = reporting.tone;
    summary.title = reporting.label;
    summary.setAttribute('aria-label', 'Equipment reporting · ' + reporting.label);
    const popover = node.querySelector('.configuration-popover');
    if (!node.open || !popover.contains(document.activeElement)) popover.innerHTML = reportingDetails(reporting, node.dataset.reportingNotice);
  });
  document.querySelectorAll('.tree').forEach(applyTreeFilter);
}
async function refreshEquipmentReporting() {
  if (connection.loading || connection.error || !state.loggedIn || state.page === 'communities' || document.hidden) return;
  if (!document.querySelector('[data-reporting-marker],[data-reporting-notice]')) return;
  const chart = document.querySelector('[data-community-energy],[data-community-market-site],[data-community-sensors]');
  if (chart && !chart.querySelector('[data-measurements-settled]')) return;
  const { manager, id } = reportingScope();
  if (!id) return;
  const previous = reportingByScope.get(id);
  if (previous?.loading || previous && Date.now() - previous.at < (previous.failed ? 60000 : REPORTING_REFRESH_MS)) return;
  reportingByScope.set(id, { ...previous, loading: true });
  const base = '/api/measurements/';
  try {
    const answer = await B.request('telemetry', base + (manager
      ? `communities/${encodeURIComponent(id)}/energy/equipment-reporting/series`
      : `sites/${encodeURIComponent(id)}/equipment-reporting`), 'GET', undefined, AbortSignal.timeout(23000));
    reportingByScope.set(id, { at: Date.now(), sites: new Map((manager ? answer : [answer]).map(site => [site.site_id, site])) });
  } catch {
    reportingByScope.set(id, { at: Date.now(), failed: true });
  }
  if (reportingScope().id === id) syncReportingIndicators();
}
document.addEventListener('community-measurements-settled', () => { void refreshEquipmentReporting(); });
setInterval(() => { void refreshEquipmentReporting(); }, 60000);

function pendingInventoryReviews(siteId) {
  return configurationWork.rows.filter(row => row.rec_id === comm().recId && (!siteId || row.site_id === siteId) && row.status === 'pending');
}
function configurationNotice(review, label, actionHtml = '', issuesHtml = '', pending = null) {
  const complete = review.tone === 'complete';
  const status = pending?.length ? `${pending.length} inventory ${pending.length === 1 ? 'change' : 'changes'} to review` : complete ? 'Inventory details complete' : 'Inventory details missing';
  const tone = pending?.length ? 'review' : review.tone;
  const guidance = pending ? `<p>${esc(configurationWork.error || (pending.length ? status : 'No changes awaiting review'))}</p><button class="btn text" data-config-work>Review changes ${icon('right')}</button>`
    : person().role === 'manager' ? '<small>See Deployment for live readings and service status.</small>' : '';
  return `<details class="configuration-notice is-${tone}"${pending ? ' data-inventory-notice' : ''}><summary aria-label="${esc(label + ' · ' + status)}" title="${esc(status)}">${icon(pending?.length ? 'settings' : complete ? 'check' : 'alert')}</summary><div class="configuration-popover"><h3>Inventory</h3><p>${complete ? 'Details complete' : 'Details missing'}</p>${issuesHtml || (review.missing.length?`<ul>${review.missing.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:'')}${guidance}${actionHtml}</div></details>`;
}
function siteInventoryNotice(site) {
  return configurationNotice(siteConfiguration(site), site.name, '<button class="btn text" data-tab="assets">Review equipment</button>', '', person().role === 'manager' ? pendingInventoryReviews(site.id) : null);
}
function communityNotice() {
  const reviews = scoped().map(s=>({s,r:siteConfiguration(s)}));
  const missing = reviews.filter(({r})=>r.missing.length);
  return configurationNotice({tone:!reviews.length?'empty':missing.length?'partial':'complete',missing:!reviews.length?['No sites registered']:missing.map(({s,r})=>`${s.name} · ${r.missing.length} configuration items to review`)}, communityLabel(), `<button class="btn text" data-page="sites">Review inventory ${icon('arrow')}</button>`, missing.map(({s})=>`<section class="notice-site"><button data-review-site="${esc(s.id)}"><strong>${esc(s.name)}</strong>${icon('right')}</button>${s.assets.filter(a=>equipmentConfiguration(a).missing.length).map(a=>`<button data-review-site="${esc(s.id)}" data-review-equipment="${esc(a.id)}"><span>${esc(a.name)}<small>${equipmentConfiguration(a).missing.length} details to review</small></span>${icon('right')}</button>`).join('')}</section>`).join(''), pendingInventoryReviews());
}
overview = function () {
  return `<header class="community-identity"><div class="community-emblem">${productArt("community")}</div><div><h1>${esc(communityLabel())}</h1><p>${esc(comm().place || "")}</p></div><div class="identity-actions">${communityNotice()}${identityIcon('Edit community','edit-community-details')}</div></header><div class="energy-overview">${communityMeasurementViews()}${energyIndicators()}</div>`;
};
document.addEventListener("click", (e) => {
  const expand = e.target.closest("[data-kpi-expand]");
  if (expand) {
    const scopeKey = expand.dataset.kpiExpand;
    const expanded = expand.getAttribute("aria-expanded") === "false";
    if (expanded) expandedScorecards.add(scopeKey);
    else expandedScorecards.delete(scopeKey);
    expand.setAttribute("aria-expanded", String(expanded));
    expand.querySelector("span").textContent = expanded ? KPI_COLLAPSE_LABEL : KPI_EXPAND_LABEL;
    document.getElementById(expand.getAttribute("aria-controls")).hidden = !expanded;
    return;
  }
  const b = e.target.closest("[data-kpi-days]");
  if (b) {
    state.kpiDays = Number(b.dataset.kpiDays);
    updateScorecard(b.closest("[data-kpi-scorecard]"));
  }
  const retry = e.target.closest("[data-kpi-retry]");
  if (retry) {
    kpiScorecards.delete(retry.dataset.kpiRetry);
    updateScorecard(retry.closest("[data-kpi-scorecard]"));
  }
});
healthSection = function () {
  const list = scoped(),
    incomplete = list.filter((s) => siteConfiguration(s).tone !== "complete");
  return `<section class="health-quiet"><div class="health-quiet-symbol">${icon(incomplete.length ? "alert" : "check")}</div><div><h2>${incomplete.length ? "Some setup needs attention" : "Community configuration complete"}</h2><p>${incomplete.length ? incomplete.length + " of " + list.length + " sites have missing equipment or channel details." : "Equipment and channel details are filled in. Live data is checked separately."}</p></div><button class="btn text" data-page="sites">Review inventory ${icon("arrow")}</button></section>`;
};
const experienceSite = siteDetailOriginal;
siteDetailOriginal = function () {
  let html = experienceSite();
  if (state.tab === "summary") {
    const end = html.indexOf("</nav>") + 6;
    html =
      html.slice(0, end) +
      `<div class="energy-overview site-energy">${siteGraph(chosen())}</div></div></div>`;
  }
  const site = chosen();
  const inventoryNotice = isDeploymentView() ? '' : siteInventoryNotice(site);
  html = html.replace(button('Edit site','edit-site','edit'), `<div class="identity-actions">${isDeploymentView() ? '' : siteReportingNotice(site)}${inventoryNotice}${identityIcon('Edit site','edit-site')}</div>`);
  html = html.replace('<div class="sitehead"><div><h1>', `<div class="sitehead"><div class="site-identity"><span class="site-product-art">${productArt(siteIllustration(site.sourcePayload?.subtype||site.type))}</span><div><h1>`).replace('</p></div><div class="identity-actions">','</p></div></div><div class="identity-actions">');
  if (state.tab === 'settings') html = html.replace('<h2>Site configuration</h2>', '<div class="sectionhead"><h2>Site configuration</h2>'+button('Edit site','edit-site','edit')+'</div>');

  return html;
};
const experiencePersonal = personalSiteView;
personalSiteView = function () {
  let html = experiencePersonal();
  const site = selectedPersonalSite();
  if (site) {
    const canEdit=connection.permissions.get(permissionKey('site',site.id,'manage'));
    html = html.replace(button('Settings','edit-site','gear'),'')
      .replace(/<div class="resident-home-icon">[\s\S]*?<\/div>/,`<div class="site-product-art">${productArt(siteIllustration(site.sourcePayload?.subtype||site.type))}</div>`)
      .replace('</header>', `<div class="identity-actions">${siteReportingNotice(site)}${configurationNotice(siteConfiguration(site),site.name)}${canEdit?identityIcon('Edit site','edit-site'):''}</div></header>`);
  }
  if (state.personalSiteTab !== "topology" && selectedPersonalSite())
    html = html.replace(
      /<div class="resident-summary">[\s\S]*?<\/div><\/div>/,
      "",
    );
  if (state.personalSiteTab !== "topology" && selectedPersonalSite()) {
    const tail = html.lastIndexOf("</div>");
    html = html.slice(0, tail) + (html.includes(' data-home-plan-summary') ? '' : personalChargingPlan(site)) + `<div data-resident-services="${esc(site.id)}"></div>` + html.slice(tail);
  }
  return html;
};
const treeFilters = new Map();
const treeStatusOptions = [['all', 'All sites'], ['missing', 'No readings'], ['gaps', 'Reading gaps'], ['pending', 'Changes to review']];
function applyTreeFilter(tree) {
  const selector = tree.querySelector('.tree-status-filter');
  if (!selector) return;
  const filter = selector.value;
  const counts = { all: 0, missing: 0, gaps: 0, pending: 0 };
  let visible = true, matches = 0;
  for (const button of tree.querySelectorAll('.tree-sites > button')) {
    if (button.hasAttribute('data-site')) {
      const reporting = siteReportingState(button.dataset.site, true);
      counts.all++;
      for (const key of ['missing', 'gaps', 'pending']) if (reporting[key]) counts[key]++;
      visible = filter === 'all' || !!reporting[filter];
      if (visible) matches++;
    }
    button.hidden = !visible;
  }
  const entry = reportingByScope.get(reportingScope().id);
  for (const option of selector.options) {
    const key = option.value;
    const showCount = key === 'pending' ? configurationWork.loaded && !configurationWork.error : key === 'all' || entry?.sites;
    const text = option.dataset.label + (showCount ? ` (${counts[key]})` : '');
    if (option.textContent !== text) option.textContent = text;
  }
  const empty = tree.querySelector('.tree-no-matches');
  if (!empty) return;
  empty.hidden = matches > 0;
  empty.textContent = filter === 'pending' && !configurationWork.loaded ? 'Checking inventory reviews…'
    : filter === 'pending' && configurationWork.error ? configurationWork.error
    : ['missing', 'gaps'].includes(filter) && !entry?.sites
      ? entry?.failed ? 'Reading status unavailable.' : 'Checking recent readings…'
      : 'No sites match these filters.';
}

// Community is the parent label, never a sibling of the sites.
tree = function () {
  const manager = person().role === 'manager';
  const visibleSites=manager?scoped():availableSites().filter(s=>s.rec_id===comm().recId);
  const allowed=manager?null:new Set(availableAssets().map(a=>a.id));
  const status = treeFilters.get(comm().recId);
  const filterMarkup = manager && visibleSites.length ? `<select class="tree-status-filter" aria-label="Filter sites by status">${treeStatusOptions.map(([key,label])=>`<option value="${key}" data-label="${label}" ${key === status ? 'selected' : ''}>${label}</option>`).join('')}</select>` : '';
  return `<aside class="tree" aria-label="Sites in ${esc(communityLabel())}"><button class="tree-community" data-action="all-sites" aria-label="Open site inventory"><strong>Sites</strong><span class="tree-site-count">${visibleSites.length}</span>${icon("right")}</button>${filterMarkup}<div class="tree-sites">${visibleSites
    .map(
      (s) => {
        const reporting = siteReportingState(s.id, true);
        return `<button data-site="${esc(s.id)}" class="${state.site === s.id ? "selected" : ""}" aria-description="${esc(reporting.label)}" ${state.site === s.id ? 'aria-current="page"' : ""}>${productArt(siteIllustration(s.sourcePayload?.subtype || s.type))}<span class="tree-site-name">${esc(s.name)}</span>${reportingMarker(s.id, reporting)}</button>${state.site === s.id ? s.assets.filter(a=>!allowed||allowed.has(a.backendId||a.id)).map((a) => `<button class="child ${state.equipment === a.id ? "selected" : ""}" data-asset="${esc(a.id)}">${icon(a.icon)}${esc(a.name)}</button>`).join("") : ""}`;
      },
    )
    .join("")}</div><p class="tree-no-matches" role="status" hidden></p></aside>`;
};
document.addEventListener('change', event => {
  const selector = event.target.closest('.tree-status-filter');
  if (!selector) return;
  treeFilters.set(comm().recId, selector.value);
  applyTreeFilter(selector.closest('.tree'));
});
document.addEventListener('click', event => {
  const action = event.target.closest('[data-deployment-readings]');
  if (action) action.dispatchEvent(new CustomEvent('site-reading-issues', { detail: action.dataset.deploymentReadings, bubbles: true }));
});
const experienceInventory = siteList;
siteList = function () {
  let html = experienceInventory();
  if (state.inventory === "vehicles") {
    html = html
      .replace(
        title(
          "Electric vehicles",
          "Vehicles belonging to members of this community.",
          button("Add vehicle", "add-vehicle", "plus"),
        ),
        "",
      )
      .replace(
        button("Add site", "add-site", "plus", true),
        button("Add vehicle", "add-vehicle", "plus", true),
      );
  }
  return html;
};
// Entering a site from any surface must leave overlays such as Flexibility behind.
document.addEventListener(
  "click",
  (e) => {
    if (e.target.closest("[data-site]")) {
      state.operationsPage = null;
      state.inventory = "sites";
    }
    if (e.target.closest("[data-inventory]")) state.operationsPage = null;
  },
  true,
);

/* Central dialogs share the equipment wizard's step vocabulary. DOM fields retain
   their original API readers and validation; no data is saved before Review. */
function stageForm(labels, groups) {
  const form = overlay.querySelector("form"),
    modal = overlay.querySelector(".drawer");
  if (!form || form.dataset.staged) return;
  form.dataset.staged = "true";
  form.noValidate = true;
  modal.classList.add("staged-dialog");
  const actions = form.querySelector(":scope > .actions:last-child");
  if (!actions) return;
  const submit = actions.querySelector('[type="submit"]');
  if (!submit) return;
  const originalLabel = submit.textContent,
    steps = labels.concat("Review");
  let step = 0;
  const nav = document.createElement("ol");
  nav.className = "wizard-steps";
  nav.setAttribute("aria-label", "Steps");
  nav.innerHTML = steps
    .map(
      (s, i) =>
        `<li><button type="button" data-stage="${i}" disabled><span>${i + 1}</span>${esc(s)}</button></li>`,
    )
    .join("");
  form.prepend(nav);
  const panels = groups.map((nodes) => {
    const panel = document.createElement("fieldset");
    panel.className = "stage-panel";
    for (const n of nodes) panel.append(n);
    form.insertBefore(panel, actions);
    return panel;
  });
  const review = document.createElement("section");
  review.className = "stage-review";
  form.insertBefore(review, actions);
  panels.push(review);
  const back = document.createElement("button");
  back.type = "button";
  back.className = "btn";
  back.textContent = "Back";
  actions.insertBefore(back, submit);
  function show() {
    panels.forEach((p, i) => {
      p.hidden = i !== step;
    });
    nav.querySelectorAll("button").forEach((b, i) => {
      b.disabled = i > step;
      b.setAttribute("aria-current", i === step ? "step" : "false");
      b.classList.toggle("is-complete", i < step);
    });
    back.hidden = step === 0;
    submit.textContent =
      step === panels.length - 1 ? originalLabel : "Continue";
    if (step === panels.length - 1) {
      review.innerHTML =
        '<h3>Review before saving</h3><dl class="definition-list">' +
        groups
          .flatMap((nodes) =>
            nodes.flatMap((n) => [
              ...n.querySelectorAll("input,select,textarea"),
              ...(n.matches("input,select,textarea") ? [n] : []),
            ]),
          )
          .filter(
            (n) =>
              !n.disabled &&
              (!(n.type === "radio" || n.type === "checkbox") || n.checked) &&
              !n.closest("fieldset:disabled") &&
              n.value &&
              !n.closest(".domain-object[hidden]"),
          )
          .map(
            (n) =>
              `<div><dt>${esc(n.labels?.[0]?.childNodes?.[0]?.textContent?.trim() || n.dataset.field || n.name || "Value")}</dt><dd>${esc(n.tagName === "SELECT" ? n.selectedOptions[0]?.textContent : (n.type === "checkbox" || n.type === "radio") ? n.labels?.[0]?.textContent?.trim() || n.value : n.value)}</dd></div>`,
          )
          .join("") +
        "</dl>";
    }
  }
  function validate(panel) {
    for (const n of panel.querySelectorAll("input,select,textarea"))
      if (
        !n.disabled &&
        !n.closest("fieldset:disabled") &&
        !n.checkValidity()
      ) {
        n.reportValidity();
        n.focus();
        return false;
      }
    return true;
  }
  form.addEventListener(
    "submit",
    (e) => {
      if (submit.disabled) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (step < panels.length - 1) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (validate(panels[step])) {
          step++;
          show();
        }
        return;
      }
      for (let i = 0; i < panels.length - 1; i++) {
        if (
          [...panels[i].querySelectorAll("input,select,textarea")].some(
            (n) =>
              !n.disabled &&
              (!(n.type === "radio" || n.type === "checkbox") || n.checked) &&
              !n.closest("fieldset:disabled") &&
              !n.checkValidity(),
          )
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          step = i;
          show();
          validate(panels[i]);
          return;
        }
      }
    },
    true,
  );
  back.onclick = () => {
    step--;
    show();
  };
  nav.querySelectorAll("button").forEach(
    (b, i) =>
      (b.onclick = () => {
        if (i < step) {
          step = i;
          show();
        }
      }),
  );
  show();
}
const centralDrawer = drawer;
drawer = function (title, body, footer = "", onSubmit = null) {
  centralDrawer(title, body, footer, onSubmit);
  if (/^(New community|Add user|Add channel|Add association)$/.test(title)) {
    const form = overlay.querySelector("form");
    stageForm(
      ["Details"],
      [[...form.children].filter((n) => !n.matches(".actions"))],
    );
  }
};
const stagedEditor = structuredEditor;
structuredEditor = async function (options) {
  await stagedEditor(options);
  enhanceSiteChoices();
  if (options.method !== "POST" && overlay.querySelector("#operation-fields"))
    sectionedSettings();
  if (options.method === "POST" && overlay.querySelector("#operation-fields")) {
    const node = overlay.querySelector("#operation-fields .domain-object");
    if (node) {
      const fields = [...node.children].filter((n) => !n.matches("legend")),
        identity = fields.filter((n) =>
          n.querySelector(
            '[data-field="name"],[data-field="site_type"],[data-field="subtype"],[data-field="timezone"]',
          ),
        );
      stageForm(
        ["Identity", "Details"],
        [identity, fields.filter((n) => !identity.includes(n))],
      );
      node.remove();
    }
  }
};

function sectionedSettings() {
  const modal = overlay.querySelector(".drawer"),
    root = modal.querySelector("#operation-fields .domain-object");
  if (!root) return;
  const groups = [
    ["Identity", []],
    ["Location", []],
    ["Connection", []],
    ["Usage & limits", []],
    ["Advanced", []],
  ];
  for (const field of [...root.children].filter((n) => !n.matches("legend"))) {
    const key =
      field.dataset.settingKey ||
      field
        .querySelector(":scope > .domain-object-head input")
        ?.getAttribute("aria-label")
        ?.replace(/^Include /, "")
        .toLowerCase()
        .replaceAll(" ", "_") ||
      field
        .querySelector(":scope > .domain-array > h3")
        ?.textContent?.toLowerCase()
        .replaceAll(" ", "_") ||
      field.querySelector("[data-field]")?.dataset.field ||
      field
        .querySelector("legend")
        ?.textContent?.toLowerCase()
        .replaceAll(" ", "_") ||
      "";
    const text = field.textContent.toLowerCase();
    let idx =
      /name|manufacturer|model_name|lifecycle_status|site_type|subtype|description|managing_entity/.test(
        key,
      )
        ? 0
        : /address|location|localization|timezone/.test(key) ||
            /latitude|postal code/.test(text)
          ? 1
          : /external_references|inventory_notes|activity_period|survey|operation|measurement_groups|price_series/.test(
                key,
              )
            ? 4
            : /grid_connection|cpe|phase|import_limit|export_limit/.test(key)
              ? 2
              : 3;
    groups[idx][1].push(field);
  }
  const nonempty = groups.filter(([, fields]) => fields.length);
  const tabs = document.createElement("nav");
  tabs.className = "wizard-steps settings-steps";
  tabs.setAttribute("aria-label", "Settings sections");
  const area = document.createElement("div");
  area.className = "settings-panels";
  const panels = nonempty.map(([label, fields], i) => {
    const panel = document.createElement("section");
    panel.id = "settings-part-" + i;
    panel.className = "settings-section";
    panel.hidden = i !== 0;
    for (const f of fields) panel.append(f);
    area.append(panel);
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `<span>${i + 1}</span>${esc(label)}`;
    b.setAttribute("aria-controls", panel.id);
    b.setAttribute("aria-pressed", String(i === 0));
    b.setAttribute("aria-current", i === 0 ? "step" : "false");
    b.onclick = () => show(i);
    tabs.append(b);
    return panel;
  });
  function show(i) {
    panels.forEach((p, j) => (p.hidden = i !== j));
    [...tabs.children].forEach((b, j) => {
      b.setAttribute("aria-pressed", String(i === j));
      b.setAttribute("aria-current", i === j ? "step" : "false");
    });
  }
  root.replaceWith(tabs, area);
  modal.classList.add("sectioned-settings");
  const form = modal.querySelector("form");
  form.noValidate = true;
  form.addEventListener(
    "submit",
    (e) => {
      for (let i = 0; i < panels.length; i++) {
        const invalid = [
          ...panels[i].querySelectorAll("input,select,textarea"),
        ].find(
          (n) =>
            !n.disabled &&
            !n.closest("fieldset:disabled") &&
            !n.checkValidity(),
        );
        if (invalid) {
          e.preventDefault();
          e.stopImmediatePropagation();
          show(i);
          const details = invalid.closest("details");
          if (details) details.open = true;
          invalid.reportValidity();
          invalid.focus();
          return;
        }
      }
    },
    true,
  );
}
// Keep the API-backed selects as the source of truth; present their options as choices.
function enhanceSiteChoices() {
  const modal = overlay.querySelector(".drawer");
  if (!modal) return;
  for (const key of ["site_type", "subtype"]) {
    const select = modal.querySelector(`[data-field="${key}"]`);
    if (!select) continue;
    const choices = document.createElement("div");
    choices.className = "site-type-choices";
    choices.setAttribute("role", "group");
    choices.setAttribute(
      "aria-label",
      key === "site_type" ? "Site type choices" : "Site subtype choices",
    );
    select.classList.add("choice-native");
    select.setAttribute("aria-hidden", "true");
    select.tabIndex = -1;
    select.parentElement.after(choices);
    const paint = () => {
      choices.replaceChildren();
      for (const option of select.options) {
        if (key === "site_type" && !option.value) continue;
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-pressed", String(option.value === select.value));
        b.innerHTML = `${option.value ? productArt(siteIllustration(option.value)) : '<span class="unspecified-choice">—</span>'}<span>${esc(option.textContent)}</span>`;
        b.onclick = () => {
          select.value = option.value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          paint();
        };
        choices.append(b);
      }
    };
    select.addEventListener("change", paint);
    // Site type changes replace the subtype options synchronously.
    if (key === "subtype")
      modal
        .querySelector('[data-field="site_type"]')
        .addEventListener("change", paint);
    paint();
  }
  const coordinateLegend = [...modal.querySelectorAll("legend")].find(
    (n) => n.textContent === "Location",
  );
  if (coordinateLegend) {
    coordinateLegend.textContent = "Coordinates · optional";
    const note = document.createElement("p");
    note.className = "subtitle";
    note.textContent =
      "Latitude and longitude are separate from the postal address. Fill in both, or leave both empty.";
    coordinateLegend.after(note);
  }
  for (const [key, label, help] of [
    [
      "external_references",
      "Linked system identifiers",
      "IDs used to match this site with another platform. Optional; these are not measurement tags.",
    ],
    [
      "supply_survey",
      "Original survey data",
      "Information imported from the initial survey. It does not define your current contract.",
    ],
  ]) {
    const field = [...modal.querySelectorAll(".domain-field")].find(
      (f) =>
        f.querySelector(":scope > .domain-array > h3")?.textContent ===
          DomainForm.label(key) ||
        f
          .querySelector(":scope > .domain-object-head input")
          ?.getAttribute("aria-label") ===
          "Include " + DomainForm.label(key),
    );
    if (!field) continue;
    const details = document.createElement("details");
    details.className = "advanced-setting";
    details.dataset.settingKey = key;
    const summary = document.createElement("summary");
    summary.textContent = label;
    details.append(summary);
    const note = document.createElement("p");
    note.className = "subtitle";
    note.textContent = help;
    details.append(note);
    field.before(details);
    details.append(field);
  }
}
const conciseContractEditor = contractEditor;
contractEditor = async function (scope = "community") {
  await conciseContractEditor(scope);
  const modal = overlay.querySelector(".drawer");
  if (!modal) return;
  const intro = modal.querySelector("form > .subtitle");
  if (intro)
    intro.textContent =
      scope === "community"
        ? "These rules are shared by the community. Purchases can follow a variable price; member sales can reference that price with a multiplier such as 0.8 (80%)."
        : scope === "conditions"
          ? "Only fill in exceptions for this site. With no overrides, the shared community rules apply."
          : "Your external supplier’s terms, used as a comparison benchmark. They do not replace the community tariff.";
  const holder = modal.querySelector("#contract-fields");
  function fold() {
    holder.querySelectorAll(".domain-array-row").forEach((row) => {
      if (row.querySelector(":scope > details")) return;
      const field = row.querySelector(":scope > .domain-field");
      if (!field) return;
      const heading = field.querySelector(
        '[data-field="name"],[data-field="code"]',
      );
      const details = document.createElement("details");
      details.className = "contract-part";
      details.open = !heading?.value;
      const summary = document.createElement("summary");
      summary.textContent = heading?.value || "New terms";
      details.append(summary);
      row.prepend(details);
      details.append(field);
      heading?.addEventListener(
        "input",
        () => (summary.textContent = heading.value || "New terms"),
      );
    });
  }
  fold();
  holder.addEventListener("click", () => setTimeout(fold, 0));
  modal.querySelector("form").addEventListener(
    "invalid",
    (e) => {
      let d = e.target.closest("details");
      while (d) {
        d.open = true;
        d = d.parentElement.closest("details");
      }
    },
    true,
  );
};

function equipmentArt(a) {
  return productArt(({ev_charger:'charger',pv_system:'sun',grid_meter:'bolt',ev:'car',heat_pump:'heat',heater:'heat',water_pump:'pump',micro_wind_turbine:'wind',thermal_storage:'heat',non_shiftable_load:'device',generic_device:'device'})[a.assetType||a.asset_type] || (['battery','appliance'].includes(a.assetType||a.asset_type)?a.assetType||a.asset_type:'device'));
}
function equipmentDetails(a, s) {
  const p = a.sourcePayload || a.specification || {};
  const labels = {
    manufacturer:['Manufacturer'],model_name:['Model'],lifecycle_status:['Lifecycle'],electrical_connection_type:['Electrical connection'],serial_number:['Serial number'],charger_type:['Charger type'],vehicle_to_grid_capable:['Vehicle-to-grid capable'],
    meter_id:['Meter identifier'],meter_role:['Meter role'],bidirectional:['Bidirectional'],
    capacity_kwh:['Capacity','kWh'],battery_capacity_kwh:['Battery capacity','kWh'],
    min_state_of_charge:['Minimum state of charge','%',100],max_state_of_charge:['Maximum state of charge','%',100],
    min_charge_kw:['Minimum charging power','kW'],max_charge_kw:['Maximum charging power','kW'],
    min_discharge_kw:['Minimum discharge power','kW'],max_discharge_kw:['Maximum discharge power','kW'],
    inverter_capacity_kw:['Inverter capacity','kW'],dc_peak_power_kwp:['PV peak capacity','kWp'],
    max_charging_power:['Maximum charging power','kW'],max_charging_power_kw:['Maximum charging power','kW'],min_charging_power:['Minimum charging power','kW'],max_discharging_power:['Maximum discharge power','kW'],min_discharging_power:['Minimum discharge power','kW'],
    max_current_a:['Maximum current','A'],max_ac_charging_current_a:['Maximum AC charging current','A'],
    nominal_power_kw:['Nominal power','kW'],rated_power_kw:['Rated power','kW'],
    coefficient_of_performance:['Coefficient of performance'],efficiency:['Efficiency'],pump_efficiency:['Pump efficiency'],
    appliance_type:['Appliance type'],device_category:['Device category'],supported_modes:['Supported modes'],
    consumption_unit:['Consumption unit'],coverage:['Coverage'],loss_per_hour:['Hourly loss'],
  };
  const rows = Object.entries(labels).filter(([key])=>hasDefinition(p[key])).map(([key,[label,unit='',scale=1]])=>{
    const value = typeof p[key]==='boolean' ? p[key]?'Yes':'No' : typeof p[key]==='number' ? num(p[key]*scale) : key==='manufacturer' && typeof p[key]==='object' ? [p[key].name,p[key].country].filter(Boolean).join(' · ') : Array.isArray(p[key]) ? p[key].join(', ') : String(p[key]).replaceAll('_',' ');
    return `<div><dt>${label}</dt><dd>${esc(value)}${unit?` <small>${unit}</small>`:''}</dd></div>`;
  });
  if(p.phase_connection?.phases?.length) rows.push(`<div><dt>Connected phases</dt><dd>${p.phase_connection.phases.map(phase=>esc(phase)).join(' · ')}</dd></div>`);
  if(p.plugs?.length) rows.push(`<div><dt>Connectors</dt><dd>${p.plugs.length}</dd></div>`);
  if ((a.assetType||a.asset_type)==='grid_meter') {
    for(const key of ['meter_role','meter_id','electrical_connection_type','bidirectional'])
      if(!hasDefinition(p[key]))rows.push(`<div><dt>${labels[key][0]}</dt><dd class="detail-unset">Not set</dd></div>`);
    if(!p.phase_connection?.phases?.length)rows.push('<div><dt>Connected phases</dt><dd class="detail-unset">Not set</dd></div>');
  }
  const grid = s.sourcePayload?.grid_connection;
  if ((a.assetType||a.asset_type)==='grid_meter' && grid?.phase_type)
    rows.push(`<div><dt>Site connection phases</dt><dd>${esc(grid.phase_type.replaceAll('_',' '))}</dd></div>`);
  return `<section class="equipment-specifications"><h2>Technical details</h2>${rows.length?`<dl class="equipment-facts">${rows.join('')}</dl>`:'<p class="muted">Technical characteristics have not been filled in yet.</p>'}</section>`;
}
equipmentContent = function () {
  const s=chosen(); initialiseChannels(s);
  const a=currentAssets().find(a=>a.id===state.equipment);
  if(!a) return '<p class="muted">Equipment is not available.</p>';
  const canManage=person().role==='manager'||P.assetPermission(person(),availableAssets().find(x=>x.id===(a.backendId||a.id))||a,'manage');
  const flex=['ev_charger','appliance','heat_pump','heater','water_pump'].includes(a.assetType||a.asset_type);
  const control = person().role === 'manager' && s.connected && M.batteryControl(a);
  if(state.deviceTab === 'control' && !control) state.deviceTab = 'overview';
  const tabs = [['overview','Overview'],['sensors','Channels']];
  if(control) tabs.push(['control', /^pt/i.test(window.AppBridge?.session?.language || '') ? 'Controlo' : 'Control']);
  const controlView = state.deviceTab === 'control' && control
    ? `<div data-battery-control="${esc(JSON.stringify(control))}" data-control-asset="${esc(a.backendId || a.id)}"></div>` : '';
  return `<div class="workspace">${tree()}<div class="detail equipment-detail"><div class="equipment-breadcrumb"><button data-action="back-to-equipment-list">${icon('left')} ${esc(s.name)} · Equipment</button>${icon('right')}<span>${esc(a.name)}</span></div><div class="sitehead"><div class="equipment-heading"><span class="equipment-product-art">${equipmentArt(a)}</span><div><h1>${esc(a.name)}</h1><p class="subtitle">${esc(DomainForm.label(a.assetType||a.asset_type||a.kind))}${a.sourcePayload?.is_simulated?' · Simulated':''} · ${esc(s.name)}</p></div></div><div class="identity-actions">${configurationNotice(equipmentConfiguration(a),a.name)}${person().role==='manager'?`<span data-equipment-collection="${esc(a.backendId||a.id)}" data-collection-site="${esc(s.id)}"></span>`:''}${canManage?identityIcon('Equipment settings','edit-equipment','gear'):''}</div></div><nav class="tabs" aria-label="Equipment sections">${tabs.map(([key,label])=>`<button data-device-tab="${key}" class="${state.deviceTab===key?'active':''}">${label}</button>`).join('')}</nav>${controlView || (state.deviceTab==='sensors'?`<div class="sectionhead"><p class="subtitle">Measurements and commands for this equipment.</p>${canManage?'<button class="btn" data-new-channel>'+icon('plus')+' Add channel</button>':''}</div>${channelTable(a)}`:tPanel(a.channels.filter(c=>c.capability_type==='sensor'),'asset:'+a.id)+`<div class="equipment-information">${equipmentDetails(a,s)}</div>${canManage&&flex?`<div class="equipment-flex-action"><button class="btn" data-equipment-session="${esc(a.id)}">${icon('calendar')} Create flexibility request</button></div>`:''}`)}</div></div>`;
};
const returnFromEquipment = action;
action = function (key) {
  if (key !== 'back-to-equipment-list') return returnFromEquipment(key);
  state.equipment=null;
  state.tab='assets';
  render();
};
const illustratedEquipmentEditor=editEquipment;
editEquipment=async function(id){
  await illustratedEquipmentEditor(id);
  const a=equipmentRecord(id),head=overlay.querySelector('.drawer > .sectionhead');
  if(a&&head){const art=document.createElement('span');art.className='equipment-dialog-art';art.innerHTML=equipmentArt(a);head.prepend(art);}
};

document.addEventListener('click', e=>{
  document.querySelectorAll('.configuration-notice[open]').forEach(notice=>{if(!notice.contains(e.target))notice.open=false;});
});
document.addEventListener('keydown', e=>{
  if(e.key==='Escape')document.querySelectorAll('.configuration-notice[open]').forEach(notice=>{notice.open=false;notice.querySelector('summary').focus();});
});

document.addEventListener('click',e=>{
 const b=e.target.closest('[data-review-site]');if(!b)return;
 state.page='sites';state.site=b.dataset.reviewSite;state.equipment=b.dataset.reviewEquipment||null;
 state.operationsPage=null;state.inventory='sites';state.tab='assets';state.deviceTab='overview';render();
});

function siteOperationalSummary(site) {
 const review=siteConfiguration(site), channels=(site.assets||[]).flatMap(a=>a.channels||[]).filter(c=>c.capability_type==='sensor');
 const physical=channels.filter(c=>c.mongo_binding&&!c.simulation_binding), simulated=channels.filter(c=>c.simulation_binding);
 const dataLabel=physical.length?'History linked':simulated.length?'Simulated source':'No readings linked';
 const dataHelp=physical.length?'Stored readings are linked. Freshness for the whole site is not yet verified.':simulated.length?'The chart uses simulated readings, not physical equipment.':'Link a measurement source in the equipment channel settings.';
 return `<section class="site-operational-status" aria-label="Site status"><div><span>Configuration</span><strong class="tone-${review.tone}">${review.tone==='complete'?'Complete':'Needs attention'}</strong><small>${review.missing.length?review.missing.length+' items to review':'Equipment and channel definitions'}</small></div><div title="${dataHelp}"><span>Data</span><strong>${dataLabel}</strong><small>${physical.length?'Freshness not verified':simulated.length?'Physical collection not confirmed':'Configure equipment channels'}</small></div><div><span>Control</span><strong>Not confirmed</strong><small>Equipment execution is not reported yet</small></div></section>`;
}
function personalChargingPlan(site) {
 const ids=new Set(availableAssets().filter(a=>a.site_id===site.id&&a.asset_type==='ev_charger').map(a=>a.id));
 if(!ids.size)return '';
 const start=new Date(),end=new Date(+start+31*86400000);
 const source=(connection.raw.events||[]).filter(e=>ids.has(e.asset_id)&&sessionVisible(e)&&e.session_type==='ev_charging'&&e.mode!=='forecast'&&!['cancelled','canceled'].includes(e.status));
 const events=window.FlexRecurrence?window.FlexRecurrence.expand(source,start,end):source;
 const next=events.filter(e=>Date.parse(e.ends_at)>+start&&Date.parse(e.starts_at)<+end).sort((a,b)=>Date.parse(a.ends_at)-Date.parse(b.ends_at))[0];
 return `<section class="personal-next-plan"><span class="plan-product-art">${productArt('charger')}</span><div><h2>${next?'Next departure':'Your charging plan'}</h2><p>${next?esc(new Date(next.ends_at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))+' · '+esc(flexRequirement(next)):'No charging request in the next 31 days.'}</p><small>${next?'Requested target · charging completion is not confirmed':'Choose when you need your vehicle and its minimum charge.'}</small></div><button class="btn" data-op-page="sessions">${next?'View plan':'Plan charging'}</button></section>`;
}
// The catalogue can assess setup, not connectivity. Never infer Offline from an empty reading cache.
communityState=function(c){return !c.sites.length?'offline':c.sites.every(s=>siteConfiguration(s).tone==='complete')?'normal':'alerts';};
const setupCommunityList=communityList;
communityList=function(){return setupCommunityList().replaceAll('>Offline<','>Not configured<').replaceAll('>Normal<','>Configuration complete<').replaceAll('>With alerts<','>Needs setup<');};

// Refresh the inventory after closing its collection editor, preserving the open form while saving.
document.addEventListener('collection-settings-saved',()=>{void loadBackend().catch(error=>toast(error.message));});
