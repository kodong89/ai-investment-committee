// 스윙 투자 심사 — 무료 · AI 없이 실제 일봉 데이터로만 계산
// 원칙: 가격·지표·점수·손절·손익비는 모두 코드가 일봉으로 계산한다. 뉴스·실적·목표가처럼 검색이 필요한 정보는 넣지 않는다(무료 키는 구글 검색이 막혀 AI가 옛날 정보로 지어냄).
{
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num = v => { if (v === null || v === undefined || v === "") return null; const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : null; };
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

// ── 판정 기준표 ────────────────────────────────────────────
// 점수 = 충족 항목 배점 합 ÷ 판정 가능 항목 배점 합 × 100, 자료가 부족하면 50점 쪽으로 당김
// rule(F,T,M,P)가 true/false를 돌려주면 AI 판정 대신 코드 판정 사용 (null이면 AI 판정)
const gt = (a, b) => (a == null || b == null) ? null : a > b;
// 장중 예상 거래량: 실측(60일 5분봉) 시간대별 누적 비율로 마감 거래량을 환산 (단순 비례는 1시간 시점 오차 ±86%, 분포 반영 ±15%)
let VC = null;
fetch("volcurve.json?d=" + Math.floor(Date.now() / 864e5)).then(r => r.ok ? r.json() : null).then(j => { VC = j; }).catch(() => {});
function sessionInfo(F, T) {
  const kr = isKR(F), tz = kr ? "Asia/Seoul" : "America/New_York";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const m = (+p.hour % 24) * 60 + (+p.minute) - (kr ? 540 : 570); // 한국 09:00, 미국 09:30 개장
  if (!T?.date || T.date !== `${p.year}-${p.month}-${p.day}` || m < 0 || m >= 390) return null; // 장 마감 후·휴장이면 확정치
  return { m, kr };
}
function volLabel(x) { return x == null ? "" : x < 0.7 ? "적음" : x < 1.2 ? "보통" : x < 2 ? "많음" : "매우 많음(급증)"; }
// 미국 조기 폐장일(반일장): 추수감사절 다음 금요일, 12/24, 7/3 → 거래량이 원래 적은 날
function halfDay(F, T) {
  if (isKR(F) || !T?.date) return null;
  const d = new Date(T.date + "T12:00:00Z"), m = d.getUTCMonth() + 1, day = d.getUTCDate(), w = d.getUTCDay();
  if (m === 11 && w === 5 && day >= 23 && day <= 29) return "추수감사절 다음 날 반일장";
  if (m === 12 && day === 24 && w >= 1 && w <= 5) return "크리스마스 이브 반일장";
  if (m === 7 && day === 3 && w >= 1 && w <= 5) return "독립기념일 전날 반일장";
  return null;
}
function volRule(F, T) {
  const v = num(T.volume_recent), a = num(T.avg_volume_20);
  if (!v || !a) return null;
  const hd = halfDay(F, T); if (hd) return { v: null, n: `${hd}이라 거래량 판단 보류` };
  const s = sessionInfo(F, T);
  if (!s) return { v: v >= a * 1.2, n: `거래량 ${(v / a).toFixed(1)}배 · ${volLabel(v / a)}` };
  if (s.m < 30) return { v: null, n: "장 시작 30분 이내 · 판단 보류" };
  const f = num(VC?.markets?.[s.kr ? "kr" : "us"]?.profile_cum_frac?.[String(Math.min(390, Math.floor(s.m / 5) * 5))]);
  if (!f) return { v: null, n: "장중 · 거래량 분포 자료 없음 · 판단 보류" };
  const base = T.computed ? Math.max((a * 20 - v) / 19, 1) : a; // 계산 서버 평균엔 오늘(장중) 거래량이 섞여 있어 제외
  const x = v / f / base;
  return { v: x >= 1.2, n: `장중 예상 ${x.toFixed(1)}배${x >= 1 && x < 1.4 ? " · 경계" : ""} (마감 시 확정)` };
}
// ── 내 매매법 채점표 (모든 항목을 코드가 판정) ─────────────────
const MINE = { id: "mine", gate: "trend", checks: [
      { id: "st", t: "슈퍼트렌드(일봉 ATR10×3.5) 녹색", pts: 20, rule: (F, T) => T.st ? { v: T.st.green, n: `${T.st.trend} ${T.st.days}일째 · 선 ${fmt(r2(T.st.line))}` } : null },
      { id: "e200", t: "EMA50 > EMA200 · 주가가 EMA200 위", pts: 10, rule: (F, T) => { const p = num(F.price), e50 = num(T.ema50), e200 = num(T.ema200); return p && e200 ? (p > e200 && (e50 == null || e50 > e200)) : null; } },
      { id: "ribbon", t: "EMA 정배열 10 > 20 > 50", pts: 10, rule: (F, T) => { const e10 = num(T.ema10), e20 = num(T.ema20), e50 = num(T.ema50); return (e10 && e20 && e50) ? (e10 > e20 && e20 > e50) : null; } },
      { id: "entry", t: "진입 타점: ① 눌림 ② 돌파 ③ 전환 중 하나", pts: 25, rule: (F, T) => T.st ? { v: T.st.entries.length > 0, n: T.st.entries.length ? T.st.entries.join("·") + " 신호" : (T.st.wait[0] || "").split(" · ")[0] } : null },
      { id: "adx", t: "ADX(14) 20 초과 · 추세 있음", pts: 10, rule: (F, T) => num(T.adx14) == null ? null : num(T.adx14) > 20 },
      { id: "rr", t: "2R 목표가 바로 위 저항 구간보다 아래 (손익비 2:1)", pts: 15, rule: (F, T, M, P) => P?.st ? { v: P.ok2R !== false, n: P.res ? `저항까지 ${P.rr.toFixed(1)}R` : "위쪽 저항 없음" } : null },
      { id: "liq", t: "거래대금 충분 (미국 2천만$·한국 100억원 이상)", pts: 10, rule: (F, T) => { const v = num(T.avg_volume_20), p = num(F.price); if (!v || !p) return null; return /KRW|원/.test(F.currency || "") ? v * p >= 1e10 : v * p >= 2e7; } } ] };

function daysTo(s) { if (!s) return null; const d = new Date(s); if (isNaN(d)) return null; return Math.round((d - new Date()) / 864e5); }

// ── 설정 ───────────────────────────────────────────────────
const DEFAULT_WORKER = "https://aic-chart.sukko89.workers.dev";
let cfg = Object.assign({ worker: DEFAULT_WORKER }, store.get("aic-cfg", {}));
if (!cfg.worker) cfg.worker = DEFAULT_WORKER;
if ((cfg.v || 0) < 3) { cfg.riskPct = 1; cfg.maxPos = 30; cfg.v = 3; store.set("aic-cfg", cfg); }
if (cfg.v < 4) { if (num(cfg.riskPct) == null || num(cfg.riskPct) === 1) cfg.riskPct = 1.5; cfg.v = 4; store.set("aic-cfg", cfg); } // 백테스트: 4종목 운용엔 1.5%가 무난
// 예전 AI 버전 흔적 지우기: Gemini 키·모델, AI 뉴스·일정 캐시, AI로 매긴 지난 분석
if (cfg.key || cfg.model || cfg.mode) { delete cfg.key; delete cfg.model; delete cfg.mode; store.set("aic-cfg", cfg); }
try { for (const k of ["aic-mtext2", "aic-market3", "aic-hist3", "aic-pfopt2"]) localStorage.removeItem(k); for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (/^aic-week/.test(k || "")) localStorage.removeItem(k); } } catch (e) {}
const saveCfg = () => store.set("aic-cfg", cfg);
$("setup").style.display = "none";
$("openSet").addEventListener("click", () => { const s = $("setup"); s.style.display = s.style.display === "block" ? "none" : "block"; });
$("workerUrl").value = cfg.worker || ""; $("workerUrl").addEventListener("change", () => { cfg.worker = $("workerUrl").value.trim() || DEFAULT_WORKER; saveCfg(); });
$("riskPct").value = cfg.riskPct ?? 1.5; $("riskPct").addEventListener("change", () => { cfg.riskPct = $("riskPct").value; saveCfg(); });
$("maxPos").value = cfg.maxPos ?? 30; $("maxPos").addEventListener("change", () => { cfg.maxPos = $("maxPos").value; saveCfg(); });

