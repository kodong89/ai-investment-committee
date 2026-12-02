// 종목 추천: GitHub Actions가 매일 장 마감 후 모든 수단(추세·돌파 셋업·수급·재무·저평가·업황·목표가)으로 고른 5종목 + 이유
// AI 최신 소식은 API 키가 있으면 하루 한 번 자동(시장별)
{
const A = window.AIC; if (!A) throw new Error("app.js가 먼저 필요해요");
const $ = id => document.getElementById(id);
const { esc, store } = A;
const S = Object.assign({ mkt: "kr", view: "rec" }, store.get("aic-swing", {}));
let J = null, BTR = null;

for (const b of $("sMkt").querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === S.mkt);
for (const b of $("sView").querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === S.view);
$("sView").onclick = e => { const b = e.target.closest("button"); if (!b) return; S.view = b.dataset.v; store.set("aic-swing", S);
  for (const x of $("sView").querySelectorAll("button")) x.classList.toggle("on", x === b); render(); };
$("sMkt").onclick = e => { const b = e.target.closest("button"); if (!b) return; S.mkt = b.dataset.v; store.set("aic-swing", S);
  for (const x of $("sMkt").querySelectorAll("button")) x.classList.toggle("on", x === b); render(); recNews(true); };

const money = (v, m) => v == null ? "—" : m === "kr" ? "₩" + Math.round(v).toLocaleString("ko-KR") : "$" + Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
const pc = (a, b) => b ? ((a / b - 1) * 100) : null;
const sg = v => v == null ? "—" : (v > 0 ? "+" : "") + v.toFixed(1) + "%";
const md = d => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "";
const KIND = [[/semiconductor materials|semiconductor equip/i, "반도체 장비"], [/semiconductor|반도체/i, "반도체"], [/communications equip|통신장비/i, "통신장비"], [/hardware|storage|peripheral/i, "IT 하드웨어"], [/electronic comp|electronic equip|전자장비/i, "전자부품"], [/independent power|electric util|renewable/i, "전력"], [/heavy electrical|electrical comp/i, "전력기기"], [/aerospace|defense|우주항공|국방/i, "방산"], [/조선/, "조선"], [/software|소프트웨어/i, "소프트웨어"],
  [/biotech|생물공학|생명과학/i, "바이오"], [/pharma|제약/i, "제약"], [/bank|은행/i, "은행"], [/insurance|보험/i, "보험"], [/internet|interactive|양방향/i, "인터넷"],
  [/electrical|전기장비|전기제품/i, "전력기기"], [/oil|gas|에너지|석유/i, "에너지"], [/retail|유통|판매/i, "유통"], [/entertain|방송|엔터/i, "엔터"], [/cosmetic|화장품/i, "화장품"],
  [/auto|자동차/i, "자동차"], [/food|beverage|식품|음료/i, "식음료"], [/machinery|기계/i, "기계"], [/chemical|화학/i, "화학"], [/게임/, "게임"]];
const SEC = { "Information Technology": "기술주", "Health Care": "헬스케어", "Financials": "금융주", "Consumer Discretionary": "소비재", "Consumer Staples": "필수소비재",
  "Energy": "에너지", "Industrials": "산업재", "Materials": "소재", "Utilities": "유틸리티", "Real Estate": "부동산", "Communication Services": "커뮤니케이션" };
const kind = p => { for (const s of [p.ind, p.sec]) { if (!s) continue; const k = KIND.find(([re]) => re.test(s)); if (k) return k[1]; } return SEC[p.sec] || (/[가-힣]/.test(p.ind || "") ? p.ind.slice(0, 8) : ""); };
const code = (p, m) => m === "kr" ? p.code : p.ticker;
const title = (p, m) => `<span class="nm">${esc(p.name)}${kind(p) ? ` <small>${esc(kind(p))}</small>` : ""} <small>${esc(code(p, m))}</small></span>`;
const _unused = p => `<span class="bd ${p.verified ? "" : "ref"}">${esc(p.pattern)}${p.verified ? " · 검증됨" : " · 참고"}</span>`;

let NEWS = store.get("aic-recnews", {}), newsBusy = false; // 소식 검색은 뒤에서 따로 — 위원회 분석을 막지 않음
function recCard(x, i, m) {
  const n = NEWS[`${m}:${J.markets[m].plans?.as_of || ""}`]?.[x.ticker];
  const tag = x.cheap === "yes" ? `<span class="bd go">저평가</span>` : x.cheap === "growth" ? `<span class="bd">성장 대비 저평가</span>` : x.cheap === "fair" ? `<span class="bd ref">적정 가격</span>` : `<span class="bd ref">비싼 편</span>`;
  return `<button type="button" class="pc" data-t="${esc(code(x, m))}">
    <div class="hd"><span style="font:900 20px 'Inter Tight';color:#00463c;min-width:20px">${i + 1}</span>${title(x, m)}${tag}<span style="margin-left:auto;font:900 20px 'Inter Tight';color:#00463c">${x.score}<small style="font-size:12px;color:#5b6b66">점</small></span></div>
    <div class="ln" style="color:#5b6b66;margin:2px 0 6px">${money(x.price, m)}${x.earn_days != null && x.earn_days >= 0 && x.earn_days <= 14 ? ` · 실적 발표 D-${x.earn_days}` : ""}</div>
    <div style="font-weight:800;font-size:13px;color:#00463c">왜 추천?</div>
    ${(x.why || []).map(w => `<div class="ln">• ${esc(w)}</div>`).join("")}
    <div style="font-weight:800;font-size:13px;color:#00463c;margin-top:6px">저평가?</div>
    <div class="ln">${esc(x.value_text)}</div>
    ${x.stop_pct ? `<div class="ln" style="margin-top:6px;background:#f2f7f4;border-radius:8px;padding:4px 8px">손절 <b>${money(x.price * (1 - x.stop_pct / 100), m)}</b> (−${x.stop_pct}%) · 권장 비중 <b>${Math.min(30, (A.cfg.riskPct ?? 1.5) / x.stop_pct * 100).toFixed(0)}%</b> <small>(1회 손실 ${A.cfg.riskPct ?? 1.5}% 기준, 최대 30%)</small></div>` : ""}
    ${n?.news ? `<div class="ln" style="background:#fff8e1;border-radius:8px;padding:4px 8px;margin-top:6px">📰 ${esc(n.news)}${n.date ? ` <small>(${esc(n.date)}${n.source ? " · " + esc(n.source) : ""})</small>` : ""}</div>` : ""}
  </button>`;
}

function renderRebound(m, R) {
  const RB = R.rebound, rg = R.plans?.regime_bull, reg = R.regime;
  const g = BTR?.["기존 종목"]?.chase, g2 = BTR?.["처음 보는 미국 30종목"]?.chase;
  let h = `<div class="rc" style="margin-top:10px"><div><b>🔥 ${m === "kr" ? "한국" : "미국"} 급반등 주도주</b> · ${md(R.plans?.as_of || R.as_of)} 종가 기준</div>
    <div style="font-size:12.5px;color:#5b6b66;margin-top:4px">6개월 추세가 살아있는 주도주가 눌렸다가 거래량과 함께 3일 +5% 넘게 반등한 종목 · 같은 업종이 같이 오를수록 점수↑</div>
    ${!rg ? `<div style="font-size:13px;margin-top:6px;color:#8a2412"><b>지금은 ${esc(reg || "조정장")}이에요.</b> 지난 10년 조정·하락장에서 이런 급반등을 따라 산 거래는 평균 손실이었어요${g?.corr?.exp != null ? `(조정장 거래당 ${g.corr.exp.toFixed(1)}R)` : ""}. 지수가 200일선을 되찾은 뒤가 유리해요.</div>`
      : `<div style="font-size:13px;margin-top:6px">상승장에서 이 신호는 거래당 ${g?.bull?.exp != null ? (g.bull.exp > 0 ? "+" : "") + g.bull.exp.toFixed(2) + "R" : "플러스"}였어요(지난 10년).</div>`}
    <div style="font-size:12px;color:#5b6b66;margin-top:4px">들어간다면: 눌림을 기다리기보다 다음 날 진입이 더 나았어요(기다리면 강한 종목을 놓침). 손절은 최근 10일 저점, 청산은 20일선 종가 이탈.</div>
    ${(RB?.hot || []).length ? `<div style="margin-top:8px">${RB.hot.map(([k, v]) => `<span class="tag2" style="margin:2px 4px 2px 0">${esc(kind({ ind: k, sec: k }) || k)} ${v.med > 0 ? "+" : ""}${v.med}% · ${v.up}/${v.n} 상승</span>`).join("")}</div><div style="font-size:11.5px;color:#5b6b66">최근 3일 가장 강하게 오른 업종</div>` : ""}</div>`;
  const LD = RB?.leaders || [];
  if (LD.length) h += `<div class="sw-h">🔥 강한 업종의 대장주 <small>업종이 통째로 오를 때 그 안에서 추세 좋은 종목</small></div>` + LD.map(g => `<div class="rc" style="margin-top:8px">
    <div style="font-weight:800">${esc(kind({ ind: g.group, sec: g.group }) || g.group)} <small style="font-weight:400;color:#5b6b66">3일 평균 ${g.heat.med > 0 ? "+" : ""}${g.heat.med}% · ${g.heat.up}/${g.heat.n} 상승</small></div>
    ${g.names.map(x => `<button type="button" class="pc mini" data-t="${esc(code(x, m))}"><div class="hd"><span class="nm">${esc(x.name)} <small>${esc(code(x, m))}</small></span><span class="bd go">3일 ${x.r3 > 0 ? "+" : ""}${x.r3.toFixed(1)}%</span></div>
      <div class="ln">6개월 ${x.r126 > 0 ? "+" : ""}${(x.r126 ?? 0).toFixed(0)}% · 전고점까지 ${(-x.from_high).toFixed(0)}%${x.vr3 ? ` · 거래량 ${x.vr3}배` : ""}</div></button>`).join("")}</div>`).join("");
  h += `<div class="sw-h">⚡ 눌렸다가 급반등 <small>고점 대비 8% 넘게 빠졌다가 거래량 실어 반등</small></div>`;
  const P = RB?.picks || [];
  h += P.length ? P.map((x, i) => `<button type="button" class="pc" data-t="${esc(code(x, m))}">
    <div class="hd"><span style="font:900 20px 'Inter Tight';color:#00463c;min-width:20px">${i + 1}</span>${title(x, m)}<span class="bd go">3일 ${x.r3 > 0 ? "+" : ""}${x.r3.toFixed(1)}%</span><span style="margin-left:auto;font:900 20px 'Inter Tight';color:#00463c">${x.score}<small style="font-size:12px;color:#5b6b66">점</small></span></div>
    <div class="ln" style="color:#5b6b66;margin:2px 0 6px">${money(x.price, m)} · 오늘 ${x.r1 > 0 ? "+" : ""}${x.r1.toFixed(1)}%</div>
    ${x.why.map(w => `<div class="ln">• ${esc(w)}</div>`).join("")}${x.caution ? `<div class="ln" style="margin-top:4px;color:#8a2412">${esc(x.caution)}</div>` : ""}</button>`).join("")
    : `<div class="sw-empty">오늘은 조건에 맞는 급반등 주도주가 없어요.</div>`;
  h += scoreHTML(R.scorecard?.rb, R.scorecard, "급반등");
  return h;
}

// 추천 성적표: 실제로 추천했던 종목의 1주·1개월 뒤 수익 vs 지수
function scoreHTML(K, SC, label) {
  const f = v => (v > 0 ? "+" : "") + v.toFixed(1) + "%";
  const row = (t, a) => a?.n ? `<div class="ln">${t}: 평균 <b>${f(a.avg)}</b> (같은 기간 지수 ${f(a.idx)}) · 지수보다 나은 비율 <b>${a.beat}%</b> · ${a.n}건</div>` : "";
  const body = K && (K.w1?.n || K.m1?.n) ? row("1주 뒤", K.w1) + row("1개월 뒤", K.m1)
    + (K.recent?.length ? `<div class="ln" style="margin-top:4px;color:#5b6b66">${K.recent.slice(0, 5).map(r => `${md(r.d)} ${f(r.avg)}(지수 ${f(r.idx)})`).join(" · ")}</div>` : "")
    : `<div class="ln">기록을 쌓는 중이에요${SC?.since ? ` (${md(SC.since)}부터 ${SC.days}일)` : ""}. 추천 1주 뒤부터 성적이 나와요.</div>`;
  return `<div class="sw-h">📒 ${label} 성적표 <small>실제 추천 종목을 그대로 따라 샀다면</small></div><div class="pc" style="cursor:default">${body}</div>`;
}

function render() {
  const m = S.mkt, R = J?.markets?.[m], L = R?.rec;
  if (R && S.view === "rb") { $("sOut").innerHTML = renderRebound(m, R); return; }
  if (!R) { $("sOut").innerHTML = ""; return; }
  if (!L) { $("sOut").innerHTML = `<div class="sw-empty">⚠ 오늘 추천 계산에 실패했어요(데이터 수집 실패). 다음 자동 갱신 때 다시 계산돼요.</div>`; return; }
  const bull = R.plans?.regime_bull;
  let h = `<div class="rc" style="margin-top:10px"><div><b>${m === "kr" ? "한국" : "미국"} 추천 종목 5</b> · ${md(R.plans?.as_of || R.as_of)} 종가 기준</div>
    <div style="font-size:13px;margin-top:4px">${bull ? "🟢 지수가 200일선 위 · 매수하기 괜찮은 시장" : "🔴 지수가 200일선 아래 · 백테스트상 신규 매수는 쉬는 구간이에요. 관심 목록으로 보고, 산다면 나눠서 조금씩"}</div>
    <div style="font-size:12px;color:#5b6b66;margin-top:4px">대상 ${R.data_n}종목을 추세·돌파 셋업·수급·재무·저평가·업황·목표가·이익 전망 변화로 점수 매겨 상위 5개 (한 업종 최대 2개)</div>
    <div style="font-size:12px;margin-top:2px">${R.regime === "상승장" ? "⚡ 상승장 모드: 추세·돌파 비중을 높였어요" : "🛡 방어 모드: 지수가 약해서 재무·저평가 비중을 높였어요"}</div></div>`;
  h += L.length ? L.map((x, i) => recCard(x, i, m)).join("") : `<div class="sw-empty">오늘은 기준을 통과한 종목이 없어요.</div>`;
  if (L.length) h += `<button id="recNews" type="button" class="ghost2">📰 AI로 최신 소식 확인 (API 1회)</button>`;
  h += scoreHTML(R.scorecard?.rec, R.scorecard, "추천 5");
  h += `<p style="font-size:12px;color:var(--lime);opacity:.75;margin-top:12px">매일 장 마감 후 자동 계산(한국 16:40, 미국 07:30 무렵). 적자이면서 성장도 약한 기업, 6개월 −30% 넘게 빠진 종목, 실적 발표 직전 종목은 뺐어요. 종목을 누르면 위원회 분석으로 넘어가요. 투자 권유가 아니에요.</p>`;
  $("sOut").innerHTML = h;
}

async function recNews(auto) {
  const m = S.mkt, R = J?.markets?.[m], L = R?.rec || [], key = `${m}:${R?.plans?.as_of || ""}`;
  if (!L.length || newsBusy || !A.cfg.key || (auto && NEWS[key])) return;
  newsBusy = true; const b = $("recNews"); if (b) { b.disabled = true; b.textContent = "최신 소식 찾는 중…"; }
  try {
    const list = L.map(x => `${x.name}(${code(x, m)})`).join(", ");
    const d = (await A.gemini(`오늘은 ${A.today()}. 다음 ${m === "kr" ? "한국" : "미국"} 종목 각각의 최근 2주 안 주가에 영향을 줄 만한 공식 뉴스·공시(실적, 수주, 신제품, 가이던스, 목표가 변경, 증자 등)를 구글 검색으로 한 줄씩 찾아라. 날짜와 출처가 확인된 것만, 없으면 빈 문자열. 지어내지 말 것. 한국어.
종목: ${list}
설명 없이 JSON 하나만: {"items":[{"ticker":"티커 또는 6자리 코드","news":"무슨 일(45자)","date":"YYYY-MM-DD","source":"매체·공시명"}]}`, { search: true, label: "추천 종목 소식" })).data;
    const o = {};
    for (const it of d.items || []) { const k = String(it.ticker || "").toUpperCase().replace(/\.(KS|KQ)$/, ""); const x = L.find(x => code(x, m).toUpperCase() === k); if (x && it.news) o[x.ticker] = it; }
    NEWS = { [key]: o, ...Object.fromEntries(Object.entries(NEWS).slice(0, 6)) }; store.set("aic-recnews", NEWS); render();
  } catch (e) { if (b) { b.disabled = false; b.textContent = "소식 확인 실패 · 다시"; } }
  finally { newsBusy = false; }
}
$("sOut").addEventListener("click", e => { if (e.target.id === "recNews") { e.stopPropagation(); recNews(false); } }, true);

async function show(force) {
  $("sStatus").textContent = "불러오는 중…";
  try {
    if (!J || force) { const r = await fetch("screener.json?t=" + Math.floor(Date.now() / 6e5)); if (!r.ok) throw new Error(`HTTP ${r.status}`); J = await r.json(); }
    if (!BTR) { try { const r = await fetch("rebound_bt.json?d=" + Math.floor(Date.now() / 864e5)); if (r.ok) BTR = await r.json(); } catch (e) {} }
    $("sStatus").textContent = `갱신 ${new Date(J.updated).toLocaleString("ko-KR")}`; render(); recNews(true);
  } catch (e) { $("sStatus").textContent = ""; $("sOut").innerHTML = `<div class="sw-empty">스윙 찾기 오류: ${esc(e.message || e)}<br><small>계속 안 되면 이 화면을 캡처해서 알려주세요.</small></div>`; }
}
$("sOut").addEventListener("click", e => {
  const b = e.target.closest(".pc[data-t]"); if (!b) return;
  if (A.busy) { $("sStatus").textContent = "다른 종목 분석이 진행 중이에요. 끝나면 다시 눌러주세요."; return; }
  document.querySelector('#tabs button[data-t="ana"]').click(); window.scrollTo({ top: 0, behavior: "smooth" }); A.convene(b.dataset.t, S.mkt);
});
window.AIC_SWING = { show: () => show(false) };
}
