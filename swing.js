// 종목 찾기: 윌리엄 오닐 컵 위드 핸들 + CAN SLIM (GitHub Actions가 매일 장 마감 후 screener.json 계산)
// 패턴만 보지 않고 실적(C·A)·상대강도(L)·수급(I)·시장(M)까지 같이 확인
{
const A = window.AIC; if (!A) throw new Error("app.js가 먼저 필요해요");
const $ = id => document.getElementById(id);
const { esc, store } = A;
const S = Object.assign({ mkt: "kr", view: "big" }, store.get("aic-swing", {}));
if (!["big", "pull", "cup"].includes(S.view)) S.view = "big";
for (const b of $("sView").querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === S.view);
$("sView").onclick = e => { const b = e.target.closest("button"); if (!b) return; S.view = b.dataset.v; store.set("aic-swing", S);
  for (const x of $("sView").querySelectorAll("button")) x.classList.toggle("on", x === b); render(); };
let J = null;

for (const b of $("sMkt").querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === S.mkt);
$("sMkt").onclick = e => { const b = e.target.closest("button"); if (!b) return; S.mkt = b.dataset.v; store.set("aic-swing", S);
  for (const x of $("sMkt").querySelectorAll("button")) x.classList.toggle("on", x === b); render(); };

const money = (v, m) => v == null ? "—" : m === "kr" ? "₩" + Math.round(v).toLocaleString("ko-KR") : "$" + Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
const sg = v => v == null ? "?" : (v > 0 ? "+" : "") + Number(v).toFixed(0) + "%";
const md = d => d && /^\d{4}-/.test(d) ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "";
const KIND = [[/semiconductor materials|semiconductor equip/i, "반도체 장비"], [/semiconductor|반도체/i, "반도체"], [/communications equip|통신장비/i, "통신장비"], [/hardware|storage|peripheral/i, "IT 하드웨어"],
  [/electronic comp|electronic equip|전자장비|전자부품/i, "전자부품"], [/software|소프트웨어/i, "소프트웨어"], [/aerospace|defense|항공|방산/i, "방산·항공"], [/biotech|생물공학|생명과학/i, "바이오"], [/pharma|제약/i, "제약"],
  [/health care equip|의료/i, "의료기기"], [/bank|은행/i, "은행"], [/insurance|보험/i, "보험"], [/capital markets|증권/i, "증권"], [/internet|interactive|양방향/i, "인터넷"], [/electrical|전기장비|전기제품/i, "전력기기"],
  [/utilities|electric util|전력/i, "전력"], [/oil|gas|에너지|석유/i, "에너지"], [/retail|유통|판매/i, "유통"], [/entertain|방송|엔터/i, "엔터"], [/cosmetic|화장품/i, "화장품"], [/auto|자동차/i, "자동차"],
  [/food|beverage|식품|음료/i, "식음료"], [/machinery|기계/i, "기계"], [/construction|engineering|건설/i, "건설"], [/ship|조선/i, "조선"], [/chemical|화학/i, "화학"], [/metal|steel|철강|비철/i, "금속"], [/게임/, "게임"]];
const SEC = { "Information Technology": "기술주", "Health Care": "헬스케어", "Financials": "금융주", "Consumer Discretionary": "소비재", "Consumer Staples": "필수소비재",
  "Energy": "에너지", "Industrials": "산업재", "Materials": "소재", "Utilities": "유틸리티", "Real Estate": "부동산", "Communication Services": "커뮤니케이션" };
const kind = p => { for (const s of [p.ind, p.sec]) { if (!s) continue; const k = KIND.find(([re]) => re.test(s)); if (k) return k[1]; } return SEC[p.sec] || (/[가-힣]/.test(p.ind || "") ? p.ind.slice(0, 8) : ""); };
const code = (p, m) => m === "kr" ? p.code : p.ticker;

// 컵 모양 미니 차트: 종가 선 + 피벗(매수점) 점선 + 왼쪽 고점·바닥·오른쪽 고점 표시
function spark(sp, grade) {
  const c = sp?.c; if (!c?.length) return "";
  const W = 300, H = 74, lo = Math.min(...c, sp.pivot) , hi = Math.max(...c, sp.pivot), y = v => H - 6 - (v - lo) / (hi - lo || 1) * (H - 12), x = i => i / (c.length - 1) * W;
  const pts = c.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const dot = (i, col) => i >= 0 && i < c.length ? `<circle cx="${x(i).toFixed(1)}" cy="${y(c[i]).toFixed(1)}" r="3.2" fill="${col}"/>` : "";
  const lc = grade <= 1 ? "#1d9a64" : "#00463c";
  return `<svg viewBox="0 0 ${W} ${H}" class="cupsv" preserveAspectRatio="none" aria-label="컵 모양 차트">
    <line x1="0" x2="${W}" y1="${y(sp.pivot).toFixed(1)}" y2="${y(sp.pivot).toFixed(1)}" stroke="#d99a00" stroke-dasharray="4 3" stroke-width="1.2"/>
    <polyline points="${pts}" fill="none" stroke="${lc}" stroke-width="1.8" stroke-linejoin="round"/>
    ${dot(sp.iL, "#5b6b66")}${dot(sp.ib, "#d9472f")}${dot(sp.r, "#5b6b66")}
    <text x="${W - 2}" y="${Math.max(10, y(sp.pivot) - 3).toFixed(1)}" text-anchor="end" font-size="10" fill="#b07a00">매수점</text></svg>`;
}

// C 분기 이익 · A 연간 이익 · N 신고가 근처 · S 돌파 거래량 · L 주도주(상대강도) · I 기관 매수 · M 시장 상승장
const LET = [["C", "분기 이익"], ["A", "연간 이익"], ["N", "신고가"], ["S", "거래량"], ["L", "주도주"], ["I", "기관"], ["M", "시장"]];
function card(x, i, m) {
  const cu = x.cup, f = x.fund, good = x.verdict.startsWith("매수 후보");
  const vcls = good ? "go" : /대기|OK/.test(x.verdict) && x.good ? "" : "ref";
  const chk = LET.map(([k, n]) => { const v = x.chk[k]; return `<span class="cl ${v === true ? "y" : v === false ? "n" : "u"}" title="${n}">${k}</span>`; }).join("");
  const aeps = (f.a_eps || []).filter(v => v != null);
  return `<button type="button" class="pc" data-t="${esc(code(x, m))}">
    <div class="hd"><span style="font:900 18px 'Inter Tight';color:#00463c;min-width:18px">${i + 1}</span><span class="nm">${esc(x.name)}${kind(x) ? ` <small>${esc(kind(x))}</small>` : ""} <small>${esc(code(x, m))}</small></span>
      <span class="bd ${vcls}">${esc(x.verdict)}</span><span style="margin-left:auto;font:900 18px 'Inter Tight';color:#00463c">${x.score}<small style="font-size:12px;color:#5b6b66">점</small></span></div>
    <div class="ln" style="color:${x.grade <= 1 ? "#1d9a64" : "#7a5200"};font-weight:700;margin-top:2px">${esc(x.state)}</div>
    ${spark(x.spark, x.grade)}
    <div class="grid"><div>${x.grade === 4 ? "예상 매수점" : "매수점(피벗)"}<b>${money(x.pivot, m)}</b></div><div>현재가<b>${money(x.price, m)}</b></div>
      <div>손절 −7%<b style="color:#d9472f">${money(x.stop, m)}</b></div><div>매도: 50일선 종가 이탈<b style="color:#33433e">${x.sma50 ? money(x.sma50, m) : "—"}${x.sma50 && x.sma50 > x.stop ? "" : x.sma50 ? ' <small style="font-size:11px;color:#5b6b66">(손절선 아래)</small>' : ""}</b></div></div>
    <div class="cls">${chk}<small>CAN SLIM</small></div>
    ${(() => { const NM = { C: `분기 이익 ${sg(f.c_eps)}·매출 ${sg(f.c_rev)}(이익 +10% 또는 매출 +15% 필요)`, A: "최근 1년 이익 감소", N: "52주 고점과 거리", S: "돌파 거래량 부족", L: `상대강도 ${x.rs}(60 필요)`, I: "기관·외국인 매도", M: "시장 약세" };
      const bad = LET.filter(([k]) => x.chk[k] === false).map(([k]) => `${k} ${NM[k]}`); return bad.length ? `<div class="ln" style="font-size:12.5px;color:#b3321b">✕ ${esc(bad.join(" · "))}</div>` : ""; })()}
    <div class="ln" style="font-size:12.5px;color:#33433e">${cu.fit != null ? (cu.fit <= 0.13 ? `<b style="color:#00463c">교과서 모양 ${cu.fit <= 0.08 ? "아주 비슷" : cu.fit <= 0.11 ? "비슷" : "대체로 비슷"}</b> · ` : `<span style="color:#7a5200">교과서 모양과 차이 있음</span> · `) : ""}컵 −${cu.depth}% · ${cu.weeks}주 · ${cu.hdays ? `손잡이 ${cu.hdays}일 −${cu.hdepth}%` : "손잡이 없음"}${cu.hvol != null ? ` · 손잡이 거래량 ${cu.hvol}배` : ""}${cu.vr != null ? ` · 돌파 거래량 ${cu.vr}배` : ""}</div>
    <div class="ln" style="font-size:12.5px;color:#33433e">분기 ${esc(f.c_basis || "EPS")} ${sg(f.c_eps)}${f.c_rev != null ? ` · 매출 ${sg(f.c_rev)}` : ""} · 연간 EPS ${aeps.length ? aeps.map(sg).join("→") : "?"} · 상대강도 ${x.rs}${f.roe != null ? ` · ROE ${f.roe}%` : ""}${x.flow20 != null ? ` · 기관·외국인 ${x.flow20 > 0 ? "순매수" : "순매도"}` : ""}</div>
    ${x.earn_days != null && x.earn_days >= 0 && x.earn_days <= 14 ? `<div class="ln" style="color:#8a2412;font-size:12.5px">⚠ 실적 발표 D-${x.earn_days} · 발표 전 돌파는 갭 위험</div>` : ""}
  </button>`;
}

// ── 시가총액 상위 20: 내 슈퍼트렌드 매매법 + 실적 + 가격(PEG) + 애널리스트 목표가 ──
const capTxt = (v, m) => v == null ? "" : m === "kr" ? (v >= 10000 ? `${(v / 10000).toFixed(v >= 1e5 ? 0 : 1)}조원` : `${Math.round(v).toLocaleString()}억원`) : v >= 1e12 ? `${(v / 1e12).toFixed(2)}조 달러` : `${Math.round(v / 1e8).toLocaleString()}억 달러`;
const PMAX = { 추세: 25, 타점: 25, 실적: 20, 가격: 15, 목표가: 15 };
function bigCard(x, m) {
  const s = x.st, f = x.fund, px = x.price, pc = v => v == null ? "" : ` (${v >= px ? "+" : ""}${((v / px - 1) * 100).toFixed(1)}%)`;
  const vcls = x.tier === 0 ? "go" : x.tier === 3 ? "ref" : x.tier === 1 ? "" : "ref";
  const chips = Object.entries(x.parts).map(([k, v]) => `<span class="pt ${v >= PMAX[k] * 0.66 ? "y" : v === 0 ? "n" : ""}">${k} ${v}/${PMAX[k]}</span>`).join("");
  const stTxt = s.green ? `<span style="color:#1d9a64;font-weight:700">슈퍼트렌드 녹색 ${s.days}일째</span> · 선 ${money(s.line, m)} (ATR ${s.dist}배 아래)` : `<span style="color:#d9472f;font-weight:700">슈퍼트렌드 빨강 ${s.days}일째</span>`;
  return `<button type="button" class="pc" data-t="${esc(code(x, m))}">
    <div class="hd"><span style="font:900 13px 'Inter Tight';color:#5b6b66;min-width:22px">#${x.rank}</span><span class="nm">${esc(x.name)}${kind(x) ? ` <small>${esc(kind(x))}</small>` : ""} <small>${esc(code(x, m))}</small></span>
      <span class="bd ${vcls}">${esc(x.verdict)}</span><span style="margin-left:auto;font:900 18px 'Inter Tight';color:#00463c">${x.score}<small style="font-size:12px;color:#5b6b66">점</small></span></div>
    <div class="ln" style="font-size:12.5px;color:#5b6b66">시총 ${capTxt(x.mcap, m)} · 3개월 ${sg(x.r3)}</div>
    <div class="ln" style="font-size:13px">${stTxt}</div>
    <div class="ln" style="font-size:13px;font-weight:700;color:${s.entries.length ? "#1d9a64" : "#7a5200"}">${s.entries.length ? `진입 신호 · ${s.entries.map(e => ({ 눌림: "① 눌림", 돌파: "② 돌파", 전환: "③ 전환" })[e]).join(" ")}` : esc(s.wait || "")}</div>
    <div class="grid"><div>현재가<b>${money(px, m)}</b></div><div>손절${s.stop_why ? ` <small style="font-size:11px">${esc(s.stop_why)}</small>` : ""}<b style="color:#d9472f">${s.stop ? money(s.stop, m) + pc(s.stop) : "—"}</b></div>
      <div>바로 위 저항<b>${s.res ? money(s.res, m) + pc(s.res) : "없음(신고가권)"}</b></div><div>애널리스트 목표가<b style="color:#1d9a64">${f.target ? money(f.target, m) + pc(f.target) : "—"}</b></div></div>
    <div class="ln" style="font-size:12.5px;color:#33433e">분기 이익 ${sg(f.c_eps)}${f.c_rev != null ? ` · 매출 ${sg(f.c_rev)}` : ""} · 예상 PER ${f.fpe ?? "—"} · 예상 이익 성장 ${sg(f.fg)}${f.peg != null ? ` · PEG ${f.peg}` : ""}</div>
    ${s.entries.length && s.res && s.rr != null && s.rr < 2 ? `<div class="ln" style="font-size:12.5px;color:#8a2412">⚠ 바로 위 저항 ${money(s.res, m)}까지 ${pc(s.res).replace(/[()\s]/g, "")} · 손익비 ${s.rr} : 1 → 저항에서 밀릴 수 있어요. 종가로 넘는 걸 보고 사면 더 안전해요</div>` : ""}
    <div class="pts">${chips}</div>
  </button>`;
}
function renderBig(m, R) {
  const L = R.big20 || [], bull = R.regime === "상승장";
  if (!L.length) { $("sOut").innerHTML = `<div class="sw-empty">시가총액 상위 20 점검을 처음 계산하는 중이에요. 몇 분 뒤 다시 열어주세요.</div>`; return; }
  const G = [[0, "🟢 매수 타점", ""], [1, "🟡 좋은 종목 · 대기", "점수는 좋지만 오늘은 타점이 아니거나, 시장이 약하고 정배열도 아님"],
    [2, "⚪ 관망", "녹색이지만 실적·가격·목표가 점수가 낮음"], [3, "🔴 매수 금지", "슈퍼트렌드 빨강 · 내 매매법상 사지 않음"]];
  let h = `<div class="rc" style="margin-top:10px"><div><b>${m === "kr" ? "한국" : "미국"} 시가총액 상위 20</b> · ${md(R.as_of)} 종가 기준</div>
    <div style="font-size:13px;margin-top:4px">${bull ? "🟢 시장: 지수가 200일선 위" : `🔴 시장: ${esc(R.regime || "약세")} · 종목이 정배열일 때만 비중 절반으로`}</div>
    <div style="font-size:12px;color:#5b6b66;margin-top:4px">추세 25 · 타점 25(내 슈퍼트렌드 매매법) · 실적 20 · 가격(PEG) 15 · 애널리스트 목표가 15. 손절은 슈퍼트렌드 선(멀면 최근 저점·EMA20).</div></div>`;
  const BUY = L.filter(x => x.tier === 0), REST = L.filter(x => x.tier !== 0);
  h += BUY.length ? `<div class="sw-h">🟢 지금 매수해도 되는 종목 ${BUY.length}개 <small>슈퍼트렌드 녹색 + 타점 + 60점 이상 + (상승장 또는 종목 정배열) · 저항이 가까우면 ⚠ 표시</small></div>` + BUY.map(x => bigCard(x, m)).join("")
    : `<div class="sw-empty"><b>오늘은 매수해도 되는 종목이 없어요.</b><br>${bull ? "타점이 나온 종목이 없어요." : "시장이 약해서 정배열(EMA 10>20>50>200)인 종목만 보는데, 그중 오늘 타점이 나온 종목이 없어요."}</div>`;
  if (REST.length) h += `<details class="ngw"><summary>나머지 ${REST.length}개 보기 <small>대기 ${REST.filter(x => x.tier === 1).length} · 관망 ${REST.filter(x => x.tier === 2).length} · 매수 금지 ${REST.filter(x => x.tier === 3).length}</small></summary>`
    + G.slice(1).map(([t, nm, sub]) => { const P = REST.filter(x => x.tier === t); return P.length ? `<div class="sw-h">${nm} <small>${sub}</small></div>` + P.map(x => bigCard(x, m)).join("") : ""; }).join("") + `</details>`;
  $("sOut").innerHTML = h + `<p style="font-size:12px;color:var(--lime);opacity:.75;margin-top:12px">매일 장 마감 후 자동 계산. 종목을 누르면 7인 위원회 분석으로 이어져요.</p>`;
}

// ── 눌림목: 전체 종목에서 내 매매법 ① 눌림 신호, 상대강도 높은 순 ──
function pullCard(x, i, m) {
  const s = x.st, px = x.price, pc = v => v == null ? "" : ` (${v >= px ? "+" : ""}${((v / px - 1) * 100).toFixed(1)}%)`;
  return `<button type="button" class="pc" data-t="${esc(code(x, m))}">
    <div class="hd"><span style="font:900 18px 'Inter Tight';color:#00463c;min-width:18px">${i + 1}</span><span class="nm">${esc(x.name)}${kind(x) ? ` <small>${esc(kind(x))}</small>` : ""} <small>${esc(code(x, m))}</small></span>
      <span class="bd ${x.tier === 0 ? "go" : ""}">${esc(x.verdict)}</span><span style="margin-left:auto;font:900 13px 'Inter Tight';color:#5b6b66">상대강도 <b style="font-size:17px;color:#00463c">${x.rs ?? "—"}</b></span></div>
    <div class="ln" style="font-size:13px"><span style="color:#1d9a64;font-weight:700">슈퍼트렌드 녹색 ${s.days}일째 · 정배열</span> · CCI ${s.cci} 반등 · 3개월 ${sg(x.r3)}</div>
    <div class="grid"><div>현재가<b>${money(px, m)}</b></div><div>손절${s.stop_why ? ` <small style="font-size:11px">${esc(s.stop_why)}</small>` : ""}<b style="color:#d9472f">${s.stop ? money(s.stop, m) + pc(s.stop) : "—"}</b></div>
      <div>바로 위 저항<b>${s.res ? money(s.res, m) + pc(s.res) : "없음(신고가권)"}</b></div><div>슈퍼트렌드 선<b>${money(s.line, m)}</b></div></div>
    ${s.res && s.rr != null && s.rr < 2 ? `<div class="ln" style="font-size:12.5px;color:#8a2412">⚠ 바로 위 저항까지 손익비 ${s.rr} : 1 → 저항에서 밀릴 수 있어요</div>` : ""}
  </button>`;
}
// ── 장대양봉 후 눌림 (그림 모양): 캔들 미니 차트 + 이평선 ──
function candles(B, x) {
  const n = B.c.length; if (!n) return "";
  const W = 300, H = 92, all = [...B.h, ...B.l, ...B.m.filter(v => v != null), x.stop, x.peak, ...(x.sup != null ? [x.sup] : [])], lo = Math.min(...all), hi = Math.max(...all);
  const y = v => (H - 6 - (v - lo) / (hi - lo || 1) * (H - 12)).toFixed(1), bw = W / n, X = i => (i + 0.5) * bw;
  let g = "";
  for (let i = 0; i < n; i++) {
    const up = B.c[i] >= B.o[i], col = up ? "#d9472f" : "#2f6fd9";   // 한국식: 양봉 빨강, 음봉 파랑
    g += `<line x1="${X(i).toFixed(1)}" x2="${X(i).toFixed(1)}" y1="${y(B.h[i])}" y2="${y(B.l[i])}" stroke="${col}" stroke-width="1"/>`;
    const t = y(Math.max(B.o[i], B.c[i])), b = y(Math.min(B.o[i], B.c[i]));
    g += `<rect x="${(X(i) - bw * 0.35).toFixed(1)}" y="${t}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(1, b - t).toFixed(1)}" fill="${col}"/>`;
  }
  const mp = B.m.map((v, i) => v == null ? null : `${X(i).toFixed(1)},${y(v)}`).filter(Boolean).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" class="cupsv" style="height:92px" preserveAspectRatio="none" aria-label="장대양봉 후 눌림 차트">
    <polyline points="${mp}" fill="none" stroke="#0f1a17" stroke-width="1.6"/>
    <line x1="0" x2="${W}" y1="${y(x.stop)}" y2="${y(x.stop)}" stroke="#d9472f" stroke-dasharray="3 3" stroke-width="1"/>
    ${x.sup != null ? `<line x1="0" x2="${W}" y1="${y(x.sup)}" y2="${y(x.sup)}" stroke="#b07a00" stroke-dasharray="5 3" stroke-width="1.2"/>` : ""}
    ${g}
    <circle cx="${X(n - 1).toFixed(1)}" cy="${y(B.l[n - 1])}" r="9" fill="none" stroke="#b04fd9" stroke-width="2" stroke-dasharray="3 2"/></svg>`;
}
function surgeCard(x, i, m) {
  const px = x.price, pc = v => `${v >= px ? "+" : ""}${((v / px - 1) * 100).toFixed(1)}%`;
  return `<button type="button" class="pc" data-t="${esc(code(x, m))}">
    <div class="hd"><span style="font:900 18px 'Inter Tight';color:#00463c;min-width:18px">${i + 1}</span><span class="nm">${esc(x.name)}${kind(x) ? ` <small>${esc(kind(x))}</small>` : ""} <small>${esc(code(x, m))}</small></span>
      <span class="bd ${x.tier === 0 ? "go" : ""}">${esc(x.verdict)}</span><span style="margin-left:auto;font:900 13px 'Inter Tight';color:#5b6b66">상대강도 <b style="font-size:17px;color:#00463c">${x.rs ?? "—"}</b></span></div>
    <div class="ln" style="font-size:13px;font-weight:700;color:${x.bounce ? "#1d9a64" : "#7a5200"}">${x.days}일 전 장대양봉 +${x.gain}% (거래량 ${x.svr}배) → ${x.depth}% 눌림 → 지지선(${esc(x.ma)} ${money(x.sup ?? 0, m)}) 도착 · ${x.bounce ? "오늘 반등 양봉" : "아직 반등 전"}</div>
    ${candles(x.bars, x)}
    <div class="grid"><div>현재가<b>${money(px, m)}</b></div><div>손절 <small style="font-size:11px">눌림 저점 아래</small><b style="color:#d9472f">${money(x.stop, m)} (${pc(x.stop)})</b></div>
      <div>1차 목표 <small style="font-size:11px">직전 고점</small><b style="color:#1d9a64">${money(x.peak, m)} (${pc(x.peak)})</b></div><div>손익비<b style="color:${(x.rr ?? 0) >= 2 ? "#1d9a64" : "#7a5200"}">${x.rr ?? "—"} : 1</b></div></div>
    <div class="ln" style="font-size:12.5px;color:#33433e">눌리는 동안 거래량은 장대양봉 날의 ${Math.round(x.pvr * 100)}% · 직전 고점에서 절반 팔고, 나머지는 20일선 종가 이탈 때</div>
  </button>`;
}
function renderPull(m, R) {
  const S2 = R.surges, L = R.pulls || [], bull = R.regime === "상승장";
  if (!S2) { $("sOut").innerHTML = `<div class="sw-empty">눌림목을 처음 계산하는 중이에요. 몇 분 뒤 다시 열어주세요.</div>`; return; }
  const BUY = S2.filter(x => x.tier === 0), WAIT = S2.filter(x => x.tier !== 0);
  let h = `<div class="rc" style="margin-top:10px"><div><b>${m === "kr" ? "한국" : "미국"} 눌림목</b> · ${md(R.as_of)} 종가 기준</div>
    <div style="font-size:13px;margin-top:4px">${bull ? "🟢 시장: 지수가 200일선 위 · 눌림 매수 가능" : `🔴 시장: ${esc(R.regime || "약세")} · 눌림은 상승장에서만 사요`}</div>
    <div style="font-size:12px;color:#5b6b66;margin-top:4px">거래량 실린 장대양봉으로 급등 → 거래량 줄며 며칠 눌림 → 지지선(10일·20일선, 장대양봉이 뚫은 직전 저항, 장대양봉 몸통 절반)까지 내려온 종목. 오늘 ${R.surge_n}종목. 대형주(${m === "kr" ? "시총 1조원" : "시총 100억 달러"} 이상)만. 차트의 노란 점선이 지지선, 빨간 점선이 손절선이에요.</div></div>`;
  h += BUY.length ? `<div class="sw-h">🟢 지금 매수해도 되는 눌림목 ${BUY.length}개 <small>오늘 이평선에서 반등 양봉</small></div>` + BUY.map((x, i) => surgeCard(x, i, m)).join("")
    : `<div class="sw-empty"><b>오늘은 매수해도 되는 눌림목이 없어요.</b><br>${bull ? "이평선에서 반등 양봉이 나온 종목이 없어요." : "눌림은 상승장에서만 사요. 지수가 200일선 위로 올라오면 다시 매수 목록에 떠요."}</div>`;
  if (WAIT.length) h += `<div class="sw-h">🟡 지지선에서 눌리는 중 ${WAIT.length}개 <small>지지선에서 반등 양봉이 나오는 날이 매수${bull ? "" : " · 시장 약세라 상승장 전환까지 대기"}</small></div>` + WAIT.map((x, i) => surgeCard(x, i, m)).join("");
  if (L.length) h += `<details class="ngw"><summary>슈퍼트렌드 눌림 ${L.length}개 <small>내 매매법 ① · ${bull ? "상승장" : "시장 약세라 대기"}</small></summary>${L.map((x, i) => pullCard(x, i, m)).join("")}</details>`;
  $("sOut").innerHTML = h;
}

function render() {
  const m = S.mkt, R = J?.markets?.[m];
  if (R && S.view === "big") return renderBig(m, R);
  if (R && S.view === "pull") return renderPull(m, R);
  if (!R) { $("sOut").innerHTML = J && J.kind !== "cup" ? `<div class="sw-empty">새 종목 찾기(컵 위드 핸들)를 처음 계산하는 중이에요. 몇 분 뒤 다시 열어주세요.</div>` : ""; return; }
  const L = R.cups || [], bull = R.regime === "상승장", dd = R.dist_days;
  let h = `<div class="rc" style="margin-top:10px"><div><b>${m === "kr" ? "한국" : "미국"} 컵 위드 핸들</b> · ${md(R.as_of)} 종가 기준</div>
    <div style="font-size:13px;margin-top:4px">${bull ? "🟢 M 시장: 지수가 200일선 위 · 돌파 매수 가능" : `🔴 M 시장: ${esc(R.regime || "약세")} · 돌파 실패가 많은 때라 종목 자체가 정배열일 때만, 비중 절반으로`}${dd != null ? ` · 최근 25일 분산일 ${dd}일${dd >= 5 ? " (매도 압력 큼)" : ""}` : ""}</div>
    <div style="font-size:12px;color:#5b6b66;margin-top:4px">대형주(${m === "kr" ? "시총 1조원" : "시총 100억 달러"} 이상)만 · ${R.data_n}종목 중 200일선 위·고점 근처 ${R.scanned}종목을 검사 → 컵·손잡이 ${R.found}개. 실적(C·A)·상대강도(L)·수급(I)까지 점수로 정렬했어요.</div></div>`;
  const G = [[[0, 1], "🟢 매수 범위", "피벗을 거래량 실어 넘었고 아직 +5% 안 · 오닐의 매수 자리"], [[2, 3], "🟡 돌파 대기", "손잡이 완성 · 피벗을 종가로, 거래량 1.4배 이상으로 넘는 날이 매수"],
    [[4], "⚪ 손잡이 만드는 중", "컵은 거의 완성 · 1주 이상 짧게 쉬면서 거래량이 줄면 손잡이 완성, 그 최고가가 매수점"]];
  // 패턴 + 실적(C·A)·상대강도(L)까지 통과한 종목만 본 목록에. 패턴만 있는 종목은 접어서 참고로
  // 지금 매수해도 되는 것만: 돌파(매수 범위) + 실적·상대강도 통과 + 상승장
  const BUY = L.filter(x => x.verdict.startsWith("매수 후보")), OK = L.filter(x => x.good && !BUY.includes(x)), NG = L.filter(x => !x.good);
  let k = 0;
  h += BUY.length ? `<div class="sw-h">🟢 지금 매수해도 되는 종목 ${BUY.length}개 <small>피벗 돌파 · 매수 범위 안 · 실적 OK · 상승장 (시장이 약하면 종목 정배열일 때만, 비중 절반)</small></div>` + BUY.map(x => card(x, k++, m)).join("")
    : `<div class="sw-empty"><b>오늘은 매수해도 되는 종목이 없어요.</b><br>${bull ? "실적까지 갖춘 종목 중 오늘 매수 범위에 있는 게 없어요." : "시장이 약하고, 돌파한 종목 중 정배열인 것도 없어요."}</div>`;
  if (OK.length) h += `<details class="ngw"><summary>대기 중인 종목 ${OK.length}개 <small>실적 OK · 돌파나 시장 회복 대기</small></summary>` +
    G.map(([gs, t, sub]) => { const P = OK.filter(x => gs.includes(x.grade)); return P.length ? `<div class="sw-h">${t} <small>${sub}</small></div>` + P.map(x => card(x, k++, m)).join("") : ""; }).join("") + `</details>`;
  if (NG.length) h += `<details class="ngw"><summary>패턴만 있는 종목 ${NG.length}개 <small>실적·상대강도 미달 · 참고용</small></summary>${NG.map(x => card(x, k++, m)).join("")}</details>`;
  h += `<details class="pc" style="cursor:default;margin-top:14px"><summary style="font-weight:800">찾는 기준</summary><div class="ln" style="font-size:12.5px">
    • 컵: 25% 넘게 오른 뒤 12~38% 조정, 7주~1년에 걸쳐 U자로 회복(왼쪽 고점의 90% 이상). 교과서 U자 곡선과 얼마나 비슷한지는 카드에 참고로 표시<br>
    • 손잡이: ${R.strict_handle ? "컵 위쪽에서 1주 이상, 2~12% 살짝 흘러내리며 거래량이 줄어야 완성" : "컵 위쪽 절반에서 1주 이상, 15% 이내로 쉬면 완성"}<br>
    • 매수점: 손잡이 최고가. 종가로 넘고 거래량이 50일 평균 1.4배 이상이면 돌파, 피벗 +5%까지만 매수<br>
    • C 최근 분기 이익 +10% 이상 또는 매출 +15% 이상 · A 최근 1년 EPS 증가 · N 52주 고점 근처 · S 돌파 거래량 · L 상대강도 60 이상(전체 종목 대비 1년 수익률 순위) · I 기관·외국인 매수 · M 지수 200일선 위<br>
    • 매도: 매수가 −7%면 손절, 그 뒤로는 익절 없이 들고 가다가 종가가 50일선 아래로 내려가면 매도<br>
    • 종목을 누르면 7인 위원회와 내 슈퍼트렌드 판정도 볼 수 있어요.</div></details>
    <p style="font-size:12px;color:var(--lime);opacity:.75;margin-top:12px">매일 장 마감 후 자동 계산(한국 16:40, 미국 07:30 무렵).</p>`;
  $("sOut").innerHTML = h;
}

async function show(force) {
  $("sStatus").textContent = "불러오는 중…";
  try {
    if (!J || force) { const r = await fetch("screener.json?t=" + Math.floor(Date.now() / 6e5)); if (!r.ok) throw new Error(`HTTP ${r.status}`); J = await r.json(); }
    $("sStatus").textContent = `갱신 ${new Date(J.updated).toLocaleString("ko-KR")}`; render();
  } catch (e) { $("sStatus").textContent = ""; $("sOut").innerHTML = `<div class="sw-empty">종목 찾기 오류: ${esc(e.message || e)}<br><small>계속 안 되면 이 화면을 캡처해서 알려주세요.</small></div>`; }
}
$("sOut").addEventListener("click", e => {
  const b = e.target.closest(".pc[data-t]"); if (!b) return;
  if (A.busy) { $("sStatus").textContent = "다른 종목 분석이 진행 중이에요. 끝나면 다시 눌러주세요."; return; }
  document.querySelector('#tabs button[data-t="ana"]').click(); window.scrollTo({ top: 0, behavior: "smooth" }); A.convene(b.dataset.t, S.mkt);
});
window.AIC_SWING = { show: () => show(false) };
}