const setStatus = t => { $("status").textContent = t || ""; };
const showErr = m => { const e = $("err"); e.textContent = m || ""; e.style.display = m ? "block" : "none"; };
const today = () => new Date().toISOString().slice(0, 10);

// ── 1. 장 흐름: GitHub Actions가 Yahoo 일봉으로 직접 계산한 market.json ─────────
let MJ = null;
async function loadMarketJson() {
  try { const r = await fetch("market.json?t=" + Math.floor(Date.now() / 6e5)); if (!r.ok) return null; const j = await r.json();
    return (j.indices || []).some(x => x.close != null) ? j : null; } catch (e) { return null; }
}
function mergeMarket(J) {
  const ok = (J.indices || []).filter(x => !x.error);
  return { indices: J.indices, regime_us: J.regime_us, regime_kr: J.regime_kr, regime: J.regime_us || J.regime_kr,
    vix: J.vix, dxy: J.dxy, us10y: J.us10y, usdkrw: J.usdkrw, evidence: J.evidence, tally: J.tally, turn: J.turn, short: J.short, tally_short: J.tally_short, futures: J.futures,
    as_of: ok.map(x => x.date).sort().pop() || "", updated: J.updated, computed: true };
}
async function getMarket() {
  MJ = await loadMarketJson() || MJ;
  return MJ ? mergeMarket(MJ) : null;
}
const isKR = F => /KRW|원/.test(F?.currency || "") || /KRX|KOSPI|KOSDAQ|코스피|코스닥/i.test(F?.market || "");
const regimeFor = (F, M) => M ? (isKR(F) ? (M.regime_kr || M.regime) : (M.regime_us || M.regime)) : null;
// 10년 백테스트: 상승장에서만 매매하고 나머지는 쉬었을 때 수익↑·최대 낙폭 −27%→−11%. 조정장·하락장 단타는 계좌 기준 효과 없음
const STRAT = { "상승장": ["정상 매매", "최대 4종목 · 200일선 위 돌파 종목, 추세 끝까지 보유"], "조정장": ["신규 매수 쉬기", "보유 종목만 관리 · 지수가 200일선을 회복하면 재개"], "하락장": ["신규 매수 중지", "현금은 단기채·MMF로 · 보유 종목은 손절 기준 엄수"] };
STRAT["횡보장"] = STRAT["조정장"]; // 예전 저장값 호환
const vixTag = v => v == null ? "—" : v < 20 ? "안정" : v < 25 ? "주의" : v < 30 ? "경계" : "공포";

// ── 2. 종목 찾기(이름 → 코드) + 일봉 지표 ─────────────────────
// 이름 목록은 GitHub Actions가 매주 만든 names.json (한국 전 종목·ETF, 미국 S&P500·나스닥100)
let NAMES = null;
async function loadNames() {
  if (NAMES) return NAMES;
  try { const r = await fetch("names.json?d=" + Math.floor(Date.now() / 864e5)); if (r.ok) NAMES = await r.json(); } catch (e) {}
  return NAMES || { kr: [], us: [] };
}
// 미국 종목 한글 이름 (자주 쓰는 것만)
const KO_US = { 테슬라: "TSLA", 엔비디아: "NVDA", 애플: "AAPL", 마이크로소프트: "MSFT", 마소: "MSFT", 구글: "GOOGL", 알파벳: "GOOGL", 아마존: "AMZN", 메타: "META", 넷플릭스: "NFLX",
  팔란티어: "PLTR", 아이온큐: "IONQ", 브로드컴: "AVGO", 인텔: "INTC", 퀄컴: "QCOM", 마이크론: "MU", 코인베이스: "COIN", 마이크로스트래티지: "MSTR", 스트래티지: "MSTR", 로빈후드: "HOOD",
  오라클: "ORCL", 세일즈포스: "CRM", 어도비: "ADBE", 버크셔: "BRK-B", 일라이릴리: "LLY", 릴리: "LLY", 노보노디스크: "NVO", 코카콜라: "KO", 펩시: "PEP", 스타벅스: "SBUX", 나이키: "NKE",
  디즈니: "DIS", 월마트: "WMT", 코스트코: "COST", 비자: "V", 마스터카드: "MA", 제이피모건: "JPM", 골드만삭스: "GS", 보잉: "BA", 우버: "UBER", 에어비앤비: "ABNB", 쇼피파이: "SHOP",
  크라우드스트라이크: "CRWD", 팔로알토: "PANW", 리비안: "RIVN", 슈퍼마이크로: "SMCI", 에이엠디: "AMD", 대만반도체: "TSM", 티에스엠씨: "TSM", 소파이: "SOFI", 로켓랩: "RKLB",
  아이렌: "IREN", 비트마인: "BMNR", 서클: "CRCL", 템퍼스: "TEM", 오클로: "OKLO", 리게티: "RGTI", 디웨이브: "QBTS", 조비: "JOBY", 유나이티드헬스: "UNH", 엑슨모빌: "XOM",
  캐터필러: "CAT", 시스코: "CSCO", 버티브: "VRT", 비스트라: "VST", 코어위브: "CRWV", 네비우스: "NBIS", 앱러빈: "APP", 쿠팡: "CPNG", 속슬: "SOXL", 티큐: "TQQQ" };
