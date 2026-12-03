import { Body, MoonPhase, Observer, SearchRiseSet } from './astronomy-engine.js';
import {
  ADHIPATI_NOTES,
  AUTHOR_NOTES,
  GATHA_DATA,
  NAKSHATRAS,
  NAKSHATRA_RULES,
  PADA_NAMES,
  POWER_TYPES,
} from './data.js';
import {
  approxMyanmarEra,
  computeAdhipatiSystem,
  computeTenPointChart,
  computeUpcomingMoonWindows,
  formatDMS,
  formatDuration,
  formatMyanmarDate,
  formatMyanmarDateTime,
  formatMyanmarTime12,
  formatRange,
  fromMM,
  mstParts,
  mstToDate,
  parse12Hour,
  parseDateParts,
  planetSidereal,
  toMM,
} from './ephemeris.js';
import { TOWNS } from './towns.js';

const MAHINDA_POSITIONS = [4, 7, 10, 13, 16, 19, 22, 25];
const STORAGE_KEY = 'uttama_noble_wealth_saved_charts_v1';
const DEFAULT_TOWN_INDEX = Math.max(0, TOWNS.findIndex(t => t[1] === 'Yangon'));

const state = {
  view: 'home',
  transitMode: 'live',
  transitCustomInstant: null,
  upcomingFilter: 'all',
  upcomingDays: 14,
  natalResult: null,
  natalTab: 'natal',
  adhipatiME: approxMyanmarEra(new Date()),
  adhipatiJanmaIdx: null,
  adhipatiMode: 'stations',
  catalogFilter: 'all',
  catalogQuery: '',
};

const $ = id => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function townLabel(town) {
  return `${town[0]} (${town[1]} · ${town[2]})`;
}

function populateTownSelect(selectEl, query = '', selectedIdx = DEFAULT_TOWN_INDEX) {
  const q = query.trim().toLowerCase();
  const prevVal = selectEl.value !== '' ? Number(selectEl.value) : selectedIdx;
  const fragment = document.createDocumentFragment();
  let matched = 0;
  let firstMatchIdx = -1;

  TOWNS.forEach((town, idx) => {
    const haystack = `${town[0]} ${town[1]} ${town[2]}`.toLowerCase();
    if (!q || haystack.includes(q)) {
      if (firstMatchIdx === -1) firstMatchIdx = idx;
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = townLabel(town);
      fragment.appendChild(opt);
      matched++;
    }
  });

  selectEl.innerHTML = '';
  if (matched === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'ကိုက်ညီသော မြို့ မတွေ့ပါ';
    selectEl.appendChild(opt);
    return;
  }
  selectEl.appendChild(fragment);
  const stillExists = Array.from(selectEl.options).some(o => Number(o.value) === prevVal);
  selectEl.value = String(stillExists ? prevVal : firstMatchIdx);
}

function getTownBySelect(selectEl) {
  const idx = Number(selectEl.value);
  if (Number.isInteger(idx) && TOWNS[idx]) return { idx, town: TOWNS[idx] };
  return { idx: DEFAULT_TOWN_INDEX, town: TOWNS[DEFAULT_TOWN_INDEX] };
}

function fillPartsFromDate(prefix, date) {
  const p = mstParts(date);
  const period = p.hour24 >= 12 ? 'PM' : 'AM';
  const h12 = p.hour24 % 12 || 12;
  $(`${prefix}-day`).value = String(p.day).padStart(2, '0');
  $(`${prefix}-month`).value = String(p.month).padStart(2, '0');
  $(`${prefix}-year`).value = String(p.year);
  $(`${prefix}-hour`).value = String(h12).padStart(2, '0');
  $(`${prefix}-minute`).value = String(p.minute).padStart(2, '0');
  $(`${prefix}-second`).value = String(p.second).padStart(2, '0');
  $(`${prefix}-period`).value = period;
}

function powerPillHtml(evaluation) {
  if (!evaluation) {
    return `<span class="pill neutral">သာမန်ပါဒ်</span>`;
  }
  const info = evaluation.powerInfo;
  return `<span class="pill ${info.id}">${info.icon} ${info.shortLabel}</span>`;
}

