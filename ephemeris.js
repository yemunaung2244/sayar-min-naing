import {
  Body,
  Ecliptic,
  EclipticGeoMoon,
  GeoVector,
  MakeTime,
  SiderealTime,
  SunPosition,
  e_tilt,
} from './astronomy-engine.js';
import {
  ADHIPATI_STATIONS,
  MYANMAR_PLANETS_MOD8,
  MYANMAR_WEEKDAYS_MOD7,
  NAKSHATRAS,
  NAKSHATRA_RULES,
  PADA_NAMES,
  POWER_TYPES,
  RASHIS,
  TEN_POINTS,
  evaluateNakshatraPada,
  isNakshatraVedha,
} from './data.js';

const NAKSHATRA_SPAN = 360 / 27;
const PADA_SPAN = 360 / 108; // 3° 20'
const RASHI_SPAN = 30;
const MYANMAR_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

// Sunday through Saturday. Weekday labels start with Saturday in MOD7.
const YADANAPON_OFFSETS = [-9, 0, -7, 2, 4, 6, -5];

export function toMM(value) {
  return String(value).replace(/[0-9]/g, d => MYANMAR_DIGITS[Number(d)]);
}

export function fromMM(value) {
  return String(value ?? '').replace(/[၀-၉]/g, d => String(MYANMAR_DIGITS.indexOf(d)));
}

export function normalizeDeg(deg) {
  return ((deg % 360) + 360) % 360;
}

// Mean Lahiri Ayanamsa (MinAstro exact formula)
export function lahiriAyanamsa(instant) {
  const centuries = (instant.getTime() - Date.UTC(2000, 0, 1, 12)) / 3155760000000;
  return 23.85675 + (5028.796195 * centuries + 1.1054348 * centuries ** 2) / 3600;
}

function meanRahuTropical(instant) {
  const T = (instant.getTime() - Date.UTC(2000, 0, 1, 12)) / 3155760000000;
  const lon = 125.04452 - 1934.136261 * T + 0.0020708 * T * T + (T * T * T) / 450000;
  return normalizeDeg(lon);
}

// Sidereal Ascendant (Lagna) — MinAstro janma.js exact formula
export function ascendantSidereal(instant, latitude, longitude) {
  const rad = Math.PI / 180;
  const sidereal = (SiderealTime(instant) * 15 + longitude) * rad;
  const tilt = e_tilt(MakeTime(instant)).tobl * rad;
  const tropical = Math.atan2(
    Math.cos(sidereal),
    -Math.sin(sidereal) * Math.cos(tilt) - Math.tan(latitude * rad) * Math.sin(tilt)
  ) / rad;
  return normalizeDeg(tropical - lahiriAyanamsa(instant));
}

export function planetTropical(id, instant) {
  switch (id) {
    case 'sun': return SunPosition(instant).elon;
    case 'moon': return EclipticGeoMoon(instant).lon;
    case 'mars': return Ecliptic(GeoVector(Body.Mars, instant, true)).elon;
    case 'mercury': return Ecliptic(GeoVector(Body.Mercury, instant, true)).elon;
    case 'jupiter': return Ecliptic(GeoVector(Body.Jupiter, instant, true)).elon;
    case 'venus': return Ecliptic(GeoVector(Body.Venus, instant, true)).elon;
    case 'saturn': return Ecliptic(GeoVector(Body.Saturn, instant, true)).elon;
    case 'rahu': return meanRahuTropical(instant);
    case 'ketu': return normalizeDeg(meanRahuTropical(instant) + 180);
    default: throw new RangeError('Unknown planet: ' + id);
  }
}

export function planetSidereal(id, instant, latitude = 16.8409, longitude = 96.1735) {
  if (id === 'lagna') return ascendantSidereal(instant, latitude, longitude);
  return normalizeDeg(planetTropical(id, instant) - lahiriAyanamsa(instant));
}

export function moonSidereal(instant) {
  return planetSidereal('moon', instant);
}

export function formatDMS(deg) {
  const totalSec = Math.round(deg * 3600);
  const d = Math.floor(totalSec / 3600);
  const rem = totalSec % 3600;
  const m = Math.floor(rem / 60);
  const s = rem % 60;
  return toMM(`${d}° ${String(m).padStart(2, '0')}' ${String(s).padStart(2, '0')}"`);
}

const mstPartsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Yangon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function mstParts(instant = new Date()) {
  const map = Object.fromEntries(
    mstPartsFmt.formatToParts(instant).map(({ type, value }) => [type, value])
  );
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour24: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
    iso: `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}`,
  };
}

export function mstToDate(year, month, day, hour24, minute, second = 0) {
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  const civil = new Date(iso + 'Z');
  if (!Number.isFinite(civil.getTime()) || civil.toISOString().slice(0, 19) !== iso) {
    throw new RangeError('ရက်စွဲနှင့် အချိန် မှန်ကန်မှုကို ပြန်စစ်ပါ။');
  }
  const offsets = new Set();
  for (const d of [-1, 0, 1]) {
    const probe = new Date(civil.getTime() + d * 86400000);
    offsets.add(Date.parse(mstParts(probe).iso + 'Z') - probe.getTime());
  }
  for (const offset of offsets) {
    const candidate = new Date(civil.getTime() - offset);
    if (mstParts(candidate).iso === iso) return candidate;
  }
  throw new RangeError('မြန်မာစံတော်ချိန်သို့ ပြောင်းလဲ၍ မရပါ။');
}

export function parse12Hour(hourStr, minStr, secStr, period) {
  const h = Number(fromMM(hourStr).trim());
  const m = Number(fromMM(minStr).trim());
  const s = secStr === '' || secStr == null ? 0 : Number(fromMM(secStr).trim());
  if (!Number.isInteger(h) || h < 1 || h > 12) throw new RangeError('နာရီကို ၁ မှ ၁၂ အတွင်း ထည့်ပါ။');
  if (!Number.isInteger(m) || m < 0 || m > 59) throw new RangeError('မိနစ်ကို ၀ မှ ၅၉ အတွင်း ထည့်ပါ။');
  if (!Number.isInteger(s) || s < 0 || s > 59) throw new RangeError('စက္ကန့်ကို ၀ မှ ၅၉ အတွင်း ထည့်ပါ။');
  if (period !== 'AM' && period !== 'PM') throw new RangeError('AM သို့မဟုတ် PM ရွေးပါ။');
  const hour24 = period === 'AM' ? (h === 12 ? 0 : h) : (h === 12 ? 12 : h + 12);
  return { hour24, minute: m, second: s };
}

export function parseDateParts(dayStr, monthStr, yearStr) {
  const day = Number(fromMM(dayStr).trim());
  const month = Number(fromMM(monthStr).trim());
  const year = Number(fromMM(yearStr).trim());
  if (!Number.isInteger(year) || year < 1900 || year > 2150) {
    throw new RangeError('နှစ်ကို ၁၉၀၀ မှ ၂၁၅၀ အတွင်း ထည့်ပါ။');
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError('လကို ၁ မှ ၁၂ အတွင်း ထည့်ပါ။');
  }
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    throw new RangeError('ရက်ကို ၁ မှ ၃၁ အတွင်း ထည့်ပါ။');
  }
  return { day, month, year };
}

export function formatMyanmarDate(instant) {
  const p = mstParts(instant);
  return toMM(`${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}/${p.year}`);
}

