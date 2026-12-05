// 종목 찾기: 윌리엄 오닐 컵 위드 핸들 + CAN SLIM (GitHub Actions가 매일 장 마감 후 screener.json 계산)
// 패턴만 보지 않고 실적(C·A)·상대강도(L)·수급(I)·시장(M)까지 같이 확인
{
const A = window.AIC; if (!A) throw new Error("app.js가 먼저 필요해요");
const $ = id => document.getElementById(id);
const { esc, store } = A;
const S = Object.assign({ mkt: "kr" }, store.get("aic-swing", {}));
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

const LET = [["C", "분기 이익"], ["A", "연간 이익"], ["N", "신고가"], ["S", "거래량"], ["L", "주도주"], ["I", "기관"], ["M", "시장"]];
function card(x, i, m) {
  const cu = x.cup, f = x.fund, good = x.verdict === "매수 후보";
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
    <div class="ln" style="font-size:12.5px;color:#33433e">컵 −${cu.depth}% · ${cu.weeks}주 · ${cu.hdays ? `손잡이 ${cu.hdays}일 −${cu.hdepth}%` : "손잡이 없음"}${cu.hvol != null ? ` · 손잡이 거래량 ${cu.hvol}배` : ""}${cu.vr != null ? ` · 돌파 거래량 ${cu.vr}배` : ""}</div>
    <div class="ln" style="font-size:12.5px;color:#33433e">분기 ${esc(f.c_basis || "EPS")} ${sg(f.c_eps)}${f.c_rev != null ? ` · 매출 ${sg(f.c_rev)}` : ""} · 연간 EPS ${aeps.length ? aeps.map(sg).join("→") : "?"} · 상대강도 ${x.rs}${f.roe != null ? ` · ROE ${f.roe}%` : ""}${x.flow20 != null ? ` · 기관·외국인 ${x.flow20 > 0 ? "순매수" : "순매도"}` : ""}</div>
    ${x.earn_days != null && x.earn_days >= 0 && x.earn_days <= 14 ? `<div class="ln" style="color:#8a2412;font-size:12.5px">⚠ 실적 발표 D-${x.earn_days} · 발표 전 돌파는 갭 위험</div>` : ""}
  </button>`;
}

function render() {
  const m = S.mkt, R = J?.markets?.[m];
  if (!R) { $("sOut").innerHTML = J && J.kind !== "cup" ? `<div class="sw-empty">새 종목 찾기(컵 위드 핸들)를 처음 계산하는 중이에요. 몇 분 뒤 다시 열어주세요.</div>` : ""; return; }
  const L = R.cups || [], bull = R.regime === "상승장", dd = R.dist_days;
  let h = `<div class="rc" style="margin-top:10px"><div><b>${m === "kr" ? "한국" : "미국"} 컵 위드 핸들</b> · ${md(R.as_of)} 종가 기준</div>
    <div style="font-size:13px;margin-top:4px">${bull ? "🟢 M 시장: 지수가 200일선 위 · 돌파 매수 가능" : `🔴 M 시장: ${esc(R.regime || "약세")} · 오닐은 이럴 때 돌파의 대부분이 실패한다고 봤어요. 신규 매수는 쉬고 목록만 지켜보세요.`}${dd != null ? ` · 최근 25일 분산일 ${dd}일${dd >= 5 ? " (매도 압력 큼)" : ""}` : ""}</div>
    <div style="font-size:12px;color:#5b6b66;margin-top:4px">${R.data_n}종목 중 200일선 위·고점 근처 ${R.scanned}종목을 검사 → 컵·손잡이 ${R.found}개. 실적(C·A)·상대강도(L)·수급(I)까지 점수로 정렬했어요.</div></div>`;
  const G = [[[0, 1], "🟢 매수 범위", "피벗을 거래량 실어 넘었고 아직 +5% 안 · 오닐의 매수 자리"], [[2, 3], "🟡 돌파 대기", "손잡이 완성 · 피벗을 종가로, 거래량 1.4배 이상으로 넘는 날이 매수"],
    [[4], "⚪ 손잡이 만드는 중", "컵은 거의 완성 · 1주 이상 짧게 쉬면서 거래량이 줄면 손잡이 완성, 그 최고가가 매수점"]];
  // 패턴 + 실적(C·A)·상대강도(L)까지 통과한 종목만 본 목록에. 패턴만 있는 종목은 접어서 참고로
  const OK = L.filter(x => x.good), NG = L.filter(x => !x.good);
  let k = 0;
  for (const [gs, t, sub] of G) {
    const P = OK.filter(x => gs.includes(x.grade)); if (!P.length) continue;
    h += `<div class="sw-h">${t} <small>${sub}</small></div>` + P.map(x => card(x, k++, m)).join("");
  }
  if (!OK.length) h += `<div class="sw-empty">오늘은 패턴과 실적을 함께 갖춘 종목이 없어요.${L.length ? ` 컵 모양은 ${L.length}개 나왔지만 실적이나 상대강도가 기준에 못 미쳐요.` : ""}${bull ? "" : " 시장이 약할 때는 이런 종목이 원래 드물어요."}</div>`;
  if (NG.length) h += `<details class="ngw"><summary>패턴만 있는 종목 ${NG.length}개 <small>실적·상대강도 미달 · 참고용</small></summary>${NG.map(x => card(x, k++, m)).join("")}</details>`;
  h += `<details class="pc" style="cursor:default;margin-top:14px"><summary style="font-weight:800">찾는 기준</summary><div class="ln" style="font-size:12.5px">
    • 컵: 6개월 안에 25% 넘게 오른 뒤 12~38% 조정, 6주~1년에 걸쳐 U자로 회복(왼쪽 고점의 90% 이상)<br>
    • 손잡이: 컵 위쪽 절반에서 1주 이상, 15% 이내로 짧게 쉼. 거래량이 줄수록 좋음<br>
    • 매수점: 손잡이 최고가. 종가로 넘고 거래량이 50일 평균 1.4배 이상이면 돌파, 피벗 +5%까지만 매수<br>
    • C 최근 분기 이익 +20% 이상 · A 연간 EPS 계속 증가 · N 52주 고점 근처 · S 돌파 거래량 · L 상대강도 70 이상(전체 종목 대비 1년 수익률 순위) · I 기관·외국인 매수 · M 지수 200일선 위<br>
    • 매도: 매수가 −7%면 손절, 그 뒤로는 익절 없이 들고 가다가 종가가 50일선 아래로 내려가면 매도. 10년 백테스트(한국 상승장)에서 +20% 익절보다 거래당 수익이 훨씬 컸어요(+1.6% → +11.2%). 대신 승률은 약 30%라 손절이 자주 나와요.<br>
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