const nrm = s => String(s || "").toLowerCase().replace(/\(주\)|주식회사/g, "").replace(/[^0-9a-z가-힣]/g, "");
async function resolveTicker(tk, mkt) {
  const raw = String(tk || "").trim(); if (!raw) return null;
  const sq = raw.replace(/\s+/g, ""), up = sq.toUpperCase().replace(".", "-"), k = nrm(raw), latin = /^[A-Za-z][A-Za-z0-9.\-]{0,7}$/.test(sq);
  if (mkt !== "us" && /^\d{4}[0-9A-Z]{2}$/.test(up)) return { code: up, mkt: "kr" };      // 한국 종목·ETF 코드 (예: 005930, 0195R0)
  if (mkt !== "kr" && KO_US[sq]) return { code: KO_US[sq], mkt: "us" };
  if (mkt === "us" && latin) return { code: up, mkt: "us" };
  const N = await loadNames(), KR = N.kr || [], US = N.us || [];
  if (latin && mkt !== "kr") { const x = US.find(([t]) => t === up); if (x) return { code: x[0], mkt: "us", name: x[1] }; }
  const pick = L => { const ex = L.find(([, n]) => nrm(n) === k); if (ex) return ex; const c = L.filter(([, n]) => nrm(n).includes(k)); return c.find(([, n]) => nrm(n).startsWith(k)) || c[0] || null; };
  if (mkt !== "us" && k) { const x = pick(KR); if (x && (/[가-힣]/.test(raw) || nrm(x[1]) === k || mkt === "kr")) return { code: x[0], mkt: "kr", name: x[1] }; }
  if (mkt !== "kr" && k.length >= 3) { const x = pick(US); if (x) return { code: x[0], mkt: "us", name: x[1] }; }
  if (latin && mkt !== "kr") return { code: up, mkt: "us" };
  return null;
}
async function getComputedTech(code, mkt) {
  const base = String(cfg.worker || DEFAULT_WORKER).trim().replace(/\/+$/, "");
  try {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(`${base}/?s=${encodeURIComponent(code)}${mkt === "kr" ? "&m=kr" : ""}`, { signal: ctl.signal }); clearTimeout(to);
    const j = await r.json(); return j && j.computed ? j : null;
  } catch (e) { return null; }
}
async function getStock(tk, mkt) {
  const id = await resolveTicker(tk, mkt);
  if (!id) throw new Error(`"${tk}" 종목을 못 찾았어요. 한국은 종목명이나 6자리 코드(예: 005930), 미국은 티커(예: NVDA)로 넣어 주세요.`);
  const CT = await getComputedTech(id.code, id.mkt);
  if (!CT) throw new Error(`"${tk}"(${id.code}) 일봉 데이터를 못 받았어요. 코드·티커를 확인하거나 잠시 뒤 다시 시도해 주세요.`);
  const kr = id.mkt === "kr";
  const F = { name: CT.name || id.name || id.code, ticker: id.code, market: kr ? "KRX" : "미국", currency: kr ? "KRW" : (CT.currency || "USD"),
    price: CT.price, change_pct: CT.change_pct, as_of: CT.date + " 종가" };
  const T = { ...CT, pattern: null };
  { const hd = halfDay(F, T); if (hd) T.volume_note = `${T.date}은 ${hd}(조기 폐장)이라 거래량이 원래 평소의 절반 수준`; }
  if (T.series && window.STX) try { T.st = window.STX.analyze(T, F); } catch (e) { T.st = null; }
  T._src = `일봉으로 직접 계산 · ${CT.source || ""} · ${CT.date}`;
  return { F, T, sources: [] };
}
// ── 3. 매매 계획 (코드 계산) ───────────────────────────────
function makePlan(F, T) {
  const entry = num(F.price);
  if (!entry) return null;
  let atr = num(T.atr14), atrEst = false;
  if (!atr) { const h = num(T.high_52w), l = num(T.low_52w); atr = (h && l) ? (h - l) / 16 : entry * 0.03; atrEst = true; }
  if (!(atr > 0) || atr > entry * 0.2) { atr = entry * 0.03; atrEst = true; } // 거래정지·자료 오류로 ATR이 비정상이면 추정치로
  const atrStop = entry - 2 * atr;
  const base = [num(T.support), num(T.swing_low)].filter(v => v && v < entry).sort((a, b) => b - a)[0];
  const supStop = base ? base - 0.5 * atr : null;
  // 지지선 손절이 ATR 손절보다 가깝고(손실 작고) 진입가 아래면 지지선 방식 채택, 아니면 2ATR
  const useSup = supStop != null && supStop > atrStop && supStop < entry;
  const lev = F.is_leveraged_etf === true || /3x|2x|레버리지|leveraged|ultra|bull|bear/i.test(String(F.name || ""));
  const st = T.st || (T.series && window.STX ? window.STX.analyze(T, F) : null);
  if (st && !lev) return stPlan(F, T, st, entry, atr, atrEst);
  // 백테스트와 같은 규칙: 손절은 최대 -8%까지 (변동성 큰 종목은 2ATR이 -20%까지 벌어져 스윙에 맞지 않음)
  const stop = lev ? entry * 0.93 : Math.max(useSup ? supStop : atrStop, entry * 0.92);
  const risk = entry - stop;
  const poc = num(T.overhead_poc);
  // 위쪽 저항 후보: 계산 서버의 1년 주요 고점 목록(v8) + 차트 일봉(6개월)에서 찾은 고점 + 가장 가까운 저항·매물대·52주 고점
  const piv = [];
  const S6 = T.series;
  if (S6?.h?.length > 20) for (let i = 5; i < S6.h.length - 5; i++) { const w = S6.h.slice(i - 5, i + 6); if (S6.h[i] === Math.max(...w)) piv.push(S6.h[i]); }
  const raw = [...(T.resistances || []).map(num), ...piv, num(T.resistance), poc, num(T.high_52w)].filter(v => v && v > entry).sort((a, b) => a - b);
  const levels = []; for (const v of raw) if (!levels.length || v - levels[levels.length - 1] > 0.5 * atr) levels.push(v); // ATR 반 개 안쪽은 같은 저항으로
  // 현재가에서 ATR 1개 이내의 저항은 목표가 아니라 '돌파해야 할 벽' → 그 위 다음 저항(없으면 2R)을 목표로
  const near = levels.filter(v => v - entry < atr);
  const breakout = near.length ? Math.max(...near) : null;
  const res = levels.find(v => v - entry >= atr && (!breakout || v > breakout + 0.5 * atr)) ?? null;
  // 다음 저항이 3R보다 멀면(예: 반토막 난 종목의 52주 고점) 스윙 목표로 비현실적 → 3R을 목표로, 먼 저항은 참고로만
  const far = res && res > entry + 3 * risk ? res : null;
  const target = far ? entry + 3 * risk : res;
  const rr = target ? (target - entry) / risk : null;
  const target2R = entry + 2 * risk;
  const riskPct = risk / entry;
  const acct = clamp(num($("riskPct").value) ?? num(cfg.riskPct) ?? 1.5, 0.1, 5);
  const cap = clamp(num($("maxPos").value) ?? num(cfg.maxPos) ?? 30, 5, 100);
  const size = clamp(acct / 100 / riskPct * 100, 0, cap);
  return { entry, atr, atrEst, atrPct: atr / entry, atrStop, supStop, useSup, stop, riskPct, target, far, rr, target2R, levels: levels.slice(0, 5), size, acct, cap, base, lev, breakout, exitEma: num(T.ema20) };
}

