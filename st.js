// 내 매매법: 슈퍼트렌드(일봉 ATR10 RMA × 3.5, hl2) + 자동 지지·저항 구간(트레이딩뷰 "자동 지지·저항 · 확정 이력" 지표와 같은 규칙)
// 입력은 계산 서버가 주는 일봉 묶음 T.series {t,o,h,l,c,e20,e50,e200,cci, v(거래량, v9부터)}
(() => {
const ST_N = 10, ST_M = 3.5;
const ZN = { pivotLen: 3, lookback: 300, reactionAtr: 0.7, mergeAtr: 0.6, minTouches: 2, minZoneAtr: 0.2 };

function rmaArr(x, n) { // 트레이딩뷰 ta.rma: 처음 n개 단순평균으로 시작
  const out = Array(x.length).fill(null); let s = 0, k = 0;
  for (let i = 0; i < x.length; i++) {
    if (x[i] == null) continue;
    if (k < n) { s += x[i]; k++; if (k === n) out[i] = s / n; continue; }
    out[i] = (out[i - 1] * (n - 1) + x[i]) / n;
  }
  return out;
}
function trArr(S) { return S.c.map((c, i) => i === 0 ? S.h[0] - S.l[0] : Math.max(S.h[i] - S.l[i], Math.abs(S.h[i] - S.c[i - 1]), Math.abs(S.l[i] - S.c[i - 1]))); }

// 트레이딩뷰 기본 Supertrend 스크립트와 같은 계산 (Change ATR Calculation Method 켬 = RMA)
function supertrend(S, n = ST_N, m = ST_M) {
  const N = S.c.length, atr = rmaArr(trArr(S), n), line = Array(N).fill(null), trend = Array(N).fill(null);
  let up1 = null, dn1 = null, tr = 1;
  for (let i = 0; i < N; i++) {
    if (atr[i] == null) continue;
    const src = (S.h[i] + S.l[i]) / 2;
    let up = src - m * atr[i], dn = src + m * atr[i];
    const pu = up1 ?? up, pd = dn1 ?? dn;
    if (i > 0 && S.c[i - 1] > pu) up = Math.max(up, pu);
    if (i > 0 && S.c[i - 1] < pd) dn = Math.min(dn, pd);
    tr = tr === -1 && S.c[i] > pd ? 1 : tr === 1 && S.c[i] < pu ? -1 : tr;
    trend[i] = tr; line[i] = tr === 1 ? up : dn; up1 = up; dn1 = dn;
  }
  return { line, trend, atr };
}

// ── 자동 지지·저항 구간 ──
// 고점·저점(좌우 3봉) 중 확인 길이 안에 0.7 ATR 이상 밀리거나 반등한 것만 기록 → 0.6 ATR 안의 것을 한 가격대로 묶음
// 구간은 꼬리+몸통: 고점은 몸통 윗변~윗꼬리 끝, 저점은 아랫꼬리 끝~몸통 아랫변. 선은 구간 가운데.
// 강도 = Σ(반응일 거래량 ÷ 20일 평균, 0.5~2.5) × (최근 1 → 300봉 전 0.5)
const starOf = s => s < 1.2 ? 1 : s < 2 ? 2 : s < 3 ? 3 : s < 4.5 ? 4 : 5;
function zones(S) {
  const N = S.c.length, P = ZN.pivotLen, atr = rmaArr(trArr(S), 14), lastAtr = atr[N - 1];
  if (N < 30 || !lastAtr) return null;
  const hasV = Array.isArray(S.v) && S.v.some(x => x > 0);
  const avgV = i => { if (!hasV || i < 19) return null; let s = 0; for (let k = i - 19; k <= i; k++) s += S.v[k] || 0; return s / 20; };
  const start = Math.max(P, N - ZN.lookback), pv = [];
  for (let i = start; i <= N - 1 - P; i++) {
    const a = atr[i]; if (!a) continue;
    let isH = true, isL = true;
    for (let k = i - P; k <= i + P; k++) { if (k === i) continue;
      if (k < i ? S.h[k] >= S.h[i] : S.h[k] > S.h[i]) isH = false;
      if (k < i ? S.l[k] <= S.l[i] : S.l[k] < S.l[i]) isL = false; }
    const fl = Math.min(...S.l.slice(i + 1, i + 1 + P)), fh = Math.max(...S.h.slice(i + 1, i + 1 + P));
    const av = avgV(i), vw = av ? Math.min(2.5, Math.max(0.5, (S.v[i] || 0) / av)) : 1;
    const rw = 1 - 0.5 * Math.min(1, (N - 1 - i) / ZN.lookback);
    const body = [Math.min(S.o[i], S.c[i]), Math.max(S.o[i], S.c[i])];
    if (isH && S.h[i] - fl >= ZN.reactionAtr * a) pv.push({ i, hi: true, lo: body[1], top: S.h[i], w: vw * rw });
    if (isL && fh - S.l[i] >= ZN.reactionAtr * a && !(isH && S.l[i] === S.h[i])) pv.push({ i, hi: false, lo: S.l[i], top: body[0], w: vw * rw });
  }
  if (!pv.length) return { above: [], below: [], atr: lastAtr };
  for (const p of pv) p.p = (p.lo + p.top) / 2;
  // 가격 순으로 묶기
  const width = Math.max(lastAtr * ZN.mergeAtr, 1e-9), groups = [];
  for (const p of [...pv].sort((x, y) => x.p - y.p)) {
    if (!groups.length || p.p - groups[groups.length - 1].first > width) groups.push({ first: p.p, mem: [] });
    groups[groups.length - 1].mem.push(p); p.g = groups.length - 1;
  }
  // 시간 순으로 반응 횟수 (같은 파동 안 겹친 고점·저점은 1회)
  let lastHiG = -1, lastLoG = -1;
  for (const g of groups) Object.assign(g, { touches: 0, highs: 0, lows: 0, score: 0, los: 0, tops: 0, latest: null });
  for (const p of [...pv].sort((x, y) => x.i - y.i)) {
    const g = groups[p.g]; if (p.hi) lastHiG = p.g; else lastLoG = p.g;
    if (g.latest == null || p.i - g.latest > P) {
      g.touches++; g.score += p.w; g.los += p.lo; g.tops += p.top; p.hi ? g.highs++ : g.lows++; g.latest = p.i;
    }
  }
  const close = S.c[N - 1], above = [], below = [];
  groups.forEach((g, gi) => {
    if (!g.touches) return;
    if (!(g.touches >= ZN.minTouches || gi === lastHiG || gi === lastLoG)) return;
    let lo = g.los / g.touches, hi = g.tops / g.touches;
    const minT = ZN.minZoneAtr * lastAtr; if (hi - lo < minT) { const m = (lo + hi) / 2; lo = m - minT / 2; hi = m + minT / 2; }
    const z = { price: (lo + hi) / 2, lo, hi, touches: g.touches, highs: g.highs, lows: g.lows, score: +g.score.toFixed(2), stars: starOf(g.score), last: S.t[g.latest], single: g.touches < ZN.minTouches };
    (z.price > close ? above : below).push(z);
  });
  above.sort((a, b) => a.price - b.price); below.sort((a, b) => b.price - a.price);
  return { above, below, atr: lastAtr, volume: hasV, bars: Math.min(N, ZN.lookback) };
}

// 오늘 봉이 가까운 구간에서 어떻게 반응했는지 (지표 설명과 같은 읽는 법)
function readZone(S, Z) {
  const N = S.c.length, c = S.c[N - 1], pc = S.c[N - 2], h = S.h[N - 1], l = S.l[N - 1];
  const R = Z.above[0], Sp = Z.below[0];
  // 오늘 종가가 구간 위쪽 끝을 넘은 저항(지금은 아래에 있음) = 돌파
  const brk = Z.below.find(z => z.price > pc && pc <= z.hi && c > z.hi); // 어제 종가 기준 저항이던 구간
  if (brk) return { k: "brk", t: `저항 돌파 · 종가가 ${fx(brk.lo)}~${fx(brk.hi)} 구간 위쪽 끝을 넘음 → 이제 지지로 봐요` };
  const lost = Z.above.find(z => z.price <= pc && pc >= z.lo && c < z.lo); // 어제 종가 기준 지지이던 구간
  if (lost) return { k: "lost", t: `지지 이탈 · 종가가 ${fx(lost.lo)}~${fx(lost.hi)} 구간 아래쪽 끝 밑으로 → 손절 기준` };
  if (R && c >= R.lo) return h > R.hi && c < R.hi ? { k: "rej", t: `저항 구간 안에서 윗꼬리 · 위에서 막힘` } : { k: "inR", t: `저항 구간 안에서 마감 · 돌파 여부 결정 보류` };
  if (R && h >= R.lo) return { k: "touchR", t: `저항 아래쪽 끝 도달 · 매도 물량이 나오기 시작하는 자리` };
  if (Sp && c <= Sp.hi) return l < Sp.lo && c > Sp.lo ? { k: "hold", t: `지지 구간 아래로 꼬리만 내렸다 회복 · 지지 확인` } : { k: "inS", t: `지지 구간 안에서 마감 · 지지 여부 결정 보류` };
  if (Sp && l <= Sp.hi) return { k: "touchS", t: `지지 구간 위쪽 끝까지 눌렸다 반등` };
  return { k: "mid", t: R ? `지지와 저항 사이 · 구간에 닿지 않음` : `위쪽 저항 구간 없음(최근 300봉 최고가 부근) · 지지 구간에 닿지 않음` };
}
let DEC = 2; const fx = v => v == null ? "—" : Number(v).toLocaleString("ko-KR", { maximumFractionDigits: DEC });

// ── 판정: 상태 · 진입 타점 3가지 · 손절 · 손익비 ──
function analyze(T, F) {
  const S = T?.series; if (!S?.c?.length || S.c.length < 30) return null;
  DEC = /KRW|원/.test(F?.currency || "") ? 0 : 2;
  const N = S.c.length, i = N - 1, c = S.c[i];
  const st = supertrend(S), Z = zones(S) || { above: [], below: [] };
  const atr = Z.atr || +T.atr14 || st.atr[i];
  const tr = st.trend[i], line = st.line[i];
  let flip = 0; for (let k = i; k > 0 && st.trend[k] === tr; k--) flip++; // 같은 색이 며칠째인지
  const e10 = +T.ema10, e20 = S.e20[i] ?? +T.ema20, e50 = S.e50[i] ?? +T.ema50, e200 = S.e200[i] ?? +T.ema200, adx = +T.adx14;
  const ribbon = e10 && e20 && e50 && e200 ? (e10 > e20 && e20 > e50 && e50 > e200) : null;
  const cc = S.cci, cci = cc[i], cciP = cc[i - 1];
  const vr = (() => { if (Array.isArray(S.v) && S.v[i] > 0 && N > 21) { const a = S.v.slice(i - 20, i).reduce((x, y) => x + y, 0) / 20; return a ? S.v[i] / a : null; }
    const v = +T.volume_recent, a = +T.avg_volume_20; return v && a ? v / a : null; })();
  const distAtr = line != null && atr ? (c - line) / atr : null;
  const green = tr === 1, R = Z.above[0] || null;
  // ① 눌림: EMA20 또는 슈퍼트렌드 선 근처까지 내려온 뒤 CCI가 -100~0 근처에서 다시 고개를 드는 날
  const lowN = Math.min(...S.l.slice(i - 2, i + 1));
  const near = (e20 && lowN <= e20 + 0.5 * atr) || (distAtr != null && distAtr <= 2);
  const dipMin = Math.min(...cc.slice(i - 4, i).filter(x => x != null));
  const dipped = isFinite(dipMin) && dipMin <= 0 && dipMin >= -250;
  const turnUp = cci != null && cciP != null && cci > cciP && cciP <= 30;
  const pull = green && near && dipped && turnUp;
  // ② 돌파: CCI 100 초과 + 저항 구간 위쪽 끝을 거래량 실어 종가로 넘은 날
  const brkZ = Z.below.find(z => z.price > S.c[i - 1] && S.c[i - 1] <= z.hi && c > z.hi);
  const brk = green && cci > 100 && !!brkZ && (vr == null || vr >= 1.2);
  // ③ 전환: 빨강→녹색 막 바뀐 날(2일 이내) + 정배열 + ADX 20 초과
  const turn = green && flip <= 2 && ribbon === true && adx > 20;
  const entries = [pull && "눌림", brk && "돌파", turn && "전환"].filter(Boolean);
  // 대기 중이면 무엇을 기다리는지
  const wait = [];
  if (!green) wait.push(`빨강 · 매수 금지. 종가가 ${fx(line)} 위로 올라 녹색이 되면 ③ 전환 조건 확인`);
  else if (!entries.length) {
    if (near && dipped && !turnUp) wait.push(`① 눌림 진행 중 · CCI가 다시 고개 드는 날 매수`);
    else if (near) wait.push(`① EMA20·슈퍼트렌드 근처 · CCI가 0 아래로 빠졌다 오를 때 매수`);
    else wait.push(`① 눌림 대기 · EMA20(${fx(e20)}) 근처까지 내려와 CCI가 고개 들 때`);
    if (R) wait.push(`② 돌파 대기 · ${fx(R.hi)}(구간 위쪽 끝)를 거래량 실어 종가로 넘고 CCI 100 초과일 때`);
  }
  // 손절: 슈퍼트렌드 선 바로 아래. 선이 ATR 2.5배 넘게 멀면 처음엔 최근 저점·EMA20·지지 구간 중 ATR 1~2배 거리로 잡고, 선이 올라오면 선으로 교체
  let stop = null, stopWhy = null, stopFar = false;
  if (green && line != null) {
    if (distAtr <= 2.5) { stop = line; stopWhy = "슈퍼트렌드 선"; }
    else {
      stopFar = true;
      const cand = [[Math.min(...S.l.slice(i - 9, i + 1)), "최근 10일 저점"], [e20, "EMA20"], ...Z.below.map(z => [z.lo, "지지 구간 아래쪽 끝"])]
        .filter(([v]) => v && c - v >= 1 * atr && c - v <= 2.2 * atr).sort((a, b) => b[0] - a[0]);
      if (cand.length) { stop = cand[0][0]; stopWhy = cand[0][1]; } else { stop = c - 2 * atr; stopWhy = "ATR 2배"; }
    }
  }
  return {
    trend: green ? "녹색" : "빨강", green, line, days: flip, distAtr, atr, atr10: st.atr[i],
    ribbon, adx: adx || null, cci, cciPrev: cciP, volRatio: vr, entries, wait,
    gate: { ema: e50 && e200 ? e50 > e200 : null, adx: adx ? adx > 20 : null, st: green },
    stop, stopWhy, stopFar, zones: { above: Z.above.slice(0, 2), below: Z.below.slice(0, 2), volume: !!Z.volume, bars: Z.bars || null },
    read: Z.above.length || Z.below.length ? readZone(S, Z) : null, brkZone: brkZ || null,
  };
}
window.STX = { supertrend, zones, analyze, ST_N, ST_M };
})();
