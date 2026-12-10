// 출조 페이지 계산 로직 (브라우저·Node 공용)
(function (root) {
  'use strict';

  const KST = 9 * 3600 * 1000;
  const DAY = 86400000;
  const rad = d => d * Math.PI / 180;

  // ---- 음력 날짜 (Meeus 삭(朔) 계산, 오차 수 분) ----
  function newMoonJDE(k) {
    const T = k / 1236.85;
    const E = 1 - 0.002516 * T - 0.0000074 * T * T;
    const M = rad(2.5534 + 29.1053567 * k - 0.0000014 * T * T);
    const Mp = rad(201.5643 + 385.81693528 * k + 0.0107582 * T * T);
    const F = rad(160.7108 + 390.67050284 * k - 0.0016118 * T * T);
    const Om = rad(124.7746 - 1.56375588 * k + 0.0020672 * T * T);
    let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T;
    jde += -0.40720 * Math.sin(Mp) + 0.17241 * E * Math.sin(M) + 0.01608 * Math.sin(2 * Mp)
      + 0.01039 * Math.sin(2 * F) + 0.00739 * E * Math.sin(Mp - M) - 0.00514 * E * Math.sin(Mp + M)
      + 0.00208 * E * E * Math.sin(2 * M) - 0.00111 * Math.sin(Mp - 2 * F) - 0.00057 * Math.sin(Mp + 2 * F)
      + 0.00056 * E * Math.sin(2 * Mp + M) - 0.00042 * Math.sin(3 * Mp) + 0.00042 * E * Math.sin(M + 2 * F)
      + 0.00038 * E * Math.sin(M - 2 * F) - 0.00024 * E * Math.sin(2 * Mp - M) - 0.00017 * Math.sin(Om);
    return jde;
  }
  const jdToMs = jd => (jd - 2440587.5) * DAY;
  const kstDayIndex = ms => Math.floor((ms + KST) / DAY); // KST 기준 날짜 번호

  // dateStr: 'YYYY-MM-DD' (KST) → 음력 일(1~30)
  function lunarDay(dateStr) {
    const dayIdx = Math.floor(Date.parse(dateStr + 'T00:00:00Z') / DAY);
    const jdNoon = dayIdx + 2440587.5 + 0.5;
    let k = Math.floor((jdNoon - 2451550.09766) / 29.530588861);
    for (let i = 0; i < 3; i++) {
      if (kstDayIndex(jdToMs(newMoonJDE(k + 1))) <= dayIdx) k++;
      else if (kstDayIndex(jdToMs(newMoonJDE(k))) > dayIdx) k--;
    }
    return dayIdx - kstDayIndex(jdToMs(newMoonJDE(k))) + 1;
  }

  // 서해 7물때식: 음력 1·16일 = 7물, 8·23일 = 조금, 9·24일 = 무시
  const MULTTAE = ['7물', '8물', '9물', '10물', '11물', '12물', '13물', '조금', '무시', '1물', '2물', '3물', '4물', '5물', '6물'];
  function multtae(ld) {
    const name = MULTTAE[(ld - 1) % 15];
    const i = (ld - 1) % 15;
    const kind = (i <= 3 || i === 14) ? '사리' : (i >= 6 && i <= 9) ? '조금' : '중간';
    return { name, kind };
  }

  // ---- 만조·간조 찾기 (시간별 해수면 → 극값, 포물선 보간) ----
  function tideExtremes(times, levels) {
    const out = [];
    for (let i = 1; i < levels.length - 1; i++) {
      const a = levels[i - 1], b = levels[i], c = levels[i + 1];
      if (a == null || b == null || c == null) continue;
      const isHigh = b > a && b >= c, isLow = b < a && b <= c;
      if (!isHigh && !isLow) continue;
      const den = a - 2 * b + c;
      const off = den !== 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / den)) : 0;
      const t = Date.parse(times[i] + ':00+09:00') + off * 3600000;
      const h = b - 0.25 * (a - c) * off;
      out.push({ type: isHigh ? '만조' : '간조', t, h });
    }
    return out;
  }

  const fmtHM = ms => { const d = new Date(ms + KST); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };

  // ---- 하루 요약 + 출조 점수 ----
  function scoreDay(day, spot) {
    const parts = [];
    const add = (label, pts, max, note) => parts.push({ label, pts, max, note });

    const w = day.windMax;
    add('바람', w == null ? 0 : w <= 4 ? 35 : w <= 6 ? 28 : w <= 8 ? 16 : w <= 10 ? 6 : 0, 35,
      w == null ? '자료 없음' : `최대 ${w.toFixed(1)}m/s`);

    const wv = day.waveMax;
    add('파도', wv == null ? 10 : wv <= 0.5 ? 20 : wv <= 1 ? 14 : wv <= 1.5 ? 6 : 0, 20,
      wv == null ? '자료 없음(연안)' : `최대 ${wv.toFixed(1)}m`);

    const s = day.sst;
    add('수온', s == null ? 8 : s >= 16 ? 20 : s >= 14 ? 16 : s >= 12 ? 10 : s >= 10 ? 4 : 0, 20,
      s == null ? '자료 없음' : `${s.toFixed(1)}℃`);

    const p = day.rainProb;
    add('비', p == null ? 5 : p <= 20 ? 10 : p <= 50 ? 6 : p <= 70 ? 2 : 0, 10,
      p == null ? '자료 없음' : `강수확률 ${p}%`);

    const tx = day.tMax;
    add('기온', tx == null ? 2 : tx >= 10 ? 5 : tx >= 5 ? 3 : 0, 5,
      tx == null ? '자료 없음' : `${day.tMin.toFixed(0)}~${tx.toFixed(0)}℃`);

    // 물때 적합: 포인트별로 노리는 물(간조/만조)이 낮 시간(일출+1h ~ 일몰-1h)에 오는지
    const want = spot.tideWant; // '간조' | '만조'
    const ok = day.extremes.find(e => e.type === want && e.t >= day.sunrise + 3600000 && e.t <= day.sunset - 3600000);
    add('물때', ok ? 10 : 3, 10, ok ? `낮 ${want} ${fmtHM(ok.t)}` : `낮 시간 ${want} 없음`);

    const total = parts.reduce((a, b) => a + b.pts, 0);
    const grade = total >= 80 ? ['출조 추천', 'g4'] : total >= 60 ? ['괜찮음', 'g3'] : total >= 40 ? ['애매', 'g2'] : ['비추천', 'g1'];
    return { total, parts, grade: grade[0], cls: grade[1] };
  }

  // Open-Meteo 응답 → 날짜별 요약
  function summarize(wx, marine, spot) {
    const days = [];
    const H = wx.hourly, MH = marine && marine.hourly ? marine.hourly : null;
    wx.daily.time.forEach((date, di) => {
      const sunrise = Date.parse(wx.daily.sunrise[di] + ':00+09:00');
      const sunset = Date.parse(wx.daily.sunset[di] + ':00+09:00');
      const inDay = (iso) => { const t = Date.parse(iso + ':00+09:00'); return t >= sunrise && t <= sunset; };
      const pick = (arr, times) => arr ? arr.filter((v, i) => v != null && times[i].startsWith(date) && inDay(times[i])) : [];
      const winds = pick(H.wind_speed_10m, H.time);
      const gusts = pick(H.wind_gusts_10m, H.time);
      const temps = H.temperature_2m.filter((v, i) => v != null && H.time[i].startsWith(date));
      const rains = pick(H.precipitation_probability, H.time);
      const waves = MH ? pick(MH.wave_height, MH.time) : [];
      const ssts = MH ? MH.sea_surface_temperature.filter((v, i) => v != null && MH.time[i].startsWith(date)) : [];
      // 만조·간조는 앞뒤 날 자료까지 써서 찾은 뒤 해당 날짜만 남김
      const ext = MH ? tideExtremes(MH.time, MH.sea_level_height_msl).filter(e => new Date(e.t + KST).toISOString().slice(0, 10) === date) : [];
      const tideIdx = MH ? MH.time.map((t, i) => t.startsWith(date) ? i : -1).filter(i => i >= 0) : [];
      const ld = lunarDay(date);
      const day = {
        date, sunrise, sunset,
        windMax: winds.length ? Math.max(...winds) : null,
        gustMax: gusts.length ? Math.max(...gusts) : null,
        windDir: dominantDir(H, date, inDay),
        tMax: temps.length ? Math.max(...temps) : null,
        tMin: temps.length ? Math.min(...temps) : null,
        rainProb: rains.length ? Math.max(...rains) : null,
        waveMax: waves.length ? Math.max(...waves) : null,
        sst: ssts.length ? ssts.reduce((a, b) => a + b, 0) / ssts.length : null,
        extremes: ext,
        tide: tideIdx.map(i => ({ t: Date.parse(MH.time[i] + ':00+09:00'), h: MH.sea_level_height_msl[i] })),
        lunar: ld, mul: multtae(ld)
      };
      day.score = scoreDay(day, spot);
      days.push(day);
    });
    return days;
  }

  function dominantDir(H, date, inDay) {
    let x = 0, y = 0;
    H.wind_direction_10m.forEach((d, i) => {
      if (d == null || !H.time[i].startsWith(date) || !inDay(H.time[i])) return;
      const s = H.wind_speed_10m[i] || 0; x += s * Math.sin(rad(d)); y += s * Math.cos(rad(d));
    });
    if (!x && !y) return null;
    const deg = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
    return ['북', '북동', '동', '남동', '남', '남서', '서', '북서'][Math.round(deg / 45) % 8] + '풍';
  }

  const api = { lunarDay, multtae, tideExtremes, summarize, scoreDay, fmtHM };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FishCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