// 내 슈퍼트렌드 매매법: 손절은 슈퍼트렌드 선(멀면 처음엔 최근 저점·EMA20), 2R에서 절반 익절, 나머지는 선이 꺾일 때까지
// 진입 전 확인: 2R 목표가 바로 위 저항 구간(아래쪽 끝, 매도 물량이 나오는 자리)보다 아래여야 함
function stPlan(F, T, st, entry, atr, atrEst) {
  const z = st.zones || { above: [], below: [] };
  const fallback = entry - 2 * atr;
  const stop = st.green && st.stop && st.stop < entry ? st.stop : Math.max(fallback, entry * 0.85);
  const risk = entry - stop, riskPct = risk / entry, target2R = entry + 2 * risk;
  // 바로 위 저항 구간의 아래쪽 끝 = 지금 사면 먼저 만나는 매도 자리. ATR 1개 안이면 먼저 뚫어야 할 벽(② 돌파 대기)
  const rz = z.above[0] || null, res = rz ? rz.lo : null;
  const wall = rz && rz.lo - entry < atr ? rz : null;
  const rr = res ? Math.max(0, (res - entry) / risk) : null;
  const ok2R = res == null ? null : target2R <= res;
  const sup = z.below[0] || null;
  const acct = clamp(num($("riskPct").value) ?? num(cfg.riskPct) ?? 1.5, 0.1, 5);
  const cap = clamp(num($("maxPos").value) ?? num(cfg.maxPos) ?? 30, 5, 100);
  const size = clamp(acct / 100 / riskPct * 100, 0, cap);
  const levels = z.above.map(x => x.lo);
  return { st: true, entry, atr, atrEst, atrPct: atr / entry, stop, stopWhy: st.green ? st.stopWhy : "ATR 2배(참고)", stopFar: st.stopFar, stLine: st.line,
    riskPct, target: target2R, target2R, res, resZone: rz, ok2R, rr, size, acct, cap, levels, far: null, lev: false,
    breakout: wall ? wall.hi : null, supZone: sup, base: sup?.lo ?? null, exitEma: num(T.ema20), noBuy: !st.green };
}

