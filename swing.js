// 스윙 찾기: GitHub Actions가 매일 장 마감 후 만든 "고정 진입 계획"을 보여줌 (API 사용 없음)
// 상태: 🟢 지금 1차 진입 가능 / 🟡 정해진 조건 대기 / 🟡 이번 기회 놓침 / 🔴 계획 취소 / 📒 모의 성적
{
const A = window.AIC; if (!A) throw new Error("app.js가 먼저 필요해요");
const $ = id => document.getElementById(id);
const { esc, store } = A;
const S = Object.assign({ mkt: "kr" }, store.get("aic-swing", {}));
let J = null, BT = null;

for (const b of $("sMkt").querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === S.mkt);
$("sMkt").onclick = e => { const b = e.target.closest("button"); if (!b) return; S.mkt = b.dataset.v; store.set("aic-swing", S);
  for (const x of $("sMkt").querySelectorAll("button")) x.classList.toggle("on", x === b); render(); };

const money = (v, m) => v == null ? "—" : m === "kr" ? "₩" + Math.round(v).toLocaleString("ko-KR") : "$" + Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
const pc = (a, b) => b ? ((a / b - 1) * 100) : null;
const sg = v => v == null ? "—" : (v > 0 ? "+" : "") + v.toFixed(1) + "%";
const md = d => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "";
const KIND = [[/semiconductor|반도체/i, "반도체"], [/aerospace|defense|우주항공|국방/i, "방산"], [/조선/, "조선"], [/software|소프트웨어/i, "소프트웨어"],
  [/biotech|생물공학|생명과학/i, "바이오"], [/pharma|제약/i, "제약"], [/bank|은행/i, "은행"], [/insurance|보험/i, "보험"], [/internet|interactive|양방향/i, "인터넷"],
  [/electrical|전기장비|전기제품/i, "전력기기"], [/oil|gas|에너지|석유/i, "에너지"], [/retail|유통|판매/i, "유통"], [/entertain|방송|엔터/i, "엔터"], [/cosmetic|화장품/i, "화장품"],
  [/auto|자동차/i, "자동차"], [/food|beverage|식품|음료/i, "식음료"], [/machinery|기계/i, "기계"], [/chemical|화학/i, "화학"], [/게임/, "게임"]];
const SEC = { "Information Technology": "기술주", "Health Care": "헬스케어", "Financials": "금융주", "Consumer Discretionary": "소비재", "Consumer Staples": "필수소비재",
  "Energy": "에너지", "Industrials": "산업재", "Materials": "소재", "Utilities": "유틸리티", "Real Estate": "부동산", "Communication Services": "커뮤니케이션" };
const kind = p => { for (const s of [p.ind, p.sec]) { if (!s) continue; const k = KIND.find(([re]) => re.test(s)); if (k) return k[1]; } return SEC[p.sec] || (/[가-힣]/.test(p.ind || "") ? p.ind.slice(0, 8) : ""); };
const code = (p, m) => m === "kr" ? p.code : p.ticker;
const title = (p, m) => `<span class="nm">${esc(p.name)}${kind(p) ? ` <small>${esc(kind(p))}</small>` : ""} <small>${esc(code(p, m))}</small></span>`;
const patB = p => `<span class="bd ${p.verified ? "" : "ref"}">${esc(p.pattern)}${p.verified ? " · 검증됨" : " · 참고"}</span>`;

function planCard(p, m, big) {
  const risk = pc(p.stop, p.trigger), up = pc(p.target, p.trigger), left = Math.max(0, (p.valid || 0) - (p.age || 0));
  if (!big) return `<button type="button" class="pc mini" data-t="${esc(code(p, m))}"><div class="hd">${title(p, m)}${patB(p)}</div>
    <div class="ln">트리거 <b>${money(p.trigger, m)}</b>${p.dist != null ? ` (현재가 대비 ${sg(p.dist)})` : ""} · 최대 ${money(p.max_buy, m)} · 손절 ${money(p.stop, m)} · 손익비 1:${p.rr}</div>
    <div class="ln">${esc(p.how)} · 남은 ${left}거래일${p.note ? ` · <b>${esc(p.note)}</b>` : ""}</div></button>`;
  return `<button type="button" class="pc" data-t="${esc(code(p, m))}"><div class="hd">${title(p, m)}<span class="bd go">🟢 1차 진입 가능</span>${patB(p)}</div>
    <div class="grid"><div>진입<b>다음 거래일 ~ ${money(p.max_buy, m)}</b></div><div>최대 허용 매수가<b>${money(p.max_buy, m)}</b></div>
      <div>손절<b>${money(p.stop, m)} <small style="color:#d9472f">${sg(risk)}</small></b></div><div>1차 목표<b>${money(p.target, m)} <small style="color:#1d9a64">${sg(up)}</small></b></div></div>
    <div class="ln">손익비 <b>1:${p.rr}</b>${p.blue_sky ? " · 위 저항 없음(신고가권, 목표는 3R)" : ""} · 근거: ${esc(p.how)} · 계획 ${md(p.created)}</div>
    <div class="ln">계획 무효화: ${esc(p.cancel)}</div>
    <div class="ln" style="color:#8a2412">시가가 ${money(p.max_buy, m)}를 넘으면 추격하지 않아요. 청산은 EMA20 종가 이탈.</div></button>`;
}

function render() {
  const m = S.mkt, R = J?.markets?.[m], P = R?.plans;
  if (!R) { $("sOut").innerHTML = ""; return; }
  if (!P) { $("sOut").innerHTML = `<div class="sw-empty">⚠ 오늘 계획 계산에 실패했어요(데이터 수집 실패). 후보가 0개라는 뜻이 아니에요. 다음 자동 갱신 때 다시 계산돼요.</div>`; return; }
  const bull = P.regime_bull;
  const bt = BT?.groups?.["처음 보는 미국 30종목"]?.by_pattern?.["돌파"];
  let h = `<div class="rc" style="margin-top:10px"><div><b>${m === "kr" ? "한국" : "미국"} 스윙 찾기</b> · ${md(P.as_of)} 종가 기준</div>
    <div style="font-size:13px;margin-top:4px">${bull ? "🟢 지수가 200일선 위 · 진입 가능한 시장" : "🔴 지수가 200일선 아래 · 가격 조건이 맞아도 진입하지 않고 기다려요"}</div>
    <div style="font-size:13px;color:#5b6b66;margin-top:2px">진입 가능 ${P.entry.length} · 조건 대기 ${P.wait.length} · 오늘 새 계획 ${P.new_today}</div></div>`;
  h += `<div class="sw-h">🟢 지금 1차 진입 가능 <small>최대 3개 · 검증된 돌파 패턴만</small></div>`;
  h += P.entry.length ? P.entry.map(p => planCard(p, m, true)).join("") : `<div class="sw-empty">오늘은 조건을 충족한 1차 진입 후보가 없습니다.</div>`;
  if (P.entry_ref.length) h += `<div class="sw-h">참고 신호 <small>눌림·상승초기 · 10년 백테스트상 약해서 진입 후보에서 제외</small></div>` + P.entry_ref.map(p => planCard(p, m, false)).join("");
  h += `<div class="sw-h">🟡 정해진 조건 대기 <small>처음 정한 트리거·최대 허용가·손절은 바꾸지 않아요</small></div>`;
  h += P.wait.length ? P.wait.map(p => planCard(p, m, false)).join("") : `<div class="sw-empty">대기 중인 계획이 없어요.</div>`;
  if (P.ended_today.length) h += `<div class="sw-h">오늘 바뀐 계획</div>` + P.ended_today.map(p => `<button type="button" class="pc mini" data-t="${esc(code(p, m))}">
    <div class="hd">${title(p, m)}<span class="bd ${p.status === "CLOSED" ? "" : "ref"}">${p.status === "MISSED" ? "🟡 이번 기회 놓침" : p.status === "CANCELLED" ? "🔴 계획 취소" : `📒 모의 청산 ${p.r > 0 ? "+" : ""}${p.r}R`}</span></div>
    <div class="ln">${esc(p.why || "")}</div></button>`).join("");
  const rec = P.record || {};
  h += `<div class="sw-h">📒 신호 성적표 <small>실제로 나온 진입 신호를 모의로 따라간 결과</small></div><div class="rc" style="font-size:13.5px">`
    + (rec.n ? `모의 거래 <b>${rec.n}번</b> · 승률 <b>${rec.win}%</b> · 거래당 평균 <b>${rec.avg_r > 0 ? "+" : ""}${rec.avg_r}R</b><br>` : `아직 끝난 모의 거래가 없어요. 신호가 쌓이면 여기에 성적이 나와요.<br>`)
    + `놓침 ${rec.missed || 0} · 취소 ${rec.cancelled || 0}${P.hold.length ? ` · 추적 중 ${P.hold.map(p => esc(p.name)).join(", ")}` : ""}`
    + (bt ? `<div style="margin-top:6px;color:#5b6b66">참고 · 10년 백테스트(처음 보는 미국 30종목, 돌파): 거래당 +${bt.trades.exp}R, 승률 ${bt.trades.win}%, 연 ${bt.account.cagr_pct}%, 최대 낙폭 ${bt.account.mdd_pct}%. 같은 기간 나스닥100 보유보다 수익은 낮고 낙폭은 훨씬 작았어요.</div>` : "")
    + (rec.recent?.length ? `<div style="margin-top:6px">${rec.recent.map(p => `${esc(p.name)} ${p.r > 0 ? "+" : ""}${p.r}R (${md(p.in)}→${md(p.end)})`).join(" · ")}</div>` : "") + `</div>`;
  const V = (R.value || []).slice(0, 5);
  if (V.length) h += `<details class="rc" style="margin-top:14px"><summary style="font-weight:800;cursor:pointer;min-height:36px">🌱 오래 모을 가치주 5 <small style="font-weight:400">스윙과 별도 · 나눠서 매수</small></summary>`
    + V.map(x => `<button type="button" class="pc mini" data-t="${esc(m === "kr" ? x.code : x.ticker)}"><div class="hd"><span class="nm">${esc(x.name)}</span><span class="bd ref">${x.score}점</span></div>
      <div class="ln">${[x.fund?.fpe != null ? `추정 PER ${x.fund.fpe}` : x.fund?.per != null ? `PER ${x.fund.per}` : "", x.fund?.pbr != null ? `PBR ${x.fund.pbr}` : "", x.fund?.roe != null ? `ROE ${x.fund.roe}%` : "", x.vnote || ""].filter(Boolean).map(esc).join(" · ")}</div></button>`).join("") + `</details>`;
  h += `<p style="font-size:12px;color:var(--lime);opacity:.75;margin-top:12px">매일 장 마감 후 자동 계산(한국 16:40, 미국 07:30 무렵). 계획은 한 번 만들면 트리거·최대 허용가·손절을 바꾸지 않고, 놓치거나 취소된 종목은 5거래일 동안 새 계획을 만들지 않아요. 종목을 누르면 위원회 분석으로 넘어가요. 투자 권유가 아니에요.</p>`;
  $("sOut").innerHTML = h;
}

async function show(force) {
  $("sStatus").textContent = "불러오는 중…";
  try {
    if (!J || force) { const r = await fetch("screener.json?t=" + Math.floor(Date.now() / 6e5)); if (!r.ok) throw new Error(`HTTP ${r.status}`); J = await r.json(); }
    if (!BT) { try { const r = await fetch("plan_backtest.json?t=" + Math.floor(Date.now() / 864e5)); if (r.ok) BT = await r.json(); } catch (e) {} }
    $("sStatus").textContent = `갱신 ${new Date(J.updated).toLocaleString("ko-KR")}`; render();
  } catch (e) { $("sStatus").textContent = ""; $("sOut").innerHTML = `<div class="sw-empty">스윙 찾기 오류: ${esc(e.message || e)}<br><small>계속 안 되면 이 화면을 캡처해서 알려주세요.</small></div>`; }
}
$("sOut").addEventListener("click", e => {
  const b = e.target.closest("[data-t]"); if (!b || A.busy) return;
  document.querySelector('#tabs button[data-t="ana"]').click(); window.scrollTo({ top: 0, behavior: "smooth" }); A.convene(b.dataset.t, S.mkt);
});
window.AIC_SWING = { show: () => show(false) };
}