export function formatMyanmarTime12(instant, withSeconds = true) {
  const p = mstParts(instant);
  const period = p.hour24 >= 12 ? 'PM' : 'AM';
  const h12 = p.hour24 % 12 || 12;
  const base = withSeconds
    ? `${String(h12).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}:${String(p.second).padStart(2, '0')}`
    : `${String(h12).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  return `${toMM(base)} ${period}`;
}

export function formatMyanmarDateTime(instant, withSeconds = true) {
  return `${formatMyanmarDate(instant)} · ${formatMyanmarTime12(instant, withSeconds)}`;
}

export function formatRange(start, end, withSeconds = false) {
  const sp = mstParts(start);
  const ep = mstParts(end);
  const sameDay = sp.year === ep.year && sp.month === ep.month && sp.day === ep.day;
  if (sameDay) {
    return `${formatMyanmarDate(start)} · ${formatMyanmarTime12(start, withSeconds)} – ${formatMyanmarTime12(end, withSeconds)}`;
  }
  return `${formatMyanmarDateTime(start, withSeconds)} – ${formatMyanmarDateTime(end, withSeconds)}`;
}

export function formatDuration(ms) {
  if (ms <= 0) return '၀ မိနစ်';
  const totalMin = Math.round(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hrs = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  const parts = [];
  if (days > 0) parts.push(`${toMM(days)} ရက်`);
  if (hrs > 0) parts.push(`${toMM(hrs)} နာရီ`);
  if (mins > 0 || parts.length === 0) parts.push(`${toMM(mins)} မိနစ်`);
  return parts.join(' ');
}

function signedAngleDiff(a, b) {
  let d = ((a - b) % 360 + 360) % 360;
  if (d >= 180) d -= 360;
  return d;
}

export function isPlanetRetrograde(id, instant) {
  if (id === 'lagna' || id === 'sun' || id === 'moon') return false;
  if (id === 'rahu' || id === 'ketu') return true;
  const dt = 6 * 3600000;
  const lon1 = planetSidereal(id, new Date(instant.getTime() - dt));
  const lon2 = planetSidereal(id, new Date(instant.getTime() + dt));
  return signedAngleDiff(lon2, lon1) < 0;
}

export function findMoonCrossing(targetDeg, refInstant) {
  const target = normalizeDeg(targetDeg);
  const refLon = moonSidereal(refInstant);
  const diff = signedAngleDiff(target, refLon);
  const avgDegPerMs = 13.176358 / 86400000;
  let guess = refInstant.getTime() + diff / avgDegPerMs;

  for (let i = 0; i < 4; i++) {
    const lon = moonSidereal(new Date(guess));
    const err = signedAngleDiff(target, lon);
    if (Math.abs(err) < 0.00001) break;
    guess += err / avgDegPerMs;
  }

  let lo = guess - 30 * 60000;
  let hi = guess + 30 * 60000;
  while (signedAngleDiff(moonSidereal(new Date(lo)), target) > 0) lo -= 30 * 60000;
  while (signedAngleDiff(moonSidereal(new Date(hi)), target) < 0) hi += 30 * 60000;

  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (signedAngleDiff(moonSidereal(new Date(mid)), target) < 0) lo = mid;
    else hi = mid;
  }
  return new Date(Math.round((lo + hi) / 2));
}

export function moonPadaWindow(instant) {
  const lon = moonSidereal(instant);
  const quarter = Math.floor(lon / PADA_SPAN);
  const startDeg = quarter * PADA_SPAN;
  const endDeg = normalizeDeg((quarter + 1) * PADA_SPAN);
  const entry = findMoonCrossing(startDeg, instant);
  const exit = findMoonCrossing(endDeg, instant);
  const nakIndex = Math.floor(quarter / 4);
  const pada = (quarter % 4) + 1;
  const progress = Math.max(0, Math.min(100, ((instant.getTime() - entry.getTime()) / (exit.getTime() - entry.getTime())) * 100));
  return {
    quarter,
    nakIndex,
    nakName: NAKSHATRAS[nakIndex],
    pada,
    padaName: PADA_NAMES[pada],
    entry,
    exit,
    progress,
    evaluation: evaluateNakshatraPada(nakIndex, pada),
  };
}

// Compute all 10 points (Lagna + 9 Grahas) for a given instant & location
export function computeTenPointChart(instant, latitude = 16.8409, longitude = 96.1735) {
  const points = TEN_POINTS.map(pt => {
    const lon = planetSidereal(pt.id, instant, latitude, longitude);
    const rashiIndex = Math.floor(lon / RASHI_SPAN);
    const degInRashi = lon - rashiIndex * RASHI_SPAN;
    const quarter = Math.floor(lon / PADA_SPAN);
    const nakIndex = Math.floor(quarter / 4);
    const pada = (quarter % 4) + 1;
    const evaluation = evaluateNakshatraPada(nakIndex, pada);
    const retrograde = isPlanetRetrograde(pt.id, instant);
    return {
      ...pt,
      lon,
      rashiIndex,
      rashiName: RASHIS[rashiIndex],
      degInRashi,
      nakIndex,
      nakName: NAKSHATRAS[nakIndex],
      pada,
      padaName: PADA_NAMES[pada],
      retrograde,
      evaluation,
    };
  });

  const summary = {
    vargottama: points.filter(p => p.evaluation?.power === 'vargottama'),
    noble: points.filter(p => p.evaluation?.power === 'noble'),
    wealth: points.filter(p => p.evaluation?.power === 'wealth'),
    totalSpecial: points.filter(p => Boolean(p.evaluation)).length,
  };

  return {
    instant,
    latitude,
    longitude,
    points,
    summary,
    moonWindow: moonPadaWindow(instant),
  };
}

// Generate upcoming Moon special Pada windows (merges adjacent padas of the same Nakshatra & power)
export function computeUpcomingMoonWindows(startInstant, days = 14) {
  const endMs = startInstant.getTime() + days * 86400000;
  const avgPadaMs = (PADA_SPAN / 13.176358) * 86400000;
  const results = [];

  let current = moonPadaWindow(startInstant);
  let guard = 0;

  while (current.entry.getTime() < endMs && guard < 160) {
    guard++;
    const rule = NAKSHATRA_RULES[current.nakIndex];
    if (rule && rule.padas.includes(current.pada)) {
      const last = results[results.length - 1];
      if (
        last &&
        last.nakIndex === current.nakIndex &&
        last.power === rule.power &&
        Math.abs(current.entry.getTime() - last.exit.getTime()) < 5000
      ) {
        last.padas.push(current.pada);
        last.exit = current.exit;
      } else {
        results.push({
          nakIndex: current.nakIndex,
          nakName: current.nakName,
          padas: [current.pada],
          power: rule.power,
          powerInfo: POWER_TYPES[rule.power],
          rule,
          entry: current.entry,
          exit: current.exit,
          isActiveNow: startInstant.getTime() >= current.entry.getTime() && startInstant.getTime() < current.exit.getTime(),
        });
      }
    }

    const nextProbe = new Date(current.exit.getTime() + Math.min(20 * 60000, avgPadaMs * 0.25));
    current = moonPadaWindow(nextProbe);
  }

  return results;
}

// ============================================================================
// အဓိပတိစသော နက္ခတ် (၉) ဌာန နှင့် အထွန်း / ပုတိ (မြန်မာသက္ကရာဇ်) တွက်ချက်မှု
// ============================================================================

export function approxMyanmarEra(instant = new Date()) {
  const p = mstParts(instant);
  if (p.month < 4 || (p.month === 4 && p.day < 17)) {
    return p.year - 639;
  }
  return p.year - 638;
}

function posMod(n, m) {
  return ((n % m) + m) % m;
}

function computeFivefoldFromRemainder(rem) {
  const nakRem = posMod(rem, 27);
  const nakNum = nakRem === 0 ? 27 : nakRem; // 1..27
  const nakIndex = nakNum - 1;               // 0..26

  // ရှေးမြန်မာ့မူ: မိဿ = 0, ပြိဿ = 1 ... မိန် = 11
  const rashiIndex = posMod(rem, 12);

  // တိထိ: 1..14 = လဆန်း/လဆုတ် r ရက်, 0 = လပြည့် / လကွယ် တိထိ
  const tithiRem = posMod(rem, 15);
  const tithiText = tithiRem === 0
    ? 'လပြည့် / လကွယ် တိထိ (၁၅ လုံး)'
    : `လဆန်း / လဆုတ် ${toMM(tithiRem)} ရက် တိထိ`;

  // ဂြိုဟ် (÷ ၈): 0 = ရာဟု (စနေမယူရ)
  const planetRem = posMod(rem, 8);
  const planetName = MYANMAR_PLANETS_MOD8[planetRem];

  // ရက် (÷ ၇): 0 = စနေ, 1 = တနင်္ဂနွေ ... 6 = သောကြာ
  const dayRem = posMod(rem, 7);
  const dayName = MYANMAR_WEEKDAYS_MOD7[dayRem];

  return {
    rem,
    nakRem,
    nakNum,
    nakIndex,
    nakName: NAKSHATRAS[nakIndex],
    rashiRem: rashiIndex,
    rashiIndex,
    rashiName: RASHIS[rashiIndex],
    tithiRem,
    tithiText,
    planetRem,
    planetName,
    dayRem,
    dayName,
  };
}

// Next Moon transit window for a specific Nakshatra index (0..26)
export function findNextMoonNakshatraWindow(targetNakIndex, refInstant = new Date()) {
  const startDeg = targetNakIndex * NAKSHATRA_SPAN;
  const endDeg = normalizeDeg((targetNakIndex + 1) * NAKSHATRA_SPAN);
  const refLon = moonSidereal(refInstant);
  const currentNak = Math.floor(refLon / NAKSHATRA_SPAN);

  if (currentNak === targetNakIndex) {
    const entry = findMoonCrossing(startDeg, refInstant);
    const exit = findMoonCrossing(endDeg, refInstant);
    return { entry, exit, isActiveNow: true };
  }

  let forwardDeg = normalizeDeg(startDeg - refLon);
  if (forwardDeg < 0.01) forwardDeg += 360;
  const approxEntry = new Date(refInstant.getTime() + (forwardDeg / 13.176358) * 86400000);
  const entry = findMoonCrossing(startDeg, approxEntry);
  const approxExit = new Date(entry.getTime() + (NAKSHATRA_SPAN / 13.176358) * 86400000);
  const exit = findMoonCrossing(endDeg, approxExit);
  return { entry, exit, isActiveNow: false };
}

export function computeAdhipatiSystem(meYear, refInstant = new Date()) {
  const me = Number(meYear);
  if (!Number.isInteger(me) || me < 500 || me > 3000) {
    throw new RangeError('မြန်မာသက္ကရာဇ်ကို ၅၀၀ မှ ၃၀၀၀ အတွင်း ထည့်ပါ။');
  }

  const diff1200 = me - 1200;
  const adhipatiRem = posMod(diff1200, 27);
  const adhipatiNum = adhipatiRem === 0 ? 27 : adhipatiRem; // 1..27
  const adhipatiIndex = adhipatiNum - 1;                    // 0..26

  const yadanapon = YADANAPON_OFFSETS.map((offset, day) => {
    const nakIndex = posMod(adhipatiIndex + offset, NAKSHATRAS.length);
    return {
      dayName: MYANMAR_WEEKDAYS_MOD7[(day + 1) % 7],
      offset,
      nakNum: nakIndex + 1,
      nakName: NAKSHATRAS[nakIndex],
    };
  });

  const stations = ADHIPATI_STATIONS.map((st, i) => {
    const nakIndex = (adhipatiIndex + st.offset) % 27;
    const nakNum = nakIndex + 1;
    const nextStation = ADHIPATI_STATIONS[(i + 1) % 9];
    const transitionIndices = [(nakIndex + 1) % 27, (nakIndex + 2) % 27];
    return {
      ...st,
      nakIndex,
      nakNum,
      nakName: NAKSHATRAS[nakIndex],
      nextStationShort: nextStation.shortName,
      transitionIndices,
      transitionNames: transitionIndices.map(idx => NAKSHATRAS[idx]),
    };
  });

  function locateNakshatra(nakIndex) {
    const rel = posMod(nakIndex - adhipatiIndex, 27);
    const stationIdx = Math.floor(rel / 3);
    const step = rel % 3;
    const st = stations[stationIdx];
    const nextSt = stations[(stationIdx + 1) % 9];
    const vedhaWithAdhipati = isNakshatraVedha(nakIndex, adhipatiIndex);
    if (step === 0) {
      return {
        isDirect: true,
        station: st,
        label: st.name,
        group: st.group,
        groupLabel: st.groupLabel,
        vedhaWithAdhipati,
      };
    }
    return {
      isDirect: false,
      fromStation: st,
      toStation: nextSt,
      label: `${st.shortName} ⇄ ${nextSt.shortName} အကူး`,
      group: 'transition',
      groupLabel: 'အကူးဌာန',
      vedhaWithAdhipati,
    };
  }

  const ahtun = computeFivefoldFromRemainder(me - 498);
  const puti = computeFivefoldFromRemainder(me - 489);
  const thiriStation = stations[8];
  const thiriMoonWindow = findNextMoonNakshatraWindow(thiriStation.nakIndex, refInstant);

  return {
    me,
    diff1200,
    adhipatiRem,
    adhipatiNum,
    adhipatiIndex,
    adhipatiName: NAKSHATRAS[adhipatiIndex],
    yadanapon,
    stations,
    thiriStation,
    thiriMoonWindow,
    ahtun,
    puti,
    locateNakshatra,
  };
}