// ── 4. 채점 (코드) ──────────────────────────────────────────
const r2 = v => v == null ? null : Math.round(v * 100) / 100;
function scoreAgent(a, res, S, M, P) {
  let got = 0, known = 0, total = 0;
  const items = a.checks.map(c => {
    total += c.pts;
    let r = res?.checks?.[c.id]?.r || "unknown", n = res?.checks?.[c.id]?.n || "", by = "AI";
    if (c.rule) { const o = c.rule(S.F, S.T, M, P), v = o && typeof o === "object" ? o.v : o; if (o?.n) { n = o.n; by = "코드"; } if (v === true || v === false) { r = v ? "pass" : "fail"; by = "코드"; } else if (o?.n) r = "unknown"; }
    if (r !== "unknown") known += c.pts;
    if (r === "pass") got += c.pts;
    return { ...c, r, n, by };
  });
  const raw = known ? got / known * 100 : 50, cov = known / total;
  let score = Math.round(50 + (raw - 50) * cov); // 자료가 적을수록 50점으로 수렴
  const gateFail = a.gate && items[0].r === "fail";
  if (gateFail) score = Math.min(score, 40); // 추세 게이트 탈락이면 최대 40점
  const sig = score >= 65 ? "bullish" : score < 45 ? "bearish" : "neutral";
  return { score, cov, items, sig, gateFail };
}
function finalVerdict(sc, S, M, P) {
  const total = sc.score;
  const veto = [];
  if (!P?.st && P?.rr != null && P.rr < 1.5) veto.push(`손익비 ${P.rr.toFixed(2)}:1로 1.5 미만`);
  const rg = regimeFor(S.F, M), bear = !!rg && rg !== "상승장"; // 상승장이 아니면 상한 79점(관심까지만)
  if (num(M?.vix) > 30) veto.push(`VIX ${num(M.vix)} · 시장 급락 위험`);
  let capped = veto.length ? Math.min(total, 64) : total;
  // 시장이 약해도 종목 자체가 정배열 + 슈퍼트렌드 녹색 + 돌파·전환 타점이면 시장 상한을 풀고 비중만 절반 (눌림은 약세장 백테스트에서 손실이라 예외 없음)
  const stk = S.T?.st, strong = !!(stk?.green && stk?.ribbon === true && stk?.entries?.some(e => e === "돌파" || e === "전환"));
  const half = bear && strong;
  if (bear && !strong) capped = Math.min(capped, 79);
  const fail = id => sc.items.find(x => x.id === id)?.r === "fail";
  const st = S.T?.st, wait0 = (st?.wait?.[0] || "").replace(/^[①②③] /, "");
  const setup = fail("e200") ? ["200일선 아래 · 200일선 회복 후 재검토", "관심 · 200일선 회복 대기"]
    : fail("st") ? ["슈퍼트렌드 빨강 · 매수 금지 (녹색으로 바뀌면 재검토)", "관심 · 슈퍼트렌드 녹색 대기"]
    : fail("entry") ? [`타점 대기 · ${wait0}`, "관심 · 타점 대기"]
    : P?.st && P.ok2R === false ? [`손익비 부족 · 2R(${fmt(r2(P.target2R))})이 저항 구간 ${fmt(r2(P.res))}보다 위 → 눌림이나 저항 돌파 후`, "관심 · 손익비 대기"]
    : null;
  if (setup) capped = Math.min(capped, 79);
  if (st && !st.green) capped = Math.min(capped, 64); // 빨강 = 매수하지 않음
  const market = bear && !half ? `${isKR(S.F) ? "한국" : "미국"} 시장 ${rg === "하락장" ? "하락장 · 신규 매수 중지" : "조정장 · 신규 매수 쉬기 (지수 200일선 회복 시 재개)"} · 정배열 종목의 돌파·전환만 예외` : null;
  const warn = half ? [`${isKR(S.F) ? "한국" : "미국"} 시장 ${rg}이지만 종목이 정배열 + 슈퍼트렌드 녹색 + 돌파·전환 타점 · 사더라도 비중 절반(${P?.size ? (P.size / 2).toFixed(1) + "%" : "권장의 1/2"})`] : [];
  const band = capped >= 80 ? [half ? "매수 검토 · 비중 절반" : "매수 검토", "buy"] : capped >= 65 ? [bear ? (rg === "하락장" ? "관심 · 시장 회복 대기" : "관심 · 지수 200일선 회복 대기") : setup && total >= 80 ? setup[1] : "관심 종목", "watch"] : ["매수 제외", "out"];
  return { raw: total, score: capped, veto, band, warn, market, half, setup: setup?.[0] || null };
}

// ── 렌더링: 결론 카드 → 장 흐름 → 차트 → 접힌 상세 ───────────────
const fmt = (v, s = "") => v === null || v === undefined || v === "" ? "—" : (typeof v === "number" ? v.toLocaleString("ko-KR", { maximumFractionDigits: 2 }) : v) + s;
const pct = v => (v * 100).toFixed(1) + "%";
let R = {};
const SHORT = { st: "슈퍼트렌드", e200: "200일선", ribbon: "정배열", entry: "타점", adx: "ADX", rr: "손익비", liq: "거래대금" };

// 결론 카드: 점수 + 판정 + 이유 최대 3줄. 매매 계획은 접어두기
const cut = (t, n = 34) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
function heroReasons(S, P, V) {
  const out = [], add = (k, t) => { if (t && !out.some(x => x.t === t)) out.push({ k, t }); };
  const st = S.T?.st, mi = R.scores?.mine?.items || [], fail = id => mi.find(x => x.id === id)?.r === "fail";
  const pc = v => `${v >= P.entry ? "+" : ""}${pct((v - P.entry) / P.entry)}`;
  if (st && !st.green) add("bad", `슈퍼트렌드 빨강 → 매수 금지 (${fmt(r2(st.line))} 위로 올라와야)`);
  if (fail("e200")) add("bad", "200일선 아래 · 장기 추세가 꺾임");
  if (P?.st && P.breakout) add("wait", `바로 위 저항 ${fmt(r2(P.breakout))}(${pc(P.breakout)}) · 종가로 넘으면 재검토`);
  else if (P?.st && P.ok2R === false) add("wait", `저항까지 ${pc(P.res)}뿐 · 손익비 ${P.rr.toFixed(1)} → 눌림 대기`);
  if (st?.green && fail("entry")) add("wait", `오늘은 타점 아님 · ${cut((st.wait?.[0] || "").split(" · ").pop(), 30)}`);
  for (const v of V?.veto || []) if (!/손익비|저항/.test(v) || !out.some(x => /손익비|저항/.test(x.t))) add("bad", cut(v));
  if (V?.market) add("wait", cut(V.market.split(" · ")[0] + " · 신규 매수 쉬기"));
  if (V?.half) add("wait", "시장은 약하지만 종목이 정배열 → 비중 절반");
  if (V && V.raw < 65) { const miss = mi.filter(x => x.r === "fail").map(x => SHORT[x.id] || x.id); if (miss.length) add("bad", `기본 점수 ${V.raw}점 · 못 채운 항목 ${miss.join("·")}`); }
  if (V?.band[1] === "buy") {
    if (st?.entries?.length) add("ok", `슈퍼트렌드 녹색 · ${st.entries.join("·")} 타점`);
    if (P?.st && P.rr != null && P.res) add("ok", `저항까지 손익비 ${P.rr.toFixed(1)}`);
  }
  const ord = { bad: 0, wait: 1, ok: 2 };
  return out.sort((a, b) => ord[a.k] - ord[b.k]).slice(0, 3);
}
function renderHero() {
  const S = R.S, P = R.P, V = R.verdict;
  if (!S) { $("hero").style.display = "none"; return; }
  const F = S.F, up = num(F.change_pct) >= 0;
  const col = !V ? "#a9b8b2" : V.band[1] === "buy" ? "#1d9a64" : V.band[1] === "watch" ? "#d99a00" : "#d9472f";
  const rs = V ? heroReasons(S, P, V) : [];
  const ic = { bad: ["✕", "#d9472f"], wait: ["…", "#b07a00"], ok: ["✓", "#1d9a64"] };
  $("hero").style.display = "block";
  $("hero").innerHTML = `<div class="hh"><b>${esc(F.name || R.tk)} <span style="font-size:13px;color:#5b6b66">${esc(F.ticker || "")}</span></b>
      <span class="px">${esc(fmt(num(F.price)))} ${esc(F.currency || "")} <span style="color:${up ? "#1d9a64" : "#d9472f"};font-size:15px">${F.change_pct == null ? "" : (up ? "+" : "") + esc(fmt(num(F.change_pct), "%"))}</span></span></div>
    <div class="hs" style="--c:${col};--v:${V ? V.score : 0}">
      <div class="ring"><span>${V ? V.score : "…"}</span></div>
      <div><div class="band2">${V ? esc(V.band[0]) : "계산 중"}</div>
        ${V ? (rs.length ? `<ul class="why">${rs.map(x => `<li><i style="color:${ic[x.k][1]}">${ic[x.k][0]}</i>${esc(x.t)}</li>`).join("")}</ul>` : "")
          : `<div class="vd">계산 중이에요</div>`}
        ${V && V.raw !== V.score ? `<div class="vsub">기본 점수 ${V.raw}점 → 규칙 상한 적용 ${V.score}점</div>` : ""}</div></div>
    ${P?.noBuy ? `<div class="plan mline" style="margin-top:6px">매매 계획은 슈퍼트렌드가 녹색이 되면 계산돼요</div>`
      : P ? `<details class="plan"${V?.band[1] === "buy" ? " open" : ""}><summary>${V?.band[1] === "buy" ? `매매 계획 <small>진입 ${fmt(r2(P.entry))} · 손절 ${fmt(r2(P.stop))} · 비중 ${(V?.half ? P.size / 2 : P.size).toFixed(1)}%</small>` : `매매 계획 <small>지금은 매수 자리가 아니라 참고용 · 오늘 종가에 산다고 가정</small>`}</summary>
      ${P.st ? stPlanHTML(P) : `<div class="pg"><div>진입<span>${fmt(r2(P.entry))}</span></div><div>손절<span>${fmt(r2(P.stop))}</span><em style="font-style:normal;font-size:12px;color:#d9472f">-${pct(P.riskPct)}</em></div>
        <div>목표<span>${fmt(r2(P.target ?? P.target2R))}</span></div><div>손익비<span>${P.rr == null ? "2.0R" : P.rr.toFixed(1) + " : 1"}</span></div><div>권장 비중<span>${P.size.toFixed(1)}%</span></div></div>
        <div class="mline">${P.lev ? "레버리지 ETF: -7% 손절, 최대 2주 보유" : `EMA20${P.exitEma ? "(" + fmt(r2(P.exitEma)) + ")" : ""} 종가 이탈 시 청산`}</div>`}
      ${F.next_earnings_date ? `<div class="mline">다음 실적 발표 ${esc(F.next_earnings_date)}</div>` : ""}</details>` : ""}`;
}