function renderPowerSummaryTrio(summary) {
  const cards = [
    { key: 'vargottama', info: POWER_TYPES.vargottama, list: summary.vargottama },
    { key: 'noble', info: POWER_TYPES.noble, list: summary.noble },
    { key: 'wealth', info: POWER_TYPES.wealth, list: summary.wealth },
  ];
  return `
    <div class="power-summary-grid">
      ${cards.map(({ key, info, list }) => `
        <div class="power-stat-card ${key}">
          <div class="power-stat-top">
            <span class="power-stat-title">${info.icon} ${info.fullName}</span>
            <span class="power-stat-count">${toMM(list.length)}</span>
          </div>
          <div class="power-stat-items">
            ${list.length > 0
              ? list.map(p => `${p.name} (${p.nakName} ${toMM(p.pada)} ပါဒ်)`).join('၊ ')
              : '<span class="hint">ဤဇာတာတွင် စီးနင်းမှု မရှိပါ</span>'}
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

function renderTenPointsTable(chart) {
  return `
    <div class="table-scroll">
      <table class="data-table">
        <thead>
          <tr>
            <th>လဂ် / ဂြိုဟ်</th>
            <th>ရာသီ · အံသာ</th>
            <th>နက္ခတ် · ပါဒ်</th>
            <th>အားအမျိုးအစား</th>
          </tr>
        </thead>
        <tbody>
          ${chart.points.map(pt => {
            const rowClass = pt.evaluation ? `row-${pt.evaluation.power}` : '';
            const retroBadge = pt.retrograde && pt.id !== 'rahu' && pt.id !== 'ketu'
              ? ` <span class="pill retro">ဝကြ</span>`
              : '';
            return `
              <tr class="${rowClass}">
                <td><strong>${pt.name}</strong>${retroBadge}</td>
                <td class="nowrap">${pt.rashiName} · ${formatDMS(pt.degInRashi)}</td>
                <td class="nowrap">${pt.nakName} · <strong>${pt.padaName}</strong></td>
                <td>${powerPillHtml(pt.evaluation)}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderTransitView() {
  const out = $('transit-output');
  const instant = state.transitMode === 'live' ? new Date() : (state.transitCustomInstant || new Date());
  const { town } = getTownBySelect($('tr-city'));
  const chart = computeTenPointChart(instant, town[3], town[4]);
  const mw = chart.moonWindow;
  const upcoming = computeUpcomingMoonWindows(instant, state.upcomingDays);
  const nextSpecial = upcoming.find(w => !w.isActiveNow) || upcoming[0];

  const filteredUpcoming = state.upcomingFilter === 'all'
    ? upcoming
    : upcoming.filter(w => w.power === state.upcomingFilter);

  const overviewClass = mw.evaluation ? `is-${mw.evaluation.power}` : '';
  const remainingMs = mw.exit.getTime() - instant.getTime();

  const spotlightHtml = `
    <section class="overview-card ${overviewClass}">
      <div class="overview-top">
        <div>
          <p class="eyebrow">${state.transitMode === 'live' ? 'လက်ရှိ ကောဇာတနင်္လာ (စန်း) အခြေအနေ' : 'ရွေးချယ်ထားသော ကောဇာ / အခါ အခြေအနေ'}</p>
          <h2>${mw.nakName}နက္ခတ် · ${mw.padaName}</h2>
        </div>
        <div>${powerPillHtml(mw.evaluation)}</div>
      </div>

      <div class="basis-chips">
        <span class="basis-chip">အချိန် · <strong>${formatMyanmarDateTime(instant)}</strong></span>
        <span class="basis-chip">မြို့ · <strong>${escapeHtml(town[0])}</strong></span>
        <span class="basis-chip">စန်းရာသီ · <strong>${chart.points[2].rashiName} ${formatDMS(chart.points[2].degInRashi)}</strong></span>
        <span class="basis-chip">ကောဇာလဂ် · <strong>${chart.points[0].rashiName} (${chart.points[0].nakName} ${toMM(chart.points[0].pada)} ပါဒ်)</strong></span>
      </div>

      <div class="slot-meta">
        <div class="slot-meta-row">
          <span class="slot-meta-label">ယခုပါဒ် ဝင်ချိန် → ထွက်ချိန်</span>
          <span class="slot-meta-val">${formatRange(mw.entry, mw.exit, true)}</span>
        </div>
        <div class="slot-meta-row">
          <span class="slot-meta-label">ကျန်ရှိချိန်</span>
          <span class="slot-meta-val">${formatDuration(remainingMs)} (${toMM(Math.round(mw.progress))}%)</span>
        </div>
        <div class="progress-track" aria-hidden="true">
          <div class="progress-fill" style="width:${mw.progress.toFixed(1)}%"></div>
        </div>
      </div>

      ${mw.evaluation ? `
        <div class="effect-box">
          <strong>${mw.evaluation.powerInfo.icon} ${mw.evaluation.powerInfo.fullName} စီးနင်းနေပါသည်</strong>
          ${'\n'}${mw.evaluation.rule.text}
          ${'\n'}${mw.evaluation.powerInfo.usage}
          ${mw.evaluation.rule.yatraNote ? `\n★ ${mw.evaluation.rule.yatraNote}` : ''}
        </div>
      ` : `
        <div class="effect-box">
          လက်ရှိ ကောဇာစန်းသည် သာမန်ပါဒ်ပေါ်တွင် ရှိနေပါသည်။
          ${nextSpecial ? `\nနောက်တစ်ကြိမ် အခါကောင်း — <strong>${nextSpecial.nakName} (${nextSpecial.padas.map(p => PADA_NAMES[p]).join(' + ')})</strong> · ${nextSpecial.powerInfo.icon} ${nextSpecial.powerInfo.shortLabel} (${formatMyanmarDateTime(nextSpecial.entry, false)} တွင် စတင်မည် · နောက် ${formatDuration(nextSpecial.entry.getTime() - instant.getTime())} အကြာ)` : ''}
        </div>
      `}
    </section>
  `;

  const upcomingHtml = `
    <section class="system-block">
      <div class="system-block-header">
        <h3><span class="system-num">၁</span> လာမည့် ကောဇာတနင်္လာ (စန်း) အခါကောင်းများ</h3>
        <div class="filter-pills" id="upcoming-days-pills">
          ${[7, 14, 30].map(d => `
            <button type="button" data-days="${d}" aria-pressed="${state.upcomingDays === d}">${toMM(d)} ရက်</button>
          `).join('')}
        </div>
      </div>
      <div class="system-block-body">
        <div class="filter-bar">
          <div class="filter-pills" id="upcoming-filter-pills">
            <button type="button" data-up-filter="all" aria-pressed="${state.upcomingFilter === 'all'}">အားလုံး (${toMM(upcoming.length)})</button>
            <button type="button" data-up-filter="vargottama" aria-pressed="${state.upcomingFilter === 'vargottama'}">♛ ဝဂ္ဂုတ္တမ</button>
            <button type="button" data-up-filter="noble" aria-pressed="${state.upcomingFilter === 'noble'}">✿ သူတော်ကောင်း</button>
            <button type="button" data-up-filter="wealth" aria-pressed="${state.upcomingFilter === 'wealth'}">✦ သူဌေး</button>
          </div>
        </div>

        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>အားအမျိုးအစား</th>
                <th>နက္ခတ် · ပါဒ်</th>
                <th>စတင်ချိန် → ပြီးဆုံးချိန် (MST)</th>
                <th>ကြာချိန်</th>
              </tr>
            </thead>
            <tbody>
              ${filteredUpcoming.map(w => `
                <tr class="row-${w.power} ${w.isActiveNow ? 'is-active' : ''}">
                  <td>
                    <span class="pill ${w.power}">${w.powerInfo.icon} ${w.powerInfo.shortLabel}</span>
                    ${w.isActiveNow ? '<div class="hint" style="margin-top:2px;font-weight:800;color:#15547b;">● ယခုစီးနေသည်</div>' : ''}
                  </td>
                  <td>
                    <strong>${w.nakName}</strong><br>
                    <span class="hint">${w.padas.map(p => PADA_NAMES[p]).join(' + ')}</span>
                  </td>
                  <td class="nowrap">${formatRange(w.entry, w.exit, false)}</td>
                  <td class="nowrap">${formatDuration(w.exit.getTime() - w.entry.getTime())}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  const tenPointsHtml = `
    <section class="system-block">
      <div class="system-block-header">
        <h3><span class="system-num">၂</span> ကောဇာ / အခါဇာတာ လဂ်အစ ဂြိုဟ် ၉ လုံး (ဆယ်မျိုး)</h3>
        <span class="pill neutral">အထူးပါဒ် စီးနင်းမှု — ${toMM(chart.summary.totalSpecial)} / ၁၀</span>
      </div>
      <div class="system-block-body">
        ${renderPowerSummaryTrio(chart.summary)}
        ${renderTenPointsTable(chart)}
      </div>
    </section>
  `;

  out.innerHTML = spotlightHtml + upcomingHtml + tenPointsHtml;

  out.querySelectorAll('#upcoming-filter-pills button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.upcomingFilter = btn.dataset.upFilter;
      renderTransitView();
    });
  });
  out.querySelectorAll('#upcoming-days-pills button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.upcomingDays = Number(btn.dataset.days);
      renderTransitView();
    });
  });
}