function stPlanHTML(P) {
  const tp = (v, c) => `<em style="font-style:normal;font-size:12px;color:${c}">${v >= P.entry ? "+" : ""}${pct((v - P.entry) / P.entry)}</em>`;
  return `<div class="pg"><div>진입<span>${fmt(r2(P.entry))}</span></div>
      <div>손절<span>${fmt(r2(P.stop))}</span>${tp(P.stop, "#d9472f")}</div>
      <div>1차 2R<span>${fmt(r2(P.target2R))}</span>${tp(P.target2R, "#1d9a64")}</div>
      <div>저항<span>${P.res ? fmt(r2(P.res)) : "—"}</span>${P.res ? tp(P.res, "#5b6b66") : ""}</div>
      <div>권장 비중<span>${P.size.toFixed(1)}%</span></div></div>
    <div class="mline">손절 기준: ${esc(P.stopWhy || "")} · 2R에서 절반 익절 · 나머지는 슈퍼트렌드 선 종가 이탈까지</div>`;
}

function renderExtra() {
  const S = R.S, P = R.P, V = R.verdict, sc = R.scores?.mine;
  if (!S) { $("extra").innerHTML = ""; return; }
  const F = S.F, T = S.T, f = v => v == null ? "—" : v.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
  const sec = [];
  const mk = { pass: ["○", "#1d9a64"], fail: ["×", "#d9472f"], unknown: ["?", "#9aa9a3"] };
  if (sc) sec.push(["점수 계산 · 내 매매법 채점표", `<table><tbody>${sc.items.map(c => `<tr><td style="width:22px;font-weight:900;color:${mk[c.r][1]}">${mk[c.r][0]}</td><td>${esc(c.t)}${c.n ? `<br><small style="opacity:.75">${esc(c.n)}</small>` : ""}</td><td class="r">${c.pts}점</td></tr>`).join("")}
    <tr class="pick"><td></td><td>점수</td><td class="r">${V ? V.raw : sc.score}${V && V.raw !== V.score ? ` → ${V.score}` : ""}</td></tr></tbody></table>
    <p class="tag">점수 = 충족 항목 배점 ÷ 판정 가능 항목 배점 × 100. 80점 이상 매수 검토 · 65점 이상 관심 · 그 아래 매수 제외.${V && V.raw !== V.score ? ` 규칙 상한 적용: ${esc(V.veto[0] || V.market || V.setup || "슈퍼트렌드 빨강")}.` : ""}</p>`]);
  if (P && !P.st) sec.push(["손절 방식 비교", `<table><tbody>
    <tr class="${P.useSup ? "" : "pick"}"><td>2 ATR${P.atrEst ? " (추정)" : ""}</td><td class="r">${f(P.atrStop)}</td><td class="r">-${pct((P.entry - P.atrStop) / P.entry)}</td></tr>
    <tr class="${P.useSup ? "pick" : ""}"><td>지지선${P.base ? " " + f(P.base) : ""} − 0.5 ATR</td><td class="r">${f(P.supStop)}</td><td class="r">${P.supStop ? "-" + pct((P.entry - P.supStop) / P.entry) : "—"}</td></tr></tbody></table>
    <p class="tag">더 가까운 쪽(손실이 작은 쪽)을 씁니다. 권장 비중 = 허용 손실 ${P.acct}% ÷ 손절폭, 종목당 최대 ${P.cap ?? 25}%.</p>`]);
  const vr = num(T.volume_recent) && num(T.avg_volume_20) ? num(T.volume_recent) / num(T.avg_volume_20) : null;
  const items = [["EMA 10/20", `${fmt(num(T.ema10))} / ${fmt(num(T.ema20))}`], ["EMA 50/200", `${fmt(num(T.ema50))} / ${fmt(num(T.ema200))}`], ["CCI(20)", fmt(num(T.cci20))], ["ADX(14)", fmt(num(T.adx14))],
    ["RSI(14)", fmt(num(T.rsi14))], ["거래량/20일 평균", vr ? `${vr.toFixed(2)}배 · ${volLabel(vr)}${halfDay(F, T) ? ` (${halfDay(F, T)})` : ""}` : "—"], ["위쪽 매물대", fmt(num(T.overhead_poc))], ["ATR(14)", fmt(num(T.atr14))],
    ["1개월 수익률", fmt(num(T.return_1m_pct), "%")], ["3개월 수익률", fmt(num(T.return_3m_pct), "%")], ["지수 3개월", fmt(num(T.index_return_3m_pct), "%")], ["52주 고점", fmt(num(T.high_52w))]];
  sec.push(["차트 지표 · 출처", `<p class="tag" style="margin:0 0 6px">${esc(T._src || "")}</p><dl class="kv">${items.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`]);
  $("extra").innerHTML = `<div class="xs">${sec.map(([t, b]) => `<details class="x"><summary>${t}</summary><div class="in">${b}</div></details>`).join("")}</div>`;
}
function renderMarketCard() {
  const M = R.M || (MJ ? mergeMarket(MJ) : null), el = $("mkt");
  if (!M || !M.indices) { el.style.display = "none"; return; }
  const F = R.S?.F, focus = F ? (isKR(F) ? "kr" : "us") : null;
  const badge = g => `<span class="rg ${g === "상승장" ? "up" : g === "하락장" ? "dn" : "side"}">${esc(g || "—")}</span>`;
  const o = v => v === true ? '<span class="ok">위</span>' : v === false ? '<span class="no">아래</span>' : '<span style="opacity:.6">확인 불가</span>';
  const mk = (key, label, g, names) => { const st = STRAT[g] || ["—", ""];
    return `<div class="mcol ${focus === key ? "focus" : ""}"><div class="mt">${label} ${badge(g)}${focus === key ? '<small>내 종목 시장</small>' : ""}</div>
      <div class="ms"><b>${st[0]}</b> · ${st[1]}</div>
      <table class="mi"><tbody>${(M.indices || []).filter(x => names.includes(x.name)).map(x => `<tr><td>${esc(x.name)}${x.close != null ? `<br><small style="opacity:.75">${esc(fmt(num(x.close)))}</small>` : ""}</td><td>50일선 ${o(x.above50)}</td><td>200일선 ${o(x.above200)}${x.gap200 != null ? `<br><small style="opacity:.75">${x.gap200 >= 0 ? "+" : ""}${x.gap200.toFixed(1)}%</small>` : ""}</td><td class="r ${num(x.chg_1w_pct) >= 0 ? "ok" : "no"}">${x.chg_1w_pct == null ? "—" : (num(x.chg_1w_pct) >= 0 ? "+" : "") + num(x.chg_1w_pct).toFixed(1) + "%"}</td></tr>`).join("")}</tbody></table>
      ${sumLine(key)}${evBlock(key, true)}${evBlock(key)}</div>`; };
  function sumLine(key) {
    const it = M.tally?.[key]?.lean, st = M.tally_short?.[key]?.lean; if (!it && !st) return "";
    const c = o => o.includes("상승") ? "ok" : o.includes("하락") ? "no" : "";
    const tr = it ? (it.includes("상승") ? "상승 추세" : it.includes("하락") ? "하락 추세" : "방향 탐색") : "—";
    const sh = st || "—", shTxt = sh.includes("상승") ? sh.replace("상승 우세", "반등·상승 우세") : sh;
    return `<div class="ovl two"><span>1~3개월</span><b class="${c(tr)}">${esc(tr)}</b><small>추세 지표 ${esc(it || "—")}</small>
      <span>1~2주</span><b class="${c(sh)}">${esc(shTxt)}</b><small>단기 지표 ${esc(st || "—")}</small></div>`;
  }
  const ic = { up: ["▲", "ok"], down: ["▼", "no"], flat: ["–", "nf"] };
  const evRow = e => `<div class="evr"><span class="${ic[e.signal]?.[1] || "nf"}">${ic[e.signal]?.[0] || "–"}</span><span>${esc(e.label)} <b>${esc(e.value)}</b><small>${esc(e.note)}</small></span></div>`;
  function evBlock(key, short) {
    const E = (short ? M.short : M.evidence)?.[key], T = (short ? M.tally_short : M.tally)?.[key]; if (!E?.length || !T) return "";
    const lead = T.lean.includes("하락") ? "down" : T.lean.includes("상승") ? "up" : null;
    let key3 = lead ? E.filter(e => e.signal === lead) : E.filter(e => e.signal !== "flat");
    if (!key3.length) key3 = E; key3 = key3.slice(0, 3);
    return `<div class="evb"><div class="evt"><b class="${lead === "up" ? "ok" : lead === "down" ? "no" : ""}">${short ? "단기 1~2주" : "추세 1~3개월"} · ${esc(T.lean)}</b>
        <span class="evbar"><i class="u" style="flex:${T.up}"></i><i class="f" style="flex:${T.flat}"></i><i class="d" style="flex:${T.down}"></i></span>
        <small>상승 ${T.up} · 중립 ${T.flat} · 하락 ${T.down}</small></div>
      ${key3.map(evRow).join("")}
      <details class="evd"><summary>근거 ${E.length}개 전부 보기</summary>${E.map(evRow).join("")}</details>
      ${!short && M.turn?.[key]?.length ? `<div class="turn"><b>${lead === "up" ? "꺾이는 신호" : "돌아서는 신호"}</b>${M.turn[key].slice(0, 3).map(t => `<div>· ${esc(t)}</div>`).join("")}</div>` : ""}</div>`;
  }
  el.style.display = "block";
  el.innerHTML = `<div class="wh2">장 흐름 <span>${esc(M.as_of || "")} 종가 · 일봉으로 직접 계산한 이동평균선</span></div>
        <div class="mgrid">${mk("us", "미국", M.regime_us, ["나스닥", "S&P500"])}${mk("kr", "한국", M.regime_kr, ["코스피", "코스닥"])}</div>
    ${M.evidence ? `<div style="font-size:12px;color:var(--lime);opacity:.65;margin-top:8px">근거는 모두 지수 일봉 데이터로 코드가 계산했어요. 방향을 보여줄 뿐 확정 예측이 아니에요.</div>` : ""}
    <div class="mmac">VIX <b>${esc(fmt(num(M.vix)))}</b> ${vixTag(num(M.vix))} · 달러 <b>${esc(M.dxy || "—")}</b> · 미 10년물 <b>${esc(fmt(num(M.us10y), "%"))}</b> · 원달러 <b>${esc(fmt(num(M.usdkrw)))}</b></div>`
  // 공포 매수 신호(지수 자체): 지난 10년 VIX 30 이상일 때 나스닥100을 샀다면 6개월 평균 +23%(81% 수익) — 개별 종목 스윙과는 다름
  ; { const v = num(M.vix); let fear = ""; if (v >= 30) fear = `<div class="mline" style="background:#fff4d6;color:#7a5200;border-radius:10px;padding:6px 10px;margin-top:6px">😱 <b>공포 매수 구간</b> · VIX ${fmt(v)} · 지난 10년 VIX 30 이상일 때 나스닥100을 샀다면 6개월 뒤 평균 +23%(81%가 수익). <b>미국 지수 ETF를 나눠서</b> 모으기 좋은 때예요. 개별 종목 스윙은 지수 200일선 회복 뒤가 유리해요. 한국은 이런 효과가 없었어요.</div>`;
    else if (v >= 25) fear = `<div class="mline" style="opacity:.85;margin-top:4px">VIX ${fmt(v)} · 공포 구간(30)에 가까워요. 30을 넘으면 미국 지수 ETF 분할 매수 신호가 떠요.</div>`;
    if (fear) el.insertAdjacentHTML("beforeend", fear); }
}
const renderAll = () => { renderHero(); renderMarketCard(); renderExtra(); document.dispatchEvent(new Event("aic:render")); };

// ── 전체 흐름: 장 흐름 → 일봉 지표 → 매매 계획 → 채점 (전부 코드, API 키 필요 없음) ──
let busy = false;
async function convene(tk, force, mkt) {
  if (busy) return;
  busy = true; $("go").disabled = true; showErr("");
  R = { tk, mkt, at: new Date().toISOString(), scores: {} }; renderAll();
  try {
    setStatus("장 흐름 확인 중…");
    let M = null; try { M = await getMarket(); } catch (e) {}
    R.M = M; renderMarketCard();
    setStatus("일봉 데이터를 받아 지표 계산 중…");
    const S = await getStock(tk, mkt);
    R.S = S;
    const P = makePlan(S.F, S.T); R.P = P;
    const sc = scoreAgent(MINE, null, S, M, P); R.scores = { mine: sc };
    R.verdict = finalVerdict(sc, S, M, P); R.stage = "done";
    renderAll();
    setStatus(`완료 · ${S.F.as_of} 기준`);
    saveHistory();
  } catch (e) {
    setStatus(""); R = { tk, mkt, M: R.M }; renderAll();
    showErr(e.message || String(e));
  } finally { busy = false; $("go").disabled = false; }
}

// ── 지난 분석 (설정 안에서만 보기) ──
const HKEY = "aic-hist4";
const kstDay = iso => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(0, 10);
const keyOf = t => String(t || "").trim().toLowerCase();
function saveHistory() {
  const k = keyOf(R.tk), tick = keyOf(R.S?.F?.ticker);
  const h = store.get(HKEY, []).filter(x => !(keyOf(x.tk) === k || (tick && keyOf(x.S?.F?.ticker) === tick)));
  h.unshift(R); store.set(HKEY, h.slice(0, 20)); drawHist();
}
function showSaved(x, note) {
  R = x; $("tk").value = x.tk; showErr(""); renderAll();
  $("status").innerHTML = `${esc(note)} · ${esc(new Date(x.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }))} <button type="button" id="redo" class="mini">새로 분석</button>`;
  $("redo").addEventListener("click", () => convene(x.tk, true, x.mkt));
}
function drawHist() {
  const h = store.get(HKEY, []);
  $("hist").innerHTML = h.length ? h.map((x, i) => {
    const v = x.verdict; const c = !v ? "" : v.band[1] === "buy" ? "#2fbf7f" : v.band[1] === "watch" ? "#f5b21b" : "#ff6f59";
    return `<button type="button" class="hrow" data-i="${i}"><span><b>${esc(x.S?.F?.name || x.tk)}</b> <small>${esc(x.S?.F?.ticker || "")}</small></span>
      <span style="color:${c};font-weight:700">${v ? v.score + "점 " + v.band[0] : "—"}</span><small>${esc(new Date(x.at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" }))}</small></button>`;
  }).join("") + `<button type="button" id="clearHist" class="mini" style="margin-top:8px">기록 모두 지우기</button>` : `<p style="margin:0;font-size:14px;opacity:.7">아직 분석한 종목이 없어요.</p>`;
  $("clearHist")?.addEventListener("click", () => { store.set(HKEY, []); drawHist(); });
}
$("hist").addEventListener("click", e => {
  const b = e.target.closest(".hrow"); if (!b || busy) return;
  const x = store.get(HKEY, [])[+b.dataset.i]; if (!x) return;
  $("setup").style.display = "none"; showSaved(x, "저장된 분석"); window.scrollTo({ top: 0, behavior: "smooth" });
});
drawHist();
renderMarketCard();
loadMarketJson().then(j => { if (j) { MJ = j; if (!R.M) { R.M = mergeMarket(j); renderMarketCard(); } } });
$("f").addEventListener("submit", e => { e.preventDefault(); const t = $("tk").value.trim(); if (t) convene(t); });
loadNames();

// ── 추가 기능(features.js · swing.js)에 필요한 것만 공개 ──
window.AIC = { store, esc, num, clamp, fmt, getMarket, mergeMarket, regimeFor, isKR, STRAT, setStatus, showErr, cfg, today,
  quote: (t, m) => getStock(t, m), resolve: resolveTicker,
  get R() { return R; }, get busy() { return busy; }, set busy(v) { busy = v; },
  convene: (t, m) => { $("tk").value = t; return convene(t, false, m); }, save: () => { if (R?.S) saveHistory(); }, hist: () => store.get(HKEY, []) };
}