function buildGuidanceCards(chart, chartLabel) {
  const active = chart.points.filter(p => p.evaluation);
  if (active.length === 0) {
    return `<p class="hint">${chartLabel} တွင် လဂ်အစ ဂြိုဟ် ၉ လုံးအနက် အထူးပါဒ် (၃) မျိုးပေါ် စီးနင်းမှု မရှိပါ။ ကောဇာစန်း စီးချိန်များကို အသုံးပြု၍ အကျိုးပေးရယူနိုင်ပါသည်။</p>`;
  }
  return `
    <div class="notes-list">
      ${active.map(pt => {
        const info = pt.evaluation.powerInfo;
        return `
          <article class="entry power-${info.id}">
            <div class="entry-heading">
              <span class="badge">${pt.symbol}</span>
              <h4>${pt.name} — ${pt.nakName} (${pt.padaName})</h4>
              <span class="pill ${info.id}">${info.icon} ${info.fullName}</span>
            </div>
            <p><strong>ဂြိုဟ်/လဂ် ပရိယာယ် —</strong> ${pt.role}</p>
            <p>${pt.evaluation.rule.text} ${info.meaning}</p>
            <p class="hint">ဆရာမင်းနိုင်၏ မှတ်ချက် — ${pt.name} သည် ရာသီ/ဘာဝ/အံသာအရ မည်သို့ပင်ရှိစေ ဤ${info.shortLabel}အားကို သူနိုင်သည့်ဘက်မှ ပေးကိုပေးရမည်ဖြစ်၍ ${pt.name} ပရိယာယ်နှင့် ရပ်တည်ရာဘာဝတို့တွင် ကောင်းမွန်မှန်ကန်စွာ အနေအထိုင်တတ်အောင် ကျင့်သုံးရယူပါ။</p>
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function renderNatalResult() {
  const out = $('natal-output');
  const res = state.natalResult;
  if (!res) {
    out.innerHTML = '';
    return;
  }

  const { name, birthInstant, transitInstant, town, natalChart, transitChart, birthLunar, birthWeekday, adh } = res;
  const janmaMoon = natalChart.points[2];
  const meYear = adh.me;
  const yadanapon = adh.yadanapon[birthWeekday];
  const janmaAdhLoc = adh.locateNakshatra(janmaMoon.nakIndex);

  const headerHtml = `
    <section class="overview-card">
      <div class="overview-top">
        <div>
          <p class="eyebrow">မူလ + ကောဇာ ဇာတာစစ်ဆေးချက်</p>
          <h2>${name ? escapeHtml(name) : 'မူလဇာတာ'}</h2>
        </div>
        <span class="pill vargottama">မူလ အထူးပါဒ် — ${toMM(natalChart.summary.totalSpecial)} / ၁၀</span>
      </div>
      <div class="basis-chips">
        <span class="basis-chip">မွေးချိန် · <strong>${formatMyanmarDateTime(birthInstant)}</strong></span>
        <span class="basis-chip">မွေးဖွားရာမြို့ · <strong>${escapeHtml(town[0])}</strong></span>
        <span class="basis-chip">မူလလဂ် · <strong>${natalChart.points[0].rashiName} (${natalChart.points[0].nakName} ${toMM(natalChart.points[0].pada)} ပါဒ်)</strong></span>
        <span class="basis-chip">ဇနမနက္ခတ် · <strong>${janmaMoon.nakName} ${janmaMoon.padaName}</strong></span>
        <span class="basis-chip">မွေးနေ့ · <strong>${yadanapon.dayName}</strong></span>
        <span class="basis-chip">မွေးစဉ် လအခြမ်း · <strong>${birthLunar.label} · တိထိ ${toMM(birthLunar.tithi)}</strong></span>
        <span class="basis-chip">အဓိပတိ ၉ ဌာန · <strong>${janmaAdhLoc.label} (${toMM(meYear)} ခုနှစ်)</strong></span>
      </div>
    </section>

    <nav class="nt-switcher" aria-label="မူလနှင့် ကောဇာ ရွေးရန်">
      <button type="button" data-nt="natal" aria-pressed="${state.natalTab === 'natal'}">မူလဇာတာ (၁၀ မျိုး)</button>
      <button type="button" data-nt="transit" aria-pressed="${state.natalTab === 'transit'}">ကောဇာဇာတာ (၁၀ မျိုး)</button>
      <button type="button" data-nt="compare" aria-pressed="${state.natalTab === 'compare'}">မူလ ⇄ ကောဇာ နှိုင်းယှဉ်ချက်</button>
    </nav>
  `;

  let bodyHtml = '';
  if (state.natalTab === 'natal') {
    bodyHtml = `
      <section class="system-block">
        <div class="system-block-header">
          <h3><span class="system-num">မူ</span> မူလဇာတာ လဂ်အစ ဂြိုဟ် ၉ လုံး (ဆယ်မျိုး)</h3>
        </div>
        <div class="system-block-body">
          ${renderPowerSummaryTrio(natalChart.summary)}
          ${renderTenPointsTable(natalChart)}
          <h4 style="margin-top:6px;color:var(--sky-accent);">မူလဇာတာပါ အထူးပါဒ် အသေးစိတ်နှင့် အသုံးချပုံ</h4>
          ${buildGuidanceCards(natalChart, 'မူလဇာတာ')}
        </div>
      </section>
    `;
  } else if (state.natalTab === 'transit') {
    bodyHtml = `
      <section class="system-block">
        <div class="system-block-header">
          <h3><span class="system-num">ကော</span> ကောဇာဇာတာ လဂ်အစ ဂြိုဟ် ၉ လုံး (${formatMyanmarDateTime(transitInstant, false)})</h3>
        </div>
        <div class="system-block-body">
          ${renderPowerSummaryTrio(transitChart.summary)}
          ${renderTenPointsTable(transitChart)}
          <h4 style="margin-top:6px;color:var(--goza-accent);">ကောဇာဇာတာပါ အထူးပါဒ် အသေးစိတ်</h4>
          ${buildGuidanceCards(transitChart, 'ကောဇာဇာတာ')}
        </div>
      </section>
    `;
  } else {
    bodyHtml = `
      <section class="system-block">
        <div class="system-block-header">
          <h3><span class="system-num">⇄</span> မူလဇာတာ နှင့် ကောဇာဇာတာ နှိုင်းယှဉ်ဇယား</h3>
        </div>
        <div class="system-block-body">
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>လဂ် / ဂြိုဟ်</th>
                  <th>မူလ နက္ခတ် · ပါဒ်</th>
                  <th>မူလ အား</th>
                  <th>ကောဇာ နက္ခတ် · ပါဒ်</th>
                  <th>ကောဇာ အား</th>
                </tr>
              </thead>
              <tbody>
                ${natalChart.points.map((np, i) => {
                  const tp = transitChart.points[i];
                  return `
                    <tr>
                      <td><strong>${np.name}</strong></td>
                      <td class="nowrap">${np.nakName} · ${toMM(np.pada)} ပါဒ်</td>
                      <td>${powerPillHtml(np.evaluation)}</td>
                      <td class="nowrap">${tp.nakName} · ${toMM(tp.pada)} ပါဒ်</td>
                      <td>${powerPillHtml(tp.evaluation)}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;
  }

  const yearlyHtml = `
    <section class="system-block">
      <div class="system-block-header"><h3>နှစ်အလိုက်ရလဒ် · မြန်မာသက္ကရာဇ် ${toMM(meYear)}</h3></div>
      <div class="system-block-body">
        <div class="table-scroll">
          <table class="data-table">
            <tbody>
              <tr><th scope="row">အဓိပတိနက္ခတ်</th><td>${adh.adhipatiName}</td></tr>
              <tr><th scope="row">ရတနာပုံနက္ခတ် (${yadanapon.dayName})</th><td>${yadanapon.nakName}</td></tr>
              <tr><th scope="row">အထွန်း</th><td>${formatFivefoldSummary(adh.ahtun)}</td></tr>
              <tr><th scope="row">ပုတိ</th><td>${formatFivefoldSummary(adh.puti)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
  out.innerHTML = headerHtml + bodyHtml + yearlyHtml
    + mahindaResultHtml(janmaMoon.nakIndex) + elementsResultHtml(janmaMoon.nakIndex, birthLunar.phase)
    + islandResultHtml(janmaMoon)
    + raviResultHtml('မွေးချိန် ရဝိယုဂ်', natalChart.points[1].lon, janmaMoon.lon);
  out.querySelectorAll('.nt-switcher button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.natalTab = btn.dataset.nt;
      renderNatalResult();
    });
  });
}

// ============================================================================
// VIEW 3: ADHIPATI 9 STATIONS & AHTUN / PUTI
// ============================================================================
function renderAdhipatiView() {
  const out = $('adhipati-output');
  const errEl = $('adh-error');
  errEl.textContent = '';

  let adh;
  try {
    adh = computeAdhipatiSystem(state.adhipatiME, new Date());
  } catch (err) {
    errEl.textContent = err.message;
    return;
  }

  const nowChart = computeTenPointChart(new Date());
  const nowMoon = nowChart.points[2];
  const moonLoc = adh.locateNakshatra(nowMoon.nakIndex);
  const isMoonInAhtunRashi = nowMoon.rashiIndex === adh.ahtun.rashiIndex;

  let janmaCardHtml = '';
  if (state.adhipatiJanmaIdx !== null) {
    const loc = adh.locateNakshatra(state.adhipatiJanmaIdx);
    const starName = NAKSHATRAS[state.adhipatiJanmaIdx];
    const isCaution = loc.group === 'caution';
    const isGood = loc.group === 'good';

    janmaCardHtml = `
      <div class="${isCaution ? 'alert-card' : 'effect-box'}" style="margin-top:12px;">
        <strong>မိမိ ဇနမနက္ခတ် (${starName}) စစ်ဆေးချက် (${toMM(adh.me)} ခုနှစ်)</strong><br>
        ကျရောက်ရာဌာန — <strong>${loc.label}</strong>
        <span class="pill ${isGood ? 'good' : isCaution ? 'caution' : 'neutral'}" style="margin-left:6px;">${loc.groupLabel}</span>
        ${loc.isDirect ? `<br>${loc.station.meaning}` : `<br>ဤနက္ခတ်သည် <strong>${loc.fromStation.shortName}</strong> နှင့် <strong>${loc.toStation.shortName}</strong> အကူးဌာနတွင် တည်ရှိနေပါသည်။`}
        ${loc.vedhaWithAdhipati ? `<br><strong style="color:#8c1d40;">⚠ ဝေဒ သတိပြုချက် —</strong> ယခုနှစ်၏ အဓိပတိနက္ခတ် (${adh.adhipatiName}) သည် မိမိ၏ ဇနမနက္ခတ် (${starName}) နှင့် <strong>ဝေဒသင့်နေသောကြောင့်</strong> အဓိပတိနက္ခတ်ကို မကိုင်တွယ်သင့်ပါ။` : ''}
        ${isCaution ? `<br><strong>★ ယတြာချေ လျှို့ဝှက်ချက် —</strong> သီရိနက္ခတ် (<strong>${adh.thiriStation.nakName}</strong>) စန်းယှဉ်သောနေ့တွင် ဘုရား/စေတီ/ဘုန်းကြီးကျောင်း သန့်ရှင်းရေးကုသိုလ် အရင်လုပ်ပြီးမှ လိုအပ်သော ယတြာကို ချေပါ။` : ''}
      </div>
    `;
  }

  const overviewHtml = `
    <section class="overview-card is-vargottama">
      <div class="overview-top">
        <div>
          <p class="eyebrow">မြန်မာသက္ကရာဇ် ${toMM(adh.me)} ခုနှစ် · အဓိပတိစသော နက္ခတ် (၉) ဌာန</p>
          <h2>အဓိပတိနက္ခတ် — ${adh.adhipatiName} (${toMM(adh.adhipatiNum)} လုံးမြောက်)</h2>
        </div>
        <span class="pill good">♛ အတက် ၅ · အပုပ် ၄</span>
      </div>

      <div class="basis-chips">
        <span class="basis-chip">တွက်နည်း · <strong>${toMM(adh.me)} − ၁၂၀၀ = ${toMM(adh.diff1200)} → ÷ ၂၇ အကြွင်း ${toMM(adh.adhipatiRem)}</strong></span>
        <span class="basis-chip">သီရိနက္ခတ် · <strong>${adh.thiriStation.nakName}</strong></span>
        <span class="basis-chip">ယခု ကောဇာစန်း · <strong>${nowMoon.nakName} (${moonLoc.label})</strong></span>
        ${isMoonInAhtunRashi ? `<span class="basis-chip" style="border-color:var(--noble-line);background:var(--noble-bg);">★ <strong>ယခု စန်းသည် အထွန်းရာသီ (${adh.ahtun.rashiName}) တွင် ရောက်နေသည်</strong></span>` : ''}
      </div>

      <div class="slot-meta">
        <div class="slot-meta-row">
          <span class="slot-meta-label">သီရိနက္ခတ် (${adh.thiriStation.nakName}) စန်းယှဉ်ချိန် (အပုပ် ၄ ဌာန ယတြာ/ကုသိုလ်အတွက်)</span>
          <span class="slot-meta-val">${adh.thiriMoonWindow.isActiveNow ? '● ယခု စန်းယှဉ်နေသည် · ' : ''}${formatRange(adh.thiriMoonWindow.entry, adh.thiriMoonWindow.exit, false)}</span>
        </div>
      </div>

      ${janmaCardHtml}
    </section>
  `;

  const yadanaponHtml = `
    <section class="system-block" aria-labelledby="yadanapon-heading">
      <div class="system-block-header">
        <h3 id="yadanapon-heading">ရတနာပုံနက္ခတ်</h3>
      </div>
      <div class="system-block-body">
        <p>မြန်မာသက္ကရာဇ် ${toMM(adh.me)} ခုနှစ်၏ အဓိပတိနက္ခတ် <strong>${adh.adhipatiName}</strong> မှ မွေးနေ့အလိုက် တွက်ထားပါသည်။ မွေးနှစ်အတွက် သိလိုပါက မိမိမွေးသည့် မြန်မာသက္ကရာဇ်ကို ထည့်ပါ။</p>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">မွေးနေ့</th>
                <th scope="col">အဓိပတိမှ တွက်နည်း</th>
                <th scope="col">ရတနာပုံနက္ခတ်</th>
              </tr>
            </thead>
            <tbody>
              ${adh.yadanapon.map(({ dayName, offset, nakNum, nakName }) => `
                <tr>
                  <th scope="row">${dayName}</th>
                  <td>${offset === 0 ? 'အဓိပတိအတိုင်း' : `${toMM(adh.adhipatiNum)} ${offset < 0 ? '−' : '+'} ${toMM(Math.abs(offset))}`}</td>
                  <td><strong>${nakName}</strong> (${toMM(nakNum)})</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  const stationsTableHtml = `
    <section class="system-block">
      <div class="system-block-header">
        <h3>အဓိပတိစသော နက္ခတ် (၉) ဌာန နှင့် အကူးနက္ခတ် (၁၈) လုံး</h3>
        <span class="pill neutral">သီရိ (${toMM(adh.thiriStation.nakNum)}) + ၃ = အဓိပတိ (${toMM(adh.adhipatiNum)}) ✓</span>
      </div>
      <div class="system-block-body">
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>စဉ်</th>
                <th>ဌာနအမည်</th>
                <th>ကျရောက်သည့် နက္ခတ်</th>
                <th>အုပ်စု</th>
                <th>နောက်ဌာနသို့ အကူးနက္ခတ် (၂) လုံး</th>
                <th>အနက်အဓိပ္ပာယ်နှင့် အသုံးပြုပုံ</th>
              </tr>
            </thead>
            <tbody>
              ${adh.stations.map(st => {
                const isMoonHere = nowMoon.nakIndex === st.nakIndex;
                const isJanmaHere = state.adhipatiJanmaIdx === st.nakIndex;
                const isMoonInTrans = st.transitionIndices.includes(nowMoon.nakIndex);
                const isJanmaInTrans = state.adhipatiJanmaIdx !== null && st.transitionIndices.includes(state.adhipatiJanmaIdx);
                return `
                  <tr class="row-${st.group} ${isMoonHere || isJanmaHere ? 'is-active' : ''}">
                    <td class="nowrap"><strong>${toMM(st.order)}</strong></td>
                    <td class="nowrap">
                      <strong>${st.name}</strong><br>
                      <span class="hint">${st.analogy}</span>
                    </td>
                    <td class="nowrap">
                      <strong>${st.nakName}</strong> (${toMM(st.nakNum)})
                      ${isMoonHere ? '<br><span class="pill vargottama">● ယခုစန်း</span>' : ''}
                      ${isJanmaHere ? '<br><span class="pill wealth">★ ဇနမ</span>' : ''}
                    </td>
                    <td class="nowrap">
                      <span class="pill ${st.group}">${st.group === 'good' ? '✦ အတက်/အထွန်း' : '◇ အပုပ်'}</span>
                    </td>
                    <td>
                      <strong>${st.transitionNames.join('၊ ')}</strong><br>
                      <span class="hint">(${st.shortName} ⇄ ${st.nextStationShort} အကူး)</span>
                      ${isMoonInTrans ? '<br><span class="pill vargottama">● ယခုစန်း</span>' : ''}
                      ${isJanmaInTrans ? '<br><span class="pill wealth">★ ဇနမ</span>' : ''}
                    </td>
                    <td>${st.meaning}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  const fivefoldHtml = `
    <section class="system-block">
      <div class="system-block-header">
        <h3>မြန်မာသက္ကရာဇ် ${toMM(adh.me)} · အထွန်း (ME − ၄၉၈) နှင့် ပုတိ (ME − ၄၈၉) ငါးမျိုးစီ</h3>
      </div>
      <div class="system-block-body">
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>စစ်ဆေးသည့် အချက်</th>
                <th>အထွန်း (${toMM(adh.me)} − ၄၉၈ = ${toMM(adh.ahtun.rem)})</th>
                <th>ပုတိ (${toMM(adh.me)} − ၄၈၉ = ${toMM(adh.puti.rem)})</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>နက္ခတ် (÷ ၂၇)</strong></td>
                <td class="row-good"><strong>${adh.ahtun.nakName}နက္ခတ်</strong> <span class="hint">(အကြွင်း ${toMM(adh.ahtun.nakRem)} · အဓိပတိနှင့် အတူတူ)</span></td>
                <td class="row-caution"><strong>${adh.puti.nakName}နက္ခတ်</strong> <span class="hint">(အကြွင်း ${toMM(adh.puti.nakRem)})</span></td>
              </tr>
              <tr>
                <td><strong>ရာသီ (÷ ၁၂)</strong><br><span class="hint">၀=မိဿ ... ၁၁=မိန်</span></td>
                <td class="row-good">
                  <strong>${adh.ahtun.rashiName}ရာသီ</strong> <span class="hint">(အကြွင်း ${toMM(adh.ahtun.rashiRem)})</span><br>
                  <span class="hint">ဤရာသီသို့ တနင်္လာရောက်လာတိုင်း အင်မတန်ကောင်းသည်</span>
                </td>
                <td class="row-caution"><strong>${adh.puti.rashiName}ရာသီ</strong> <span class="hint">(အကြွင်း ${toMM(adh.puti.rashiRem)})</span></td>
              </tr>
              <tr>
                <td><strong>တိထိ (÷ ၁၅)</strong><br><span class="hint">၀=လပြည့်/လကွယ်</span></td>
                <td class="row-good"><strong>${adh.ahtun.tithiText}</strong> <span class="hint">(အကြွင်း ${toMM(adh.ahtun.tithiRem)})</span></td>
                <td class="row-caution"><strong>${adh.puti.tithiText}</strong> <span class="hint">(အကြွင်း ${toMM(adh.puti.tithiRem)})</span></td>
              </tr>
              <tr>
                <td><strong>ဂြိုဟ် (÷ ၈)</strong><br><span class="hint">၀=ရာဟု (စနေမယူရ)</span></td>
                <td class="row-good"><strong>${adh.ahtun.planetName}ဂြိုဟ်</strong> <span class="hint">(အကြွင်း ${toMM(adh.ahtun.planetRem)})</span></td>
                <td class="row-caution"><strong>${adh.puti.planetName}ဂြိုဟ်</strong> <span class="hint">(အကြွင်း ${toMM(adh.puti.planetRem)})</span></td>
              </tr>
              <tr>
                <td><strong>ရက် (÷ ၇)</strong><br><span class="hint">၀=စနေနေ့</span></td>
                <td class="row-good"><strong>${adh.ahtun.dayName}</strong> <span class="hint">(အကြွင်း ${toMM(adh.ahtun.dayRem)})</span></td>
                <td class="row-caution"><strong>${adh.puti.dayName}</strong> <span class="hint">(အကြွင်း ${toMM(adh.puti.dayRem)})</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  const notesHtml = `
    <section class="system-block">
      <div class="system-block-header">
        <h3>ဆရာမင်းနိုင်၏ ကျမ်းပါရှင်းလင်းချက်</h3>
      </div>
      <div class="system-block-body">
        <div class="notes-list">
          ${ADHIPATI_NOTES.map(n => `
            <article class="note-card">
              <h4>${n.title}</h4>
              <p>${n.body}</p>
            </article>
          `).join('')}
        </div>
      </div>
    </section>
  `;

  const results = {
    stations: overviewHtml + stationsTableHtml + notesHtml,
    yadanapon: yadanaponHtml,
    fivefold: fivefoldHtml,
  };
  out.innerHTML = results[state.adhipatiMode];
  $('adh-janma-field').hidden = state.adhipatiMode !== 'stations';
  // Update quick-year active pills
  document.querySelectorAll('#adh-quick-years button').forEach(btn => {
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.me) === adh.me));
  });
}

function formatFivefoldSummary(result) {
  return [result.nakName + 'နက္ခတ်', result.rashiName + 'ရာသီ', result.tithiText,
    result.planetName + 'ဂြိုဟ်', result.dayName].join(' · ');
}

function birthLunarDetails(instant) {
  const elongation = MoonPhase(instant);
  const waxing = elongation < 180;
  return {
    phase: waxing ? 'waxing' : 'waning',
    label: waxing ? 'လဆန်းပိုင်း' : 'လကွယ်ပိုင်း (လဆုတ်)',
    tithi: Math.floor((elongation % 180) / 12) + 1,
  };
}

function renderMahindaView() {
  const selection = $('mahinda-janma-star').value;
  $('mahinda-output').innerHTML = selection === '' ? '' : mahindaResultHtml(Number(selection));
}

function mahindaResultHtml(janmaIndex) {
  return `
    <section class="system-block">
      <div class="system-block-header">
        <h3>${NAKSHATRAS[janmaIndex]} ဇနမနက္ခတ်၏ မဟိန္ဒနက္ခတ်များ</h3>
      </div>
      <div class="system-block-body">
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col">ဇနမမှ ရေတွက်သည့်အလုံး</th>
                <th scope="col">မဟိန္ဒနက္ခတ်</th>
              </tr>
            </thead>
            <tbody>
              ${MAHINDA_POSITIONS.map(position => {
                const index = (janmaIndex + position - 1) % NAKSHATRAS.length;
                return `<tr><th scope="row">${toMM(position)} လုံးမြောက်</th><td>${NAKSHATRAS[index]}</td></tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

const ELEMENT_NAMES = ['ပထဝီဓာတ်', 'အာပေါဓာတ်', 'တေဇောဓာတ်', 'ဝါယောဓာတ်', 'အာကာသဓာတ်'];
const ELEMENT_PHASES = {
  waxing: {
    order: [0, 1, 2, 3, 4],
    friends: [[2, 3], [4, 3], [0, 4], [1, 0], [1, 2]],
    colors: ['အဖြူ', 'ရွှေရောင်', 'အနီ', 'အစိမ်း', 'အနက်'],
    directions: ['အရှေ့', 'တောင်', 'အနောက် သို့မဟုတ် မြောက်', 'မြောက် သို့မဟုတ် အရှေ့မြောက်', 'အလယ်ဗဟိုနှင့် အမိုးအကာမရှိသော နေရာများ'],
  },
  waning: {
    order: [4, 3, 2, 1, 0],
    friends: [[1, 3], [0, 4], [3, 4], [2, 0], [1, 2]],
    colors: ['အနက်', 'အနီ', 'ရွှေရောင်', 'အဖြူ', 'အစိမ်း'],
    directions: ['အရှေ့', 'မြောက်', 'တောင် သို့မဟုတ် အနောက်တောင်', 'အလယ်ဗဟိုနှင့် အမိုးအကာမရှိသော နေရာများ', 'အနောက်'],
  },
};

function renderElementsView() {
  const star = $('elements-janma-star').value;
  const phase = $('elements-phase').value;
  $('elements-output').innerHTML = star && phase ? elementsResultHtml(Number(star), phase) : '';
}

function elementsResultHtml(index, phaseName) {
  const phase = ELEMENT_PHASES[phaseName];
  // Reference bands are 1–5, 6–11, 12–16, 17–21, and 22–27.
  const band = [5, 11, 16, 21, 27].findIndex(end => index < end);
  const element = phase.order[band];
  const friends = phase.friends[element];
  const enemies = ELEMENT_NAMES.filter((_, i) => i !== element && !friends.includes(i));
  const rows = [
    ['မိတ်ဓာတ်', friends.map(i => ELEMENT_NAMES[i]).join('၊ ')],
    ['ရန်ဓာတ်', enemies.join('၊ ')],
    ['အရောင်', phase.colors[element]],
    ['အရပ်မျက်နှာ', phase.directions[element]],
  ];
  return `
    <section class="system-block">
      <div class="system-block-header">
        <h3>ဓာတ်ငါးပါး · ${ELEMENT_NAMES[element]}</h3>
      </div>
      <div class="system-block-body">
        <table class="data-table">
          <tbody>
            ${rows.map(([label, value]) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

const ISLANDS_27 = [
  ['အရှေ့ကျွန်း', [2, 3, 4, 5]],
  ['အရှေ့ကျွန်းနှင့်ဆိုင်သော မြစ်နက္ခတ်', [6, 8]],
  ['တောင်ကျွန်း', [9, 10, 11, 12]],
  ['တောင်ကျွန်းနှင့်ဆိုင်သော မြစ်နက္ခတ်', [13, 15]],
  ['အနောက်ကျွန်း', [16, 17, 18, 19]],
  ['အနောက်ကျွန်းနှင့်ဆိုင်သော မြစ်နက္ခတ်', [20, 23]],
  ['မြောက်ကျွန်း', [21, 24, 25, 26]],
  ['မြောက်ကျွန်းနှင့်ဆိုင်သော မြစ်နက္ခတ်', [1, 27]],
  ['မြင့်မိုရ်တောင်', [7, 14, 22]],
];

const ISLANDS_28 = [
  ['အရှေ့ကျွန်း', [1, 2, 3, 4]],
  ['အရှေ့ကျွန်းနှင့် မြင့်မိုရ်တောင်ကြား ပင်လယ်', [5, 27]],
  ['မြင့်မိုရ်တောင်', [6, 13, 20, 26]],
  ['တောင်ကျွန်းနှင့် မြင့်မိုရ်တောင်ကြား ပင်လယ်', [7, 12]],
  ['တောင်ကျွန်း', [8, 9, 10, 11]],
  ['အနောက်ကျွန်းနှင့် မြင့်မိုရ်တောင်ကြား ပင်လယ်', [14, 19, 21, 25]],
  ['အနောက်ကျွန်း', [15, 16, 17, 18]],
  ['မြောက်ကျွန်း', [28, 22, 23, 24]],
];

const ABHIJIT_START = 276 + 40 / 60;
const ABHIJIT_END = 280 + 53 / 60 + 20 / 3600;
const ISLAND_STAR_NAMES = [...NAKSHATRAS, 'အဘိဇိတ်'];

function islandGroup(groups, starNumber) {
  return groups.find(([, members]) => members.includes(starNumber))[0];
}

function islandResultHtml(moon) {
  const star27 = moon.nakIndex + 1;
  const star28 = moon.lon >= ABHIJIT_START && moon.lon < ABHIJIT_END ? 28 : star27;
  return `
    <section class="system-block">
      <div class="system-block-header"><h3>ကျွန်းနက္ခတ် · မွေးစဉ်စန်း</h3></div>
      <div class="system-block-body table-scroll">
        <table class="data-table">
          <thead><tr><th scope="col">မူ</th><th scope="col">နက္ခတ်</th><th scope="col">ကျရောက်ရာ</th></tr></thead>
          <tbody>
            <tr><th scope="row">၂၇ လုံးမူ</th><td>${ISLAND_STAR_NAMES[star27 - 1]}</td><td>${islandGroup(ISLANDS_27, star27)}</td></tr>
            <tr><th scope="row">၂၈ လုံးမူ</th><td>${ISLAND_STAR_NAMES[star28 - 1]}</td><td>${islandGroup(ISLANDS_28, star28)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderIslandsView() {
  const moon = state.natalResult?.natalChart.points[2];
  $('islands-output').innerHTML = moon
    ? islandResultHtml(moon)
    : '<p class="hint">မွေးဇာတာတွက်ပြီးပါက ကိုယ်ပိုင်ရလဒ် နှစ်မူလုံးကို ဒီနေရာမှာ ပြပါမည်။</p>';
  $('islands-reference').innerHTML = [[27, ISLANDS_27], [28, ISLANDS_28]].map(([total, groups]) => `
    <div class="table-scroll">
      <table class="data-table">
        <caption>${toMM(total)} လုံးမူ</caption>
        <thead><tr><th scope="col">အုပ်စု</th><th scope="col">နက္ခတ်များ</th></tr></thead>
        <tbody>
          ${groups.map(([group, members]) => `<tr><th scope="row">${group}</th><td>${members.map(number => ISLAND_STAR_NAMES[number - 1]).join('၊ ')}</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
  `).join('');
}

const RAVI_POSITIONS = [4, 6, 9, 10, 13, 20];

function raviResultHtml(title, sunLongitude, moonLongitude, context = '') {
  const sunIndex = Math.floor(sunLongitude * NAKSHATRAS.length / 360);
  const moonIndex = Math.floor(moonLongitude * NAKSHATRAS.length / 360);
  const position = (moonIndex - sunIndex + NAKSHATRAS.length) % NAKSHATRAS.length + 1;
  const active = RAVI_POSITIONS.includes(position);
  return `
    <section class="system-block">
      <div class="system-block-header">
        <h3>${title}</h3>
        <span class="pill ${active ? 'good' : 'neutral'}">${active ? 'ရဝိယုဂ် ရှိသည်' : 'ရဝိယုဂ် မရှိပါ'}</span>
      </div>
      <div class="system-block-body">
        ${context}
        <div class="basis-chips">
          <span class="basis-chip">နေစီးနက္ခတ် · <strong>${NAKSHATRAS[sunIndex]}</strong></span>
          <span class="basis-chip">စန်းနက္ခတ် · <strong>${NAKSHATRAS[moonIndex]}</strong></span>
          <span class="basis-chip">နေစီးမှ · <strong>${toMM(position)} လုံးမြောက်</strong></span>
        </div>
      </div>
    </section>
  `;
}

function renderRaviView() {
  const date = $('ravi-date').value;
  const city = $('ravi-city');
  const out = $('ravi-output');
  if (!date || city.value === '') {
    out.innerHTML = '';
    return;
  }

  try {
    const [year, month, day] = date.split('-').map(Number);
    parseDateParts(day, month, year);
    const midnight = mstToDate(year, month, day, 0, 0);
    const { town } = getTownBySelect(city);
    const sunrise = SearchRiseSet(Body.Sun, new Observer(town[3], town[4], 0), 1, midnight, 1)?.date;
    if (!sunrise || mstParts(sunrise).iso.slice(0, 10) !== date) {
      out.textContent = 'ရွေးထားသောရက်အတွက် နေထွက်ချိန် မတွေ့ပါ။';
      return;
    }

    const details = `<p>${escapeHtml(town[0])} · နေထွက်ချိန် ${formatMyanmarDateTime(sunrise, true)} (မြန်မာစံတော်ချိန်)</p>`;
    out.innerHTML = raviResultHtml('နေထွက်ချိန် ရဝိယုဂ်', planetSidereal('sun', sunrise),
      planetSidereal('moon', sunrise), details);
  } catch (error) {
    out.textContent = error instanceof Error ? error.message : String(error);
  }
}

function renderCatalogView() {
  const now = new Date();
  const currentMoon = computeTenPointChart(now).moonWindow;
  const q = state.catalogQuery.trim().toLowerCase();

  const filtered = NAKSHATRA_RULES.filter(r => {
    if (state.catalogFilter !== 'all' && r.power !== state.catalogFilter) return false;
    if (!q) return true;
    const padaText = r.padas.map(p => PADA_NAMES[p]).join(' ');
    const hay = `${r.index + 1} ${toMM(r.index + 1)} ${r.name} ${padaText} ${POWER_TYPES[r.power].name} ${r.text}`.toLowerCase();
    return hay.includes(q);
  });

  const listEl = $('catalog-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `<p class="hint">ရှာဖွေမှုနှင့် ကိုက်ညီသော နက္ခတ် မတွေ့ပါ။</p>`;
  } else {
    listEl.innerHTML = filtered.map(r => {
      const info = POWER_TYPES[r.power];
      const isMoonNow = currentMoon.nakIndex === r.index;
      const isMoonSpecialNow = isMoonNow && r.padas.includes(currentMoon.pada);
      return `
        <article class="entry power-${r.power} ${isMoonNow ? 'is-moon-now' : ''}">
          <div class="entry-heading">
            <span class="badge">${toMM(r.index + 1)}</span>
            <h4>${r.name}နက္ခတ်</h4>
            <span class="pill ${r.power}">${info.icon} ${info.shortLabel}</span>
          </div>
          <p><strong>အထူးပါဒ် —</strong> ${r.padas.map(p => PADA_NAMES[p]).join(' နှင့် ')}</p>
          <p class="hint">${r.text}</p>
          ${r.yatraNote ? `<p style="font-size:.84rem;color:var(--wealth-ink);">★ ${r.yatraNote}</p>` : ''}
          ${isMoonNow ? `<div style="margin-top:auto;"><span class="pill ${isMoonSpecialNow ? r.power : 'neutral'}">● ယခု ကောဇာစန်း စီးနေသည် (${currentMoon.padaName})</span></div>` : ''}
        </article>
      `;
    }).join('');
  }

  const guideEl = $('catalog-guide');
  guideEl.innerHTML = `
    <section class="gatha-card" style="margin-bottom: 18px;">
      <div class="controls-head">
        <h3>${GATHA_DATA.title}</h3>
        <button type="button" id="copy-gatha-btn" class="akha-edit" style="min-height: 38px; padding: 4px 14px;">ဂါထာ ကူးယူမည်</button>
      </div>
      <div class="gatha-lines">${GATHA_DATA.lines.join('<br>')}</div>
      <p class="hint">${GATHA_DATA.note}</p>
      <p id="copy-gatha-status" class="hint" role="status" hidden></p>
    </section>

    <section class="system-block">
      <div class="system-block-header">
        <h3><span class="system-num">✦</span> ဆရာမင်းနိုင်၏ ကျမ်းပါရှင်းလင်းချက်နှင့် အသုံးပြုနည်း</h3>
      </div>
      <div class="system-block-body">
        <div class="notes-list">
          ${AUTHOR_NOTES.map(n => `
            <article class="note-card">
              <h4>${n.title}</h4>
              <p>${n.body}</p>
            </article>
          `).join('')}
        </div>
      </div>
    </section>
  `;

  const copyBtn = $('copy-gatha-btn');
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const status = $('copy-gatha-status');
      try {
        await navigator.clipboard.writeText(GATHA_DATA.lines.join('\n'));
        status.textContent = 'ဂါထာကို ကူးယူပြီးပါပြီ။';
      } catch {
        status.textContent = 'ကူးယူ၍ မရပါ — ကိုယ်တိုင်ရွေးချယ် ကူးယူပါ။';
      }
      status.hidden = false;
    });
  }
}

// Saved Charts (localStorage)
function loadSavedCharts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveChartsList(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

function renderSavedDialog(query = '') {
  const list = loadSavedCharts();
  const q = query.trim().toLowerCase();
  const filtered = q
    ? list.filter(item => `${item.name} ${item.day}/${item.month}/${item.year} ${item.townName}`.toLowerCase().includes(q))
    : list;

  const statusEl = $('saved-status');
  const listEl = $('saved-list');

  if (list.length === 0) {
    statusEl.textContent = 'သိမ်းထားသော ဇာတာ မရှိသေးပါ။ မူလ + ကောဇာ စာမျက်နှာတွင် "ဇာတာသိမ်းမည်" ကို နှိပ်၍ သိမ်းနိုင်ပါသည်။';
    listEl.innerHTML = '';
    return;
  }
  statusEl.textContent = `စုစုပေါင်း ${toMM(filtered.length)} ခု ပြသထားပါသည်။`;

  listEl.innerHTML = filtered.map(item => `
    <div class="saved-item">
      <button type="button" class="saved-item-btn" data-open-id="${escapeHtml(item.id)}">
        ${escapeHtml(item.name || 'အမည်မထည့်ထားသော ဇာတာ')}
        <small>${toMM(`${item.day}/${item.month}/${item.year} · ${item.hour}:${item.minute}:${item.second} ${item.period}`)} · ${escapeHtml(item.townName || 'ရန်ကုန်')}</small>
      </button>
      <button type="button" class="saved-del" data-del-id="${escapeHtml(item.id)}">ဖျက်ရန်</button>
    </div>
  `).join('');

  listEl.querySelectorAll('[data-open-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = list.find(x => x.id === btn.dataset.openId);
      if (!target) return;
      $('natal-name').value = target.name || '';
      $('nt-b-day').value = target.day;
      $('nt-b-month').value = target.month;
      $('nt-b-year').value = target.year;
      $('nt-b-hour').value = target.hour;
      $('nt-b-minute').value = target.minute;
      $('nt-b-second').value = target.second || '00';
      $('nt-b-period').value = target.period;
      $('nt-city-search').value = '';
      populateTownSelect($('nt-city'), '', target.townIdx ?? DEFAULT_TOWN_INDEX);
      $('saved-dialog').close();
      navigateTo('natal');
      $('natal-form').requestSubmit();
    });
  });

  listEl.querySelectorAll('[data-del-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const next = list.filter(x => x.id !== btn.dataset.delId);
      saveChartsList(next);
      renderSavedDialog($('saved-search').value);
    });
  });
}

const YEARLY_TOOLS = {
  adhipati: { mode: 'stations', title: 'အဓိပတိ ၉ ဌာန' },
  yadanapon: { mode: 'yadanapon', title: 'ရတနာပုံနက္ခတ်' },
  fivefold: { mode: 'fivefold', title: 'အထွန်း / ပုတိ' },
};
const TOOL_SECTIONS = ['home', 'transit', 'natal', 'adhipati', 'mahinda', 'elements', 'islands', 'ravi', 'catalog'];

function navigateTo(view) {
  const hash = '#' + view;
  if (location.hash !== hash) location.hash = hash;
}

function switchView(nextView) {
  const yearly = Object.hasOwn(YEARLY_TOOLS, nextView) ? YEARLY_TOOLS[nextView] : null;
  const section = yearly ? 'adhipati' : nextView;
  state.view = nextView;
  TOOL_SECTIONS.forEach(view => {
    $(`view-${view}`).hidden = view !== section;
  });
  $('tool-navigation').hidden = section === 'home';

  if (yearly) {
    state.adhipatiMode = yearly.mode;
    $('yearly-tool-heading').textContent = yearly.title;
    renderAdhipatiView();
  }
  if (section === 'transit') renderTransitView();
  if (section === 'mahinda') renderMahindaView();
  if (section === 'elements') renderElementsView();
  if (section === 'islands') renderIslandsView();
  if (section === 'ravi') renderRaviView();
  if (section === 'catalog') renderCatalogView();

  const heading = $(`view-${section}`).querySelector('h1, h2');
  heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function syncToolRoute() {
  const route = location.hash.slice(1);
  switchView(TOOL_SECTIONS.includes(route) || Object.hasOwn(YEARLY_TOOLS, route) ? route : 'home');
}

function updateLiveClock() {
  const now = new Date();
  $('header-clock-text').textContent = `${formatMyanmarDate(now)} · ${formatMyanmarTime12(now, true)}`;
}

function init() {
  // Populate town selects
  populateTownSelect($('tr-city'), '', DEFAULT_TOWN_INDEX);
  populateTownSelect($('nt-city'), '', DEFAULT_TOWN_INDEX);
  const raviCity = $('ravi-city');
  const raviDate = $('ravi-date');
  populateTownSelect(raviCity, '', DEFAULT_TOWN_INDEX);
  raviDate.value = mstParts().iso.slice(0, 10);
  $('ravi-city-search').addEventListener('input', e => {
    populateTownSelect(raviCity, e.target.value, DEFAULT_TOWN_INDEX);
    renderRaviView();
  });
  raviCity.addEventListener('change', renderRaviView);
  raviDate.addEventListener('change', renderRaviView);
  $('ravi-form').addEventListener('submit', e => {
    e.preventDefault();
    renderRaviView();
  });

  // Populate Adhipati Janma Nakshatra dropdown
  const janmaOptions = NAKSHATRAS.map((n, i) =>
    `<option value="${i}">${toMM(i + 1)}။ ${n}နက္ခတ်</option>`,
  ).join('');
  $('adh-janma-star').innerHTML = '<option value="">မရွေးထားပါ (အားလုံးသာ ကြည့်မည်)</option>' + janmaOptions;
  const mahindaSelect = $('mahinda-janma-star');
  mahindaSelect.innerHTML = '<option value="">ဇနမနက္ခတ် ရွေးပါ</option>' + janmaOptions;
  mahindaSelect.addEventListener('change', renderMahindaView);
  const elementsSelect = $('elements-janma-star');
  elementsSelect.innerHTML = '<option value="">ဇနမနက္ခတ် ရွေးပါ</option>' + janmaOptions;
  elementsSelect.addEventListener('change', renderElementsView);
  $('elements-phase').addEventListener('change', renderElementsView);
  $('adh-me-year').value = String(state.adhipatiME);

  $('tr-city-search').addEventListener('input', e => {
    populateTownSelect($('tr-city'), e.target.value, DEFAULT_TOWN_INDEX);
    if (state.view === 'transit') renderTransitView();
  });
  $('tr-city').addEventListener('change', () => {
    if (state.view === 'transit') renderTransitView();
  });
  $('nt-city-search').addEventListener('input', e => {
    populateTownSelect($('nt-city'), e.target.value, DEFAULT_TOWN_INDEX);
  });

  // Home launcher and return button
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => navigateTo(btn.dataset.view));
  });

  // Transit mode select
  const modeSelect = $('transit-mode-select');
  modeSelect.addEventListener('change', () => {
    state.transitMode = modeSelect.value;
    const isCustom = state.transitMode === 'custom';
    $('transit-custom-fields').hidden = !isCustom;
    $('transit-actions').hidden = !isCustom;
    $('transit-error').textContent = '';
    if (isCustom && !$('tr-day').value) {
      fillPartsFromDate('tr', new Date());
    }
    if (!isCustom) {
      state.transitCustomInstant = null;
      renderTransitView();
    }
  });

  $('transit-now-btn').addEventListener('click', () => {
    modeSelect.value = 'live';
    state.transitMode = 'live';
    state.transitCustomInstant = null;
    $('transit-custom-fields').hidden = true;
    $('transit-actions').hidden = true;
    $('transit-error').textContent = '';
    renderTransitView();
  });

  $('transit-form').addEventListener('submit', e => {
    e.preventDefault();
    const errEl = $('transit-error');
    errEl.textContent = '';
    try {
      const { day, month, year } = parseDateParts($('tr-day').value, $('tr-month').value, $('tr-year').value);
      const { hour24, minute, second } = parse12Hour($('tr-hour').value, $('tr-minute').value, $('tr-second').value, $('tr-period').value);
      state.transitCustomInstant = mstToDate(year, month, day, hour24, minute, second);
      state.transitMode = 'custom';
      renderTransitView();
    } catch (err) {
      errEl.textContent = err.message;
    }
  });

  // Natal form
  $('natal-fill-now-btn').addEventListener('click', () => {
    fillPartsFromDate('nt-t', new Date());
  });

  function calculateNatal() {
    const errEl = $('natal-error');
    errEl.textContent = '';
    try {
      const bDate = parseDateParts($('nt-b-day').value, $('nt-b-month').value, $('nt-b-year').value);
      const bTime = parse12Hour($('nt-b-hour').value, $('nt-b-minute').value, $('nt-b-second').value, $('nt-b-period').value);
      const birthInstant = mstToDate(bDate.year, bDate.month, bDate.day, bTime.hour24, bTime.minute, bTime.second);

      const hasTransitInput = ['nt-t-day', 'nt-t-month', 'nt-t-year', 'nt-t-hour', 'nt-t-minute', 'nt-t-period']
        .some(id => $(id).value.trim() !== '');
      let transitInstant = new Date();
      if (hasTransitInput) {
        const tDate = parseDateParts($('nt-t-day').value, $('nt-t-month').value, $('nt-t-year').value);
        const tTime = parse12Hour($('nt-t-hour').value, $('nt-t-minute').value, $('nt-t-second').value, $('nt-t-period').value);
        transitInstant = mstToDate(tDate.year, tDate.month, tDate.day, tTime.hour24, tTime.minute, tTime.second);
      }

      const { town } = getTownBySelect($('nt-city'));
      const natalChart = computeTenPointChart(birthInstant, town[3], town[4]);
      const transitChart = computeTenPointChart(transitInstant, town[3], town[4]);

      const birthLunar = birthLunarDetails(birthInstant);
      const birthWeekday = new Date(Date.UTC(bDate.year, bDate.month - 1, bDate.day)).getUTCDay();
      const adh = computeAdhipatiSystem(approxMyanmarEra(transitInstant), transitInstant);
      state.adhipatiME = adh.me;
      $('adh-me-year').value = String(adh.me);
      state.adhipatiJanmaIdx = natalChart.points[2].nakIndex;
      $('adh-janma-star').value = String(state.adhipatiJanmaIdx);
      mahindaSelect.value = String(state.adhipatiJanmaIdx);
      elementsSelect.value = String(state.adhipatiJanmaIdx);
      $('elements-phase').value = birthLunar.phase;

      state.natalResult = {
        name: $('natal-name').value.trim(),
        birthInstant,
        transitInstant,
        town,
        natalChart,
        transitChart,
        birthLunar,
        birthWeekday,
        adh,
      };
      renderNatalResult();
    } catch (err) {
      errEl.textContent = err.message;
    }
  }

  const natalForm = $('natal-form');
  natalForm.addEventListener('submit', e => {
    e.preventDefault();
    calculateNatal();
  });
  for (const id of ['nt-b-day', 'nt-b-month', 'nt-b-year', 'nt-b-hour', 'nt-b-minute', 'nt-b-second', 'nt-b-period', 'nt-city']) {
    $(id).addEventListener('change', () => {
      if (natalForm.checkValidity()) calculateNatal();
    });
  }

  $('natal-save-btn').addEventListener('click', () => {
    const errEl = $('natal-error');
    errEl.textContent = '';
    try {
      const bDate = parseDateParts($('nt-b-day').value, $('nt-b-month').value, $('nt-b-year').value);
      parse12Hour($('nt-b-hour').value, $('nt-b-minute').value, $('nt-b-second').value, $('nt-b-period').value);
      const { idx, town } = getTownBySelect($('nt-city'));
      const list = loadSavedCharts();
      list.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: $('natal-name').value.trim() || `ဇာတာ (${toMM(`${bDate.day}/${bDate.month}/${bDate.year}`)})`,
        day: String(bDate.day).padStart(2, '0'),
        month: String(bDate.month).padStart(2, '0'),
        year: String(bDate.year),
        hour: $('nt-b-hour').value.trim(),
        minute: $('nt-b-minute').value.trim(),
        second: $('nt-b-second').value.trim() || '00',
        period: $('nt-b-period').value,
        townIdx: idx,
        townName: town[0],
      });
      saveChartsList(list.slice(0, 100));
      errEl.style.color = '#1a5c3d';
      errEl.textContent = 'ဇာတာကို သိမ်းဆည်းပြီးပါပြီ။';
      setTimeout(() => { errEl.style.color = ''; }, 3000);
    } catch (err) {
      errEl.style.color = '';
      errEl.textContent = 'သိမ်းဆည်းရန် မွေးသက္ကရာဇ်နှင့် မွေးချိန်ကို အရင်မှန်ကန်စွာ ဖြည့်ပါ — ' + err.message;
    }
  });

  // Adhipati form & controls
  function submitAdhipati() {
    const raw = fromMM($('adh-me-year').value).trim();
    const num = Number(raw);
    if (!Number.isInteger(num) || num < 500 || num > 3000) {
      $('adh-error').textContent = 'မြန်မာသက္ကရာဇ်ကို ၅၀၀ မှ ၃၀၀၀ အတွင်း မှန်ကန်စွာ ထည့်ပါ။';
      return;
    }
    state.adhipatiME = num;
    renderAdhipatiView();
  }

  $('adhipati-form').addEventListener('submit', e => {
    e.preventDefault();
    submitAdhipati();
  });

  $('adh-janma-star').addEventListener('change', e => {
    state.adhipatiJanmaIdx = e.target.value === '' ? null : Number(e.target.value);
    renderAdhipatiView();
  });

  document.querySelectorAll('#adh-quick-years button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.adhipatiME = Number(btn.dataset.me);
      $('adh-me-year').value = String(state.adhipatiME);
      renderAdhipatiView();
    });
  });

  // Saved Charts Dialog
  $('open-saved-btn').addEventListener('click', () => {
    $('saved-search').value = '';
    renderSavedDialog('');
    $('saved-dialog').showModal();
  });
  $('saved-search').addEventListener('input', e => {
    renderSavedDialog(e.target.value);
  });

  // Catalog search & filter
  $('catalog-search').addEventListener('input', e => {
    state.catalogQuery = e.target.value;
    renderCatalogView();
  });
  document.querySelectorAll('#catalog-filter-pills button').forEach(btn => {
    btn.addEventListener('click', () => {
      state.catalogFilter = btn.dataset.catFilter;
      document.querySelectorAll('#catalog-filter-pills button').forEach(b => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      renderCatalogView();
    });
  });

  // Start clock & initial render
  updateLiveClock();
  setInterval(updateLiveClock, 1000);
  setInterval(() => {
    if (state.view === 'transit' && state.transitMode === 'live') {
      renderTransitView();
    }
  }, 60000);

  window.addEventListener('hashchange', syncToolRoute);
  syncToolRoute();
}

document.addEventListener('DOMContentLoaded', init);
