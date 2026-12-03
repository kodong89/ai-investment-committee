// 추가 기능: 매수 근거 검증 · 보유 종목 점검 · 뉴스 수혜주 · 내 포트폴리오
{
const A = window.AIC; if (!A) throw new Error("app.js가 먼저 필요해요");
const $ = id => document.getElementById(id);
const { esc, num, clamp, store } = A;
const f2 = v => v == null ? "—" : Number(v).toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const RULES = () => `사용자 매매규칙: 수일~수개월 스윙, 최대 4종목, 1회 손실은 계좌의 ${A.cfg.riskPct ?? 1.5}% 이내, 종목당 최대 ${A.cfg.maxPos ?? 30}%, 손절은 기계적으로, 근거 없는 물타기 금지, 슈퍼트렌드(일봉 ATR10×3.5) 녹색일 때만 매수(빨강이면 매수 금지), 타점은 ① EMA20·슈퍼트렌드 선 근처 눌림 후 CCI 반등 ② CCI 100 초과 + 저항 구간 종가 돌파 + 거래량 ③ 녹색 전환 + 정배열 + ADX 20 초과, 손절은 슈퍼트렌드 선 아래, 2R에서 절반 익절 후 나머지는 선 종가 이탈까지 보유, 2R 목표가 바로 위 저항보다 아래일 때만 진입, 상승장(지수 200일선 위)에서만 신규 매수.`;
const lock = async (btn, fn) => {
  if (A.busy) return; if (!A.cfg.key) { alertBox("먼저 설정에서 Gemini API 키를 저장해 주세요."); return; }
  A.busy = true; btn.disabled = true;
  try { await fn(); } finally { A.busy = false; btn.disabled = false; }
};
function alertBox(m) { const e = $("err"); e.textContent = m; e.style.display = "block"; }
const errHTML = e => `<div class="rc"><div class="alert" style="margin:0">${esc(/한도를 다 썼/.test(e.message) ? e.message : "오류: " + e.message)}</div></div>`;
const tagCls = d => /매수|사자|보유|미반영/.test(d) ? "g" : /매도|손절|팔자|이미/.test(d) ? "r" : "y";
function ctx(R) {
  const F = R.S?.F || {}, T = R.S?.T || {}, V = R.verdict, P = R.P;
  return `종목: ${F.name || R.tk} (${F.ticker || ""}) · 현재가 ${F.price} ${F.currency || ""}
펀더멘털: ${JSON.stringify({ per: F.per, peg: F.peg, roe: F.roe_pct, 매출성장: F.revenue_growth_pct, eps성장: F.eps_growth_pct, 다음실적: F.next_earnings_date, 뉴스: F.news, 기업행동: F.corporate_actions })}
차트: ${JSON.stringify({ ema10: T.ema10, ema20: T.ema20, ema50: T.ema50, ema200: T.ema200, cci20: T.cci20, adx14: T.adx14, atr14: T.atr14, 지지: T.support, 저항: T.resistance, 매물대: T.overhead_poc, 수익률1m: T.return_1m_pct, 수익률3m: T.return_3m_pct, 패턴: T.pattern })}
시장 국면: ${A.regimeFor(F, R.M) || "알 수 없음"}
위원회: ${V ? `${V.score}점 ${V.band[0]}${V.veto.length ? " · 거부권: " + V.veto.join(", ") : ""}${V.market ? " · " + V.market : ""}` : "없음"} / 위원 요약: ${Object.entries(R.agents || {}).map(([k, a]) => `${k}:${R.scores?.[k]?.score ?? "-"}점 ${a.headline || ""}`).join(" | ")}
매매 계획: ${P ? `진입 ${f2(P.entry)}, 손절 ${f2(P.stop)}, 목표 ${f2(P.target ?? P.target2R)}, 손익비 ${P.rr == null ? "-" : P.rr.toFixed(2)}` : "없음"}`;
}

// ── 탭 ─────────────────────────────────────────────────
function tab(t) {
  for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("on", b.dataset.t === t);
  for (const k of ["ana", "swing", "pf"]) $("tab-" + k).hidden = k !== t;
  if (t === "pf") renderPF();
  if (t === "swing" && window.AIC_SWING) window.AIC_SWING.show();
}
$("tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) tab(b.dataset.t); });

// 분석 결과가 있을 때만 추가 점검 카드 보이기
document.addEventListener("aic:render", () => {
  const R = A.R; $("tools").style.display = R?.S && R.verdict ? "grid" : "none";
  if (R?.tk !== $("tools").dataset.tk) { $("vOut").innerHTML = ""; $("tools").dataset.tk = R?.tk || ""; }
});

// ── 1. 내 매수 근거 검증 ─────────────────────────────────
$("vGo").addEventListener("click", () => lock($("vGo"), async () => {
  const R = A.R, why = $("vText").value.trim();
  if (!why) { $("vOut").innerHTML = `<div class="rc">매수하려는 이유를 먼저 적어 주세요.</div>`; return; }
  $("vOut").innerHTML = `<div class="rc"><span class="dots"></span></div>`;
  try {
    const d = (await A.gemini(`너는 냉철하고 객관적인 월스트리트 리스크 분석가다. 사용자가 매수하려는 종목과 근거를 비판적으로 검증하라.
무조건 동의하지 말고, 근거에 문제가 있으면 돌려 말하지 말고 명확하게 지적하라. 감정이나 낙관론이 아닌 아래 데이터로만 판단하라. 한국어, 짧게.
${RULES()}
${ctx(R)}
사용자의 매수 근거: "${why.replace(/"/g, "'")}"
JSON 하나만:
{"logic":"타당|부분 타당|부실","logic_note":"근거가 맞는 부분과 틀린 부분 2문장","positives":["실제 투자 매력 1(25자)","2"],"missed_risks":["놓친 위험·악재 1(25자)","2","3"],"expectation_gap":"시장 기대와 실제 가치의 괴리 한 줄","biases":[{"name":"확증편향","detected":true|false,"why":"20자"},{"name":"군중심리·FOMO","detected":true|false,"why":"20자"},{"name":"본전 심리·손실 회피","detected":true|false,"why":"20자"}],"decision":"매수|관망|매도","blunt":"직설적인 한 마디(40자)"}`, { label: "매수 근거 검증" })).data;
    $("vOut").innerHTML = `<div class="rc">
      <div class="dec"><b>${esc(d.decision)}</b><span class="tag2 ${d.logic === "타당" ? "g" : d.logic === "부실" ? "r" : "y"}">근거 ${esc(d.logic)}</span></div>
      <div>${esc(d.logic_note)}</div>
      <h4>놓친 위험</h4><ul>${(d.missed_risks || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <h4>그래도 매력적인 점</h4><ul>${(d.positives || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <h4>기대와 가치의 괴리</h4><div>${esc(d.expectation_gap)}</div>
      <h4>심리 점검</h4><div>${(d.biases || []).map(b => `<div><span class="tag2 ${b.detected ? "r" : "g"}">${esc(b.name)} ${b.detected ? "의심" : "없음"}</span> <small style="color:#5b6b66">${esc(b.why)}</small></div>`).join("")}</div>
      <div class="blunt">${esc(d.blunt)}</div></div>`;
  } catch (e) { $("vOut").innerHTML = errHTML(e); }
}));

// ── 4. 내 포트폴리오 (보유 주수 → 시세로 비중 자동 계산) ──────
const COLORS = ["#e25b4b", "#f0a033", "#6a4fd8", "#3a6fd1", "#2fbf7f", "#e05fa8", "#20a4c4", "#9a7b4f", "#8fb339", "#c0392b"], CASH = "#f5d35b";
const MAXIN = 10, RULE_N = 4;
let pf = store.get("aic-pf2", { items: [], krw: "", usd: "", px: null }), pfView = "now";
pf.items = (pf.items || []).filter(h => String(h.t || "").trim());
const savePF = () => store.set("aic-pf2", pf);
const opt = () => store.get("aic-pfopt2", null);
const sgn = v => (v > 0 ? "+" : v < 0 ? "-" : "");
const won = v => Math.abs(v) >= 1e8 ? (v / 1e8).toFixed(2).replace(/\.?0+$/, "") + "억원" : Math.round(v / 1e4).toLocaleString("ko-KR") + "만원";
const wonS = v => sgn(v) + won(Math.abs(v));
const px$ = (v, cur) => cur === "$" ? "$" + f2(v) : f2(v) + "원";
const keyOf = t => String(t || "").trim().toLowerCase();

let editIdx = null, fCur = "USD", curTouched = false;
const guessCur = t => { t = String(t).trim(); return /^\d{6}$|^\d{4}[A-Z]\d$/i.test(t) || /^(TIGER|KODEX|ACE|SOL|RISE|PLUS|HANARO|KIWOOM|ARIRANG|KOSEF|TIMEFOLIO|KoAct)\b/i.test(t) || /^(삼성|현대|기아|SK|LG|카카오|네이버|NAVER|한화|포스코|POSCO|셀트리온|두산|HD|에코프로|한국|신한|KB|하나|우리)/i.test(t) ? "KRW" : "USD"; };
function setCur(c) {
  fCur = c;
  for (const b of document.querySelectorAll("#fCur button")) b.classList.toggle("on", b.dataset.c === c);
  const u = c === "USD" ? "$" : "원";
  $("fAL").textContent = `평균 매수가 (${u})`; $("fPL").textContent = `현재가 (${u})`;
  $("fA").placeholder = c === "USD" ? "예: 230.5" : "예: 60000"; $("fP").placeholder = c === "USD" ? "예: 9.72" : "예: 5245";
}
$("fCur").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { curTouched = true; setCur(b.dataset.c); } });
$("fT").addEventListener("input", () => { if (!curTouched) setCur(guessCur($("fT").value)); });
function pfRowsHTML() {
  const H = pf.items.filter(h => String(h.t).trim());
  $("pfList").innerHTML = H.length ? pf.items.map((h, i) => String(h.t).trim() ? `<div class="pfl"><span>${esc(pf.px?.map?.[keyOf(h.t)]?.name || h.t)}<small>${f2(num(h.q))}주 · 평단 ${num(h.avg) ? px$(num(h.avg), (h.cur || guessCur(h.t)) === "USD" ? "$" : "원") : "미입력"}</small></span>
      <button type="button" class="mini" data-ed="${i}">수정</button><button type="button" class="mini" data-del="${i}">삭제</button></div>` : "").join("")
    : `<p style="margin:6px 0;font-size:14px;opacity:.75">아직 종목이 없어요. 아래에서 하나씩 추가하세요.</p>`;
  const full = H.length >= MAXIN && editIdx == null;
  $("fSave").disabled = full; $("fTitle").textContent = editIdx != null ? `${pf.items[editIdx].t} 수정` : full ? `최대 ${MAXIN}종목이에요` : "종목 추가";
  $("fSave").textContent = editIdx != null ? "수정 저장" : "추가"; $("fCancel").hidden = editIdx == null;
  $("pfKRW").value = pf.krw ?? ""; $("pfUSD").value = pf.usd ?? "";
}
function startEdit(i) { editIdx = i; const h = pf.items[i]; $("fT").value = h.t; $("fQ").value = h.q; $("fA").value = h.avg ?? ""; $("fP").value = h.px ?? ""; curTouched = !h.curAuto; setCur(h.cur || (/KRW/.test(pf.px?.map?.[keyOf(h.t)]?.currency || "") ? "KRW" : guessCur(h.t))); $("pfEdit").open = true; pfRowsHTML(); $("fQ").focus(); }
function resetForm() { editIdx = null; curTouched = false; setCur("USD"); $("fT").value = $("fQ").value = $("fA").value = $("fP").value = ""; pfRowsHTML(); }
$("pfList").addEventListener("click", e => {
  const ed = e.target.dataset.ed, del = e.target.dataset.del;
  if (ed != null) startEdit(+ed);
  if (del != null) { pf.items.splice(+del, 1); pf.items = pf.items.filter(h => String(h.t).trim()); savePF(); store.set("aic-pfopt2", null); resetForm(); renderPF(); }
});
$("fCancel").addEventListener("click", resetForm);
$("fSave").addEventListener("click", () => lock($("fSave"), async () => {
  const t = $("fT").value.trim(), q = num($("fQ").value), avg = num($("fA").value), mp = num($("fP").value);
  if (!t || !q) { $("pfStatus").textContent = "종목과 보유 주수를 넣어 주세요."; return; }
  pf.items = pf.items.filter(h => String(h.t).trim());
  const item = { t, q: String(q), avg: avg ? String(avg) : "", px: mp ? String(mp) : "", cur: fCur, curAuto: !curTouched };
  if (editIdx != null) pf.items[editIdx] = item; else {
    const j = pf.items.findIndex(h => keyOf(h.t) === keyOf(t));
    if (j >= 0) pf.items[j] = item; else if (pf.items.length < MAXIN) pf.items.push(item);
  }
  savePF(); store.set("aic-pfopt2", null); pfView = "now"; resetForm();
  if (!pf.px?.map?.[keyOf(t)] && !mp) { try { await loadPrices(); } catch (er) { $("pfOut").innerHTML = errHTML(er); } }
  $("pfStatus").textContent = `${t} 저장했어요.`; renderPF();
}));
for (const id of ["pfKRW", "pfUSD"]) $(id).addEventListener("change", () => { pf.krw = $("pfKRW").value.replace(/[^0-9.]/g, ""); pf.usd = $("pfUSD").value.replace(/[^0-9.]/g, ""); savePF(); renderPF(); });
const holdings = () => pf.items.filter(h => String(h.t).trim() && num(h.q) > 0);

// 시세·환율 불러오기 (API 1회)
const PX_HINT = `종목명은 사용자가 증권사 앱에서 보는 이름이라 길거나 줄여 쓴 이름일 수 있다. 일반 주식뿐 아니라 ETF·레버리지 ETF도 있다.
예: "디렉시온 테슬라 2X" = TSLL(미국), "PROSHARES QQQ 3X" = TQQQ(미국), "TIGER 삼성전자단일종목레버리지" = 한국 ETF(코드에 영문이 섞인 6자리일 수 있음, 예 0195R0).
미국은 Yahoo Finance·stockanalysis.com, 한국은 네이버 금융·KRX에서 확인하라.`;
async function fetchPx(list, label, raw) {
  return (await A.gemini(`오늘은 ${A.today()}. 구글 검색으로 아래 번호별 종목의 정확한 티커(또는 한국 종목코드)와 가장 최근 가격, 원달러 환율을 찾아라.
${PX_HINT}
${list.map((t, i) => `${i + 1}. ${t}`).join("\n")}
한국 종목은 원화, 미국 종목은 달러. 가격을 못 찾아도 티커·종목코드는 반드시 채워라. 못 찾은 가격만 null. 번호(no)를 반드시 그대로 써라.
설명 없이 JSON 하나만:
{"usdkrw":숫자,"items":[{"no":번호,"name":"정식 이름(짧게)","ticker":"티커 또는 종목코드","currency":"USD|KRW","price":숫자,"leveraged":true|false}]}`, { search: true, label, raw })).data;
}
// 티커를 알면 시세 페이지를 직접 읽게 함 (url_context)
const quoteUrls = x => { const t = String(x.ticker || "").trim().toUpperCase(); if (!t) return [];
  return /KRW/.test(x.currency || "") || /^\d{4}[0-9A-Z]{2}$/.test(t)
    ? [`https://m.stock.naver.com/domestic/stock/${t}/total`, `https://finance.naver.com/item/main.naver?code=${t}`]
    : [`https://stockanalysis.com/etf/${t.toLowerCase()}/`, `https://stockanalysis.com/stocks/${t.toLowerCase()}/`, `https://finance.yahoo.com/quote/${t}/`]; };
async function fetchByUrl(cands, raw) {
  return (await A.gemini(`아래 웹페이지들을 직접 열어서 각 종목의 현재가(또는 최근 종가)를 읽어라. 페이지에 없는 값은 지어내지 말고 null.
${cands.map((c, i) => `${i + 1}. ${c.name || c.ticker} (${c.ticker}): ${quoteUrls(c).join(" , ")}`).join("\n")}
설명 없이 JSON 하나만: {"items":[{"no":번호,"price":숫자,"currency":"USD|KRW"}]}`, { urls: true, search: true, label: "시세 페이지 확인", raw })).data;
}
async function loadPrices() {
  const H = holdings(); if (!H.length) { pf.px = null; return; }
  $("pfStatus").textContent = "보유 종목 시세와 환율을 불러오는 중…";
  const list = H.map(h => h.t), map = {}, log = [], meta = {};
  const r1 = {}; let d = {};
  try { d = await fetchPx(list, "시세 불러오기", r1); } catch (e) { log.push(`1차 검색 오류: ${e.message}`); if (/한도|API key|403/.test(e.message)) throw e; }
  log.push(`1차 응답: ${(r1.text || "").slice(0, 600)}`);
  const items = d.items || [];
  // 번호 → 순서 → 이름·티커 순으로 짝짓기
  const findFor = (t, i) => items.find(x => num(x.no) === i + 1) || (items.length === list.length ? items[i] : null)
    || items.find(x => [x.name, x.ticker].some(v => v && (keyOf(t).includes(keyOf(v)) || keyOf(v).includes(keyOf(t)))));
  list.forEach((t, i) => { const x = findFor(t, i); if (x) { meta[keyOf(t)] = x; if (num(x.price)) map[keyOf(t)] = x; } });
  // 못 찾은 종목: 티커가 있으면 시세 페이지를 직접 읽음
  let miss = list.filter(t => !map[keyOf(t)]);
  const cands = miss.map(t => ({ t, ...(meta[keyOf(t)] || {}) })).filter(c => c.ticker);
  if (cands.length) {
    $("pfStatus").textContent = `${cands.map(c => c.ticker).join(", ")} 시세 페이지를 직접 확인하는 중…`;
    const r2 = {};
    try { const d2 = await fetchByUrl(cands, r2);
      cands.forEach((c, i) => { const x = (d2.items || []).find(y => num(y.no) === i + 1) || (d2.items || [])[i]; if (x && num(x.price)) map[keyOf(c.t)] = { ...c, price: num(x.price), currency: x.currency || c.currency }; });
    } catch (e) { log.push(`페이지 확인 오류: ${e.message}`); }
    log.push(`페이지 확인 응답: ${(r2.text || "").slice(0, 400)}`);
  }
  miss = list.filter(t => !map[keyOf(t)]);
  pf.px = { at: Date.now(), fx: num(d.usdkrw) || pf.px?.fx || 1400, map, log, miss: miss.map(t => `${t} → ${meta[keyOf(t)]?.ticker || "티커 못 찾음"}`) };
  for (const h of pf.items) { const x = map[keyOf(h.t)], c = x?.currency; if (!h.curAuto || !c) continue;
    const real = /KRW|원/.test(c) ? "KRW" : "USD", r = num(h.avg) && num(x.price) ? num(x.price) / num(h.avg) : null;
    if (real !== h.cur && (r == null || (r > 0.2 && r < 5))) h.cur = real;
    h.curAuto = false; }
  savePF();
}
function calc() {
  const H = holdings(), px = pf.px, fx = px?.fx || 1400;
  const rows = H.map((h, i) => { const p = px?.map?.[keyOf(h.t)]; const manual = !num(p?.price) && num(h.px); const price = num(p?.price) || num(h.px);
    const itemUsd = (h.cur || guessCur(h.t)) === "USD", usd = manual ? itemUsd : (p?.currency ? /USD|\$/.test(p.currency) : itemUsd);
    const unit = price ? price * (usd ? fx : 1) : null;
    const avg = num(h.avg), avgUnit = avg ? avg * (itemUsd ? fx : 1) : null, cost = avgUnit ? avgUnit * num(h.q) : null, val = unit ? unit * num(h.q) : null;
    return { i: pf.items.indexOf(h), t: h.t, q: num(h.q), avg, name: p?.name || h.t, ticker: p?.ticker || h.t, price, cur: usd ? "$" : "원", unit, val, cost,
      pnl: cost != null && val != null ? val - cost : null, pnlPct: avgUnit && unit ? (unit / avgUnit - 1) * 100 : null, avgCur: itemUsd ? "$" : "원", manual, lev: p?.leveraged === true || /2x|3x|레버리지|leverag|ultra/i.test(h.t + " " + (p?.name || "")), c: COLORS[i % COLORS.length] }; });
  const cash = (num(pf.krw) || 0) + (num(pf.usd) || 0) * fx;
  const total = rows.reduce((a, r) => a + (r.val || 0), 0) + cash;
  for (const r of rows) r.now = total && r.val != null ? r.val / total * 100 : null;
  const withCost = rows.filter(r => r.pnl != null), cost = withCost.reduce((a, r) => a + r.cost, 0), pnl = withCost.reduce((a, r) => a + r.pnl, 0);
  return { rows, cash, cashPct: total ? cash / total * 100 : 0, total, fx, missing: rows.filter(r => r.val == null), cost, pnl, pnlPct: cost ? pnl / cost * 100 : null, noAvg: rows.filter(r => !r.avg).length };
}
function signalOf(t, o) {
  const k = keyOf(t), x = A.hist().find(h => [h.tk, h.S?.F?.ticker, h.S?.F?.name].some(v => keyOf(v) === k));
  if (x?.verdict) return x.verdict.band[1] === "buy" ? ["사자", "b"] : x.verdict.band[1] === "out" ? ["팔자", "s"] : ["중립", ""];
  const s = o?.holdings?.find(h => keyOf(h.input || h.ticker) === k)?.signal;
  return s ? [s, s === "사자" ? "b" : s === "팔자" ? "s" : ""] : null;
}
function renderPF() {
  pfRowsHTML();
  const C0 = calc(), o = opt(), H = C0.rows, showSug = pfView === "sug" && o;
  const dots = `<span class="dot" style="background:#ff5f57"></span><span class="dot" style="background:#febc2e"></span><span class="dot" style="background:#28c840"></span>&nbsp;내 포트폴리오`;
  $("pfGo").style.display = H.length && pf.px ? "" : "none";
  if (!H.length) { $("pfCard").innerHTML = `<div class="pfh">${dots}</div><div style="padding:28px 18px;color:#9aa4b2">아래 "보유 종목 편집"에서 종목, <b>보유 주수</b>, <b>평균 매수가</b>를 하나씩 추가하세요. 비중과 손익은 시세로 자동 계산돼요. 최대 10종목.</div>`; $("pfEdit").open = true; renderPFOut(null); return; }
  if (!pf.px) { $("pfCard").innerHTML = `<div class="pfh">${dots}</div><div style="padding:28px 18px;color:#9aa4b2">시세를 아직 못 불러왔어요. <button type="button" id="pfRefresh" class="mini">시세 불러오기</button></div>`; renderPFOut(null); return; }
  const sug = r => { const x = o?.holdings?.find(h => keyOf(h.input || h.ticker) === keyOf(r.t)); return x ? num(x.suggest_pct) : null; };
  for (const r of H) { r.sug = sug(r); r.tq = (r.sug != null && r.unit) ? Math.floor(r.sug / 100 * C0.total / r.unit) : null; }
  const cashSug = o ? num(o.cash_suggest_pct) : null;
  const val = (r, isCash) => showSug ? (isCash ? (cashSug ?? C0.cashPct) : (r.sug ?? r.now ?? 0)) : (isCash ? C0.cashPct : (r.now ?? 0));
  let acc = 0; const C = 2 * Math.PI * 42;
  const arcs = [...H.map(r => ({ v: val(r), c: r.c })), { v: val(null, true), c: CASH }].filter(s => s.v > 0).map(s => { const len = s.v / 100 * C, el = `<circle r="42" cx="50" cy="50" fill="none" stroke="${s.c}" stroke-width="14" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}"/>`; acc += len; return el; }).join("");
  const dlt = (s, n, dq) => s == null || n == null ? "<span></span>" : `<span class="d" style="color:${s - n > 0.5 ? "#2fbf7f" : s - n < -0.5 ? "#ff6f59" : "#9aa4b2"}">${s - n >= 0 ? "+" : ""}${(s - n).toFixed(0)}%p${dq != null && dq !== 0 ? `<br>${dq > 0 ? "+" : ""}${dq}주` : ""}</span>`;
  const row = r => { const sig = signalOf(r.t, o);
    return `<div class="pi" data-i="${r.i}" title="눌러서 수정"><span class="lg" style="background:${r.c}">${esc(String(r.name).slice(0, 1).toUpperCase())}</span>
      <div><div class="nm2">${esc(r.name)}${sig ? `<span class="sg ${sig[1]}">${esc(sig[0])}</span>` : ""}${r.lev ? `<span class="sg" style="background:#4a3a10;color:#ffd977">레버리지</span>` : ""}${r.lev && r.pnlPct != null && r.pnlPct <= -7 ? `<span class="sg s">규칙상 손절 -7%</span>` : ""}</div>
        <div class="sub2">${f2(r.q)}주 · ${r.avg ? `${px$(r.avg, r.avgCur)} → ` : "평단 미입력 · "}${r.price ? px$(r.price, r.cur) + (r.manual ? " (직접 입력)" : "") : "시세 없음 · 눌러서 현재가 입력"}${r.val != null ? ` · ${won(r.val)}` : ""}</div>
        ${r.pnl != null ? `<div class="sub2"><span class="pnl ${r.pnl >= 0 ? "up" : "dn"}">${sgn(r.pnlPct)}${Math.abs(r.pnlPct).toFixed(1)}% · ${wonS(r.pnl)}</span></div>` : ""}
        <div class="pb"><i style="width:${clamp(val(r), 0, 100)}%;background:${r.c}"></i></div></div>
      <span class="w">${r.now == null ? "—" : f2(Math.round(val(r) * 10) / 10) + "%"}</span>${o ? dlt(r.sug, r.now, r.tq != null ? r.tq - r.q : null) : "<span></span>"}</div>`; };
  const cashRow = `<div class="pi cash"><span class="lg" style="background:${CASH};color:#1a1400">₩</span>
      <div><div class="nm2">현금</div><div class="sub2">${won(C0.cash)}${num(pf.usd) ? ` (달러 $${f2(num(pf.usd))} 포함)` : ""}</div><div class="pb"><i style="width:${clamp(val(null, true), 0, 100)}%;background:${CASH}"></i></div></div>
      <span class="w">${f2(Math.round(val(null, true) * 10) / 10)}%</span>${o ? dlt(cashSug, C0.cashPct, null) : "<span></span>"}</div>`;
  $("pfCard").innerHTML = `<div class="pfh">${dots}${o ? `<span class="sw"><button type="button" data-v="now" class="${pfView === "now" ? "on" : ""}">현재</button><button type="button" data-v="sug" class="${pfView === "sug" ? "on" : ""}">제안</button></span>` : ""}</div>
    ${H.length > RULE_N ? `<div class="over">매매규칙 ${RULE_N}종목 초과 · 지금 ${H.length}종목이에요. 포트폴리오 점검을 누르면 ${RULE_N}종목 이내로 줄이는 방법을 제안해요.</div>` : ""}
    <div class="pfb2"><div class="donut"><svg viewBox="0 0 100 100"><circle r="42" cx="50" cy="50" fill="none" stroke="#1d232c" stroke-width="14"/>${arcs}</svg>
      <div class="c"><div><small>현금</small><b>${f2(Math.round(val(null, true)))}%</b><small>총 ${won(C0.total)}</small></div></div></div>
      <div class="pl">${H.map(row).join("")}${cashRow}</div></div>
    <div class="tot">평가금액 <b>${won(C0.total - C0.cash)}</b>${C0.cost ? `<span>매수금액 <b>${won(C0.cost)}</b></span><span>평가손익 <b class="pnl ${C0.pnl >= 0 ? "up" : "dn"}">${wonS(C0.pnl)} (${sgn(C0.pnlPct)}${Math.abs(C0.pnlPct).toFixed(1)}%)</b></span>` : ""}${C0.noAvg ? `<span style="color:#9aa4b2">평단 미입력 ${C0.noAvg}종목은 손익 제외</span>` : ""}</div>
    ${C0.missing.length && pf.px?.log ? `<details style="margin:0 18px 8px;font-size:12px;color:#9aa4b2"><summary style="min-height:32px">시세를 못 찾은 이유 보기</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere;background:#151a22;border-radius:8px;padding:8px;margin-top:4px">${esc([...(pf.px.miss || []).map(x => "· " + x), "", ...pf.px.log].join("\n"))}</div></details>` : ""}
    <div style="padding:4px 18px 12px;font-size:12px;color:#9aa4b2">시세 ${esc(new Date(pf.px.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }))} · 환율 ${f2(C0.fx)}원 <button type="button" id="pfRefresh" class="mini" style="min-height:30px">시세 새로고침</button>${C0.missing.length ? ` · <span style="color:#ff6f59">${esc(C0.missing.map(r => r.t).join(", "))} 시세를 못 찾았어요. 종목을 눌러 현재가를 직접 넣거나 티커(예: TSLL)로 바꿔 보세요</span>` : ""}</div>`;
  renderPFOut(o);
}
$("pfCard").addEventListener("click", e => {
  const b = e.target.closest(".sw button"); if (b) { pfView = b.dataset.v; renderPF(); return; }
  const pi = e.target.closest(".pi[data-i]"); if (pi && +pi.dataset.i >= 0) { startEdit(+pi.dataset.i); $("pfEdit").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (e.target.id === "pfRefresh") lock(e.target, async () => { try { await loadPrices(); $("pfStatus").textContent = "시세를 새로 불러왔어요."; } catch (er) { $("pfOut").innerHTML = errHTML(er); } renderPF(); });
});
function renderPFOut(o) {
  if (!o) { if (!$("pfOut").querySelector(".alert")) $("pfOut").innerHTML = ""; return; }
  $("pfOut").innerHTML = `<div class="rc" style="margin-top:14px">
    <h4>리밸런싱 전략</h4><div>${esc(o.strategy)}</div>
    <details style="margin-top:10px"><summary style="font-weight:700;min-height:36px">정리 기준 보기</summary><ol class="crit">
      <li><b>매매규칙</b> · 최대 ${RULE_N}종목, 종목당 ${num(A.cfg.maxPos) ?? 30}% 이하, 1회 손실 ${num(A.cfg.riskPct) ?? 1}%, 물타기 금지</li>
      <li><b>장 흐름</b> · 상승장 정상 매매 / 조정장 신규 매수 쉬기 / 하락장 신규 매수 중지·현금 확대${o.regime ? ` (점검 당시 ${esc(o.regime)})` : ""}</li>
      <li><b>정리 우선순위</b> · 추세가 꺾이거나 매수 근거가 약한 종목 → 업종이 겹치는 종목 → 손실 위험이 큰 종목 순으로 줄이고, 추세·실적이 가장 강한 종목을 남김</li>
      <li><b>분산</b> · 업종 쏠림과 종목 간 상관관계, 예상 변동성</li>
      <li><b>위원회 점수</b> · 종목 분석 탭에서 분석한 종목은 그 점수를 참고</li>
      <li><b>본전 심리 배제</b> · 매수가와 손익은 판단 기준에서 뺌</li>
      <li><b>코드 보정</b> · 종목당 상한 초과분 삭감, ${RULE_N}종목 초과 시 제안 비중이 작은 종목부터 정리</li>
    </ol><p style="font-size:12px;color:#5b6b66;margin:4px 0 0">"추세가 꺾였다", "근거가 약하다"는 AI가 최신 검색 결과로 판단해요. 종목 분석 탭처럼 코드로 채점한 값은 아니에요.</p></details>
    <h4>종목별 판단</h4><div class="opts">${(o.holdings || []).slice().sort((a, b) => num(b.suggest_pct) - num(a.suggest_pct)).map(h => `<div class="opt" ${num(h.suggest_pct) === 0 ? 'style="border-color:#ff6f59;background:#fff5f3"' : ""}><b>${esc(h.name || h.ticker)}</b>${num(h.suggest_pct) === 0 ? ' <span class="tag2 r">정리</span>' : ""} <span class="tag2 ${tagCls(h.signal || "")}">${esc(h.signal)}</span> ${f2(num(h.current_pct))}% → <b>${f2(num(h.suggest_pct))}%</b><br>${h.basis ? ` <span class="tag2">${esc(h.basis)}</span>` : ""}<br><small style="color:#5b6b66">${esc(h.sector || "")} · ${esc(h.reason)}${h.score ? ` · 위원회 ${esc(h.score)}` : ""}</small></div>`).join("")}</div>
    <h4>업종 쏠림</h4><div>${esc(o.concentration)}</div>
    <h4>종목 간 상관관계</h4><div>${esc(o.correlation)}</div>
    <h4>주요 위험</h4><ul>${(o.risks || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul>
    <h4>예상 변동성</h4><div>${esc(o.volatility)}</div>
    <p style="font-size:12px;color:#5b6b66;margin:10px 0 0">${esc(new Date(o.at).toLocaleString("ko-KR"))} 기준 · 주 수 변화는 제안 비중을 현재 시세로 환산한 값이에요.</p></div>`;
}
$("pfGo").addEventListener("click", () => lock($("pfGo"), async () => {
  const C0 = calc(); if (!C0.rows.length) return;
  const cap = num(A.cfg.maxPos) ?? 30;
  $("pfStatus").textContent = "장 흐름과 보유 종목 최신 데이터를 확인하는 중…";
  try {
    let M = null; try { M = await A.getMarket(); } catch (e) {}
    const past = C0.rows.map(r => { const k = keyOf(r.t), x = A.hist().find(y => [y.tk, y.S?.F?.ticker, y.S?.F?.name].some(v => keyOf(v) === k)); return x?.verdict ? `${r.t}: 위원회 ${x.verdict.score}점 ${x.verdict.band[0]}` : null; }).filter(Boolean);
    $("pfStatus").textContent = "포트폴리오 점검 중…";
    const d = (await A.gemini(`오늘은 ${A.today()}. 너는 글로벌 자산운용사의 포트폴리오 매니저이자 투자 전략가다. 사용자의 주식 포트폴리오를 수익성과 위험을 함께 고려해 점검하고 최적 비중을 제안하라.
구글 검색으로 각 종목의 최신 주가 흐름·실적·뉴스를 확인하라. 수익률뿐 아니라 손실 위험과 분산 효과를 함께 고려하라. 한국어, 짧게.
${RULES()}
장 흐름: 미국 ${M?.regime_us || "미상"}, 한국 ${M?.regime_kr || "미상"} (상승장: 정상 매매 최대 4종목 / 조정장: 신규 매수 쉬기, 보유 종목만 관리 / 하락장: 신규 매수 중지·현금 확대). VIX ${M?.vix ?? "미상"}.
현재 보유(시세 기준 비중·손익): ${C0.rows.map(r => `${r.t} ${r.q}주 ${r.now == null ? "비중 미상" : r.now.toFixed(1) + "%"}${r.pnlPct != null ? ` 손익 ${r.pnlPct.toFixed(1)}%` : ""}`).join(", ")}, 현금 ${C0.cashPct.toFixed(1)}%
주의: 매수가와 현재 손익은 참고만 하고 판단 기준으로 삼지 마라(본전 심리 배제). 손실 중이어도 추세가 꺾였으면 줄이고, 수익 중이어도 근거가 약하면 줄여라.
${past.length ? "위원회 최근 분석: " + past.join(" / ") : ""}
규칙: 제안 비중은 종목당 ${cap}% 이하, 주식+현금 합계 100%. 매수 근거가 약하거나 추세가 꺾인 종목은 줄이고, 업종이 겹치면 한쪽을 줄여라.${C0.rows.length > RULE_N ? ` 현재 ${C0.rows.length}종목으로 매매규칙(최대 ${RULE_N}종목)을 넘었다. 반드시 suggest_pct가 0보다 큰 종목이 ${RULE_N}개 이하가 되게 하고, 정리할 종목은 suggest_pct 0으로 두고 reason에 정리 이유를 써라. 남길 종목은 추세·실적이 가장 강한 것으로 고르고 업종이 겹치지 않게 하라. strategy에 어떤 종목부터 정리할지 순서를 써라.` : ""}
설명 없이 JSON 하나만:
{"holdings":[{"input":"사용자가 입력한 그대로","ticker":"티커","name":"회사명(짧게)","sector":"업종","signal":"사자|중립|팔자","current_pct":숫자,"suggest_pct":숫자,"reason":"비중 조정 이유(30자)","basis":"추세 꺾임|근거 약함|업종 중복|손실 위험 큼|밸류 부담|추세·실적 강함|분산 효과 중 핵심 하나"}],"cash_suggest_pct":숫자,"concentration":"업종 쏠림 평가 한 줄","correlation":"종목 간 상관관계·분산 수준 한 줄","risks":["주요 위험1(30자)","2"],"volatility":"예상 변동성 한 줄","strategy":"개선된 포트폴리오와 리밸런싱 순서 2문장"}`, { search: true, label: "포트폴리오 점검" })).data;
    let tot = 0;
    for (const h of d.holdings || []) { if (!h.input) h.input = h.ticker;
      { const x = A.hist().find(y => [y.tk, y.S?.F?.ticker, y.S?.F?.name].some(v => keyOf(v) === keyOf(h.input) || keyOf(v) === keyOf(h.ticker))); if (x?.verdict) h.score = `${x.verdict.score}점 ${x.verdict.band[0]}`; } const r = C0.rows.find(x => keyOf(x.t) === keyOf(h.input) || keyOf(x.ticker) === keyOf(h.ticker)); if (r) { h.input = r.t; h.current_pct = r.now != null ? Math.round(r.now * 10) / 10 : h.current_pct; }
      h.suggest_pct = clamp(Math.round(num(h.suggest_pct) ?? num(h.current_pct) ?? 0), 0, cap); tot += h.suggest_pct; }
    const keep = (d.holdings || []).filter(h => h.suggest_pct > 0).sort((a, b) => b.suggest_pct - a.suggest_pct);
    for (const h of keep.slice(RULE_N)) { tot -= h.suggest_pct; h.suggest_pct = 0; h.signal = "팔자"; h.reason = "4종목 규칙 · " + (h.reason || "정리 대상"); }
    if (tot > 100) { const k = 100 / tot; tot = 0; for (const h of d.holdings) { h.suggest_pct = Math.floor(h.suggest_pct * k); tot += h.suggest_pct; } }
    d.cash_suggest_pct = 100 - tot; d.at = Date.now(); d.regime = M ? `미국 ${M.regime_us || "-"} · 한국 ${M.regime_kr || "-"}` : null;
    store.set("aic-pfopt2", d); pfView = "sug"; renderPF();
    $("pfStatus").textContent = "완료 · 차트 위 [현재]/[제안]으로 바꿔 볼 수 있어요.";
  } catch (e) { $("pfStatus").textContent = ""; $("pfOut").innerHTML = errHTML(e); }
}));
try { localStorage.removeItem("aic-pf"); localStorage.removeItem("aic-pfopt"); } catch (e) {}
renderPF();
setCur("USD");

// ── 트레이딩뷰 차트 (공식 위젯: 자세히 볼 때) ─────────────
const tvSymbol = F => { const t = String(F?.ticker || "").replace(/\.(KS|KQ)$/i, "").trim(); if (!t) return null;
  if (/^(KRX|NASDAQ|NYSE|AMEX):/i.test(t)) return t.toUpperCase();
  return /^\d{4}[0-9A-Z]{2}$/i.test(t) || /KRW|원/.test(F.currency || "") ? `KRX:${t.toUpperCase()}` : t.toUpperCase(); };
function loadTV() { return window.TradingView ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://s3.tradingview.com/tv.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
async function openTV() {
  const sym = tvSymbol(A.R?.S?.F); if (!sym) return;
  const box = $("tvBox"); box.classList.add("on"); box.innerHTML = `<div id="tvChart" style="height:100%"></div>`; $("tvOpen").textContent = "다시 불러오기";
  try {
    await loadTV();
    new window.TradingView.widget({ container_id: "tvChart", symbol: sym, interval: "D", timezone: "Asia/Seoul", theme: "dark", style: "1", locale: "kr", autosize: true,
      hide_side_toolbar: true, allow_symbol_change: true, withdateranges: true, save_image: false,
      studies: [
        { id: "MAExp@tv-basicstudies", inputs: { length: 10 } }, { id: "MAExp@tv-basicstudies", inputs: { length: 20 } },
        { id: "MAExp@tv-basicstudies", inputs: { length: 50 } }, { id: "MAExp@tv-basicstudies", inputs: { length: 200 } },
        { id: "CCI@tv-basicstudies", inputs: { length: 20 } }, { id: "ATR@tv-basicstudies", inputs: { length: 14 } } ] });
  } catch (e) { box.innerHTML = `<div style="padding:16px;color:#ffd6cf">트레이딩뷰 차트를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</div>`; }
}
// ── 페이지 안 차트 (계산 서버 일봉으로 직접 그림: 위원회 숫자와 동일) ─────────────
const LWC = "https://unpkg.com/lightweight-charts@4.2.3/dist/lightweight-charts.standalone.production.js";
function loadLWC() { return window.LightweightCharts ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = LWC; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
let NC = null;
async function drawNative(T, P, F) {
  const S = T.series; if (!S?.t?.length) return false;
  const box = $("ncBox"); box.style.display = "block";
  try { await loadLWC(); } catch (e) { box.style.display = "none"; return false; }
  if (NC) { try { NC.a.remove(); NC.b.remove(); } catch (e) {} NC = null; }
  $("ncPrice").innerHTML = ""; $("ncCci").innerHTML = "";
  const L = window.LightweightCharts, base = { autoSize: true, layout: { background: { type: "solid", color: "transparent" }, textColor: "#cfe3da", fontSize: 11 },
    grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,.06)" } }, rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false }, crosshair: { mode: 0 }, handleScroll: true, handleScale: true };
  const a = L.createChart($("ncPrice"), { ...base, timeScale: { ...base.timeScale, visible: false } });
  const b = L.createChart($("ncCci"), { ...base, layout: { ...base.layout, attributionLogo: false }, rightPriceScale: { borderVisible: false, scaleMargins: { top: .1, bottom: .1 } } }); // 출처 로고는 위 차트에 한 번만
  const kr = /KRW|원/.test(F?.currency || "");
  const fmtp = kr ? { type: "price", precision: 0, minMove: 1 } : { type: "price", precision: 2, minMove: 0.01 };
  const cs = a.addCandlestickSeries({ upColor: "#1d9a64", downColor: "#d9472f", borderVisible: false, wickUpColor: "#1d9a64", wickDownColor: "#d9472f", priceFormat: fmtp });
  cs.setData(S.t.map((t, i) => ({ time: t, open: S.o[i], high: S.h[i], low: S.l[i], close: S.c[i] })));
  const line = (key, color, w) => { const ls = a.addLineSeries({ color, lineWidth: w, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: fmtp });
    ls.setData(S.t.map((t, i) => S[key][i] == null ? null : { time: t, value: S[key][i] }).filter(Boolean)); };
  line("e20", "#f5c542", 2); line("e50", "#4aa3ff", 2); line("e200", "#c77dff", 2);
  // 슈퍼트렌드(ATR10×3.5): 녹색/빨강, 색이 바뀌는 날로 이어지는 구간은 투명하게 해서 선이 끊겨 보이게
  const stc = window.STX ? window.STX.supertrend(S) : null;
  if (stc) {
    const ls = a.addLineSeries({ color: "#2ee08a", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: fmtp });
    ls.setData(S.t.map((t, i) => stc.line[i] == null ? null : { time: t, value: stc.line[i],
      color: i > 0 && stc.trend[i - 1] !== stc.trend[i] ? "rgba(0,0,0,0)" : stc.trend[i] === 1 ? "#2ee08a" : "#ff5c5c" }).filter(Boolean));
  }
  const pl = (price, color, title, style = 0, ax = true) => price && cs.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: ax, title });
  // 자동 지지·저항: 가장 가까운 저항 1개·지지 1개 구간(위·아래 끝 점선, 가운데 실선)
  const zs = T.st?.zones;
  if (zs) for (const [z, col, nm] of [[zs.above[0], "rgba(255,120,120,", "저항"], [zs.below[0], "rgba(110,170,255,", "지지"]]) if (z) {
    pl(z.hi, col + ".55)", "", 2, false); pl(z.lo, col + ".55)", "", 2, false); pl(z.price, col + ".95)", `${nm} ${"★".repeat(z.stars)}`, 0, true);
  }
  if (P) {
    pl(P.entry, "#cfe3da", "진입", 2); pl(P.stop, "#ff6b57", "손절"); pl(P.st ? P.target2R : (P.target ?? P.target2R), "#4fd08f", P.st ? "2R" : "목표");
    if (P.breakout && !zs) pl(P.breakout, "#f5a524", "돌파", 2);
  }
  const cc = b.addLineSeries({ color: "#e6f5c8", lineWidth: 2, priceLineVisible: false, lastValueVisible: true });
  cc.setData(S.t.map((t, i) => S.cci[i] == null ? null : { time: t, value: S.cci[i] }).filter(Boolean));
  for (const [v, c] of [[100, "rgba(79,208,143,.6)"], [0, "rgba(255,255,255,.25)"], [-100, "rgba(255,107,87,.6)"]]) cc.createPriceLine({ price: v, color: c, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" });
  const nb = S.t.length, vis = { from: Math.max(0, nb - 130), to: nb + 3 }; // 최근 6개월만 보이게 (앞쪽은 구간 계산용, 왼쪽으로 밀면 보임)
  a.timeScale().setVisibleLogicalRange(vis); b.timeScale().setVisibleLogicalRange(vis);
  let sync = false; const link = (x, y) => x.timeScale().subscribeVisibleLogicalRangeChange(r => { if (sync || !r) return; sync = true; y.timeScale().setVisibleLogicalRange(r); sync = false; });
  link(a, b); link(b, a);
  NC = { a, b };
  renderStCard(T, P, F);
  const atr = num(T.atr14), px = num(F?.price);
  const sl = T.st ? `<span style="color:${T.st.green ? "#2ee08a" : "#ff5c5c"}">━ 슈퍼트렌드 ${f2(r2(T.st.line))}</span> ` : "";
  $("ncInfo").innerHTML = sl + `<span style="color:#f5c542">━ EMA20 ${f2(T.ema20)}</span> <span style="color:#4aa3ff">━ EMA50 ${f2(T.ema50)}</span> <span style="color:#c77dff">━ EMA200 ${f2(T.ema200)}</span><br>`
    + `CCI(20) <b>${f2(T.cci20)}</b> · ATR(14) <b>${f2(atr)}</b>${atr && px ? ` (하루 ${(atr / px * 100).toFixed(1)}%)` : ""}${P ? ` · 손절 −${(P.riskPct * 100).toFixed(1)}%` : ""}`;
  return true;
}
const r2 = v => v == null ? null : Math.round(v * 100) / 100;
// ── 내 매매법 판정 카드: 슈퍼트렌드 상태 · 3가지 타점 · 지지·저항 구간(★) · 구간 읽기 ──
function renderStCard(T, P, F) {
  const box = $("stCard"), s = T?.st; if (!box) return;
  if (!s) { box.style.display = "none"; return; }
  box.style.display = "block";
  const px = num(F?.price) ?? T.price, pc = v => px ? `${v >= px ? "+" : ""}${((v / px - 1) * 100).toFixed(1)}%` : "";
  const ent = [["눌림", "① 눌림", "EMA20·선 근처 + CCI 반등"], ["돌파", "② 돌파", "CCI>100 + 구간 위 종가 + 거래량"], ["전환", "③ 전환", "녹색 전환 + 정배열 + ADX>20"]]
    .map(([k, n, d]) => `<span class="stE ${s.entries.includes(k) ? "on" : ""}" title="${d}">${n}${s.entries.includes(k) ? " ✓" : ""}</span>`).join("");
  const zr = (z, up) => `<tr><td style="color:${up ? "#ff8a8a" : "#7fb2ff"}">${up ? "저항" : "지지"}${(up ? z.lows > z.highs : z.highs > z.lows) ? '<small style="opacity:.7" title="예전 지지·저항이 역할을 바꾼 구간"> 전환</small>' : ""}</td><td><b>${f2(r2(z.price))}</b><div class="rg">${f2(r2(z.lo))}~${f2(r2(z.hi))}</div></td><td>${pc(z.price)}</td>
    <td style="color:#ffca28">${"★".repeat(z.stars)}<span style="opacity:.3">${"★".repeat(5 - z.stars)}</span></td><td>${z.touches}회</td></tr>`;
  const zA = [...s.zones.above].reverse(), zB = s.zones.below, R0 = s.zones.above[0], S0 = s.zones.below[0];
  const zrr = R0 && S0 && px ? (R0.price - px) / (px - S0.price) : null;
  const g = s.gate, ok = v => v == null ? "?" : v ? "○" : "×";
  box.innerHTML = `<div class="stH"><b>내 매매법 판정</b><span class="stT ${s.green ? "g" : "r"}">슈퍼트렌드 ${s.trend} ${s.days}일째</span></div>
    <div class="stL">${s.green ? `선 ${f2(r2(s.line))} · 현재가에서 ATR ${s.distAtr.toFixed(1)}배 아래${s.distAtr > 2.5 ? " (멀어요 · 눌림 기다리기)" : s.distAtr < 1 ? " (가까움)" : " (적당)"}` : `빨강 · <b>매수하지 않아요</b> · 녹색 전환선 ${f2(r2(s.line))}`}</div>
    <div class="stL">게이트 EMA50>200 ${ok(g.ema)} · ADX>20 ${ok(g.adx)}${s.adx ? `(${s.adx.toFixed(0)})` : ""} · 녹색 ${ok(g.st)} &nbsp;|&nbsp; CCI ${s.cci == null ? "—" : s.cci.toFixed(0)}${s.cciPrev != null && s.cci != null ? (s.cci > s.cciPrev ? " ↑" : " ↓") : ""}${s.volRatio ? ` · 거래량 평균의 ${s.volRatio.toFixed(1)}배` : ""}</div>
    <div class="stEs">${ent}</div>
    ${s.entries.length ? `<div class="stL" style="color:#2ee08a"><b>진입 신호 · ${s.entries.join("·")}</b>${P?.st ? ` · 손절 ${f2(r2(P.stop))}, 2R ${f2(r2(P.target2R))}에서 절반` : ""}</div>` : s.wait.map(w => `<div class="stL" style="color:#f5c542">${esc(w)}</div>`).join("")}
    ${zA.length || zB.length ? `<table class="stZ">${zA.map(z => zr(z, true)).join("")}<tr class="now"><td>현재가</td><td><b>${f2(px)}</b></td><td colspan="3"></td></tr>${zB.map(z => zr(z, false)).join("")}</table>` : ""}
    ${s.read ? `<div class="stL"><b>구간 읽기</b> · ${esc(s.read.t)}</div>` : ""}
    ${zrr != null ? `<div class="stL">구간 손익비 (저항까지 % ÷ 지지까지 %) <b style="color:${zrr >= 2 ? "#2ee08a" : "#ff8a8a"}">${zrr.toFixed(1)} : 1</b>${zrr < 2 ? " · 2:1 미만" : ""}</div>` : ""}
    <div class="stL" style="opacity:.65;font-size:11.5px">강도 ★ = 반응 횟수 × 반응한 날 거래량(20일 평균 대비) × 최근일수록 가중${s.zones.volume ? "" : " · 계산 서버가 거래량을 안 줘서 거래량 가중은 빠짐"} · 최근 ${s.zones.bars || "—"}봉 기준</div>`;
}
$("tvOpen").addEventListener("click", () => { const box = $("tvBox"); if (box.classList.contains("on")) { box.classList.remove("on"); box.innerHTML = ""; $("tvOpen").textContent = "트레이딩뷰로 크게 보기"; } else { openTV(); $("tvOpen").textContent = "트레이딩뷰 닫기"; } });
document.addEventListener("aic:render", async () => {
  const F = A.R?.S?.F, T = A.R?.S?.T, ok = !!(F?.ticker); $("tvw").style.display = ok ? "block" : "none";
  if (!ok) return;
  const sym = tvSymbol(F), key = `${sym}|${T?.date || ""}|${A.R?.P?.stop || ""}`;
  if ($("tvw").dataset.key === key) return;
  $("tvw").dataset.key = key; $("tvBox").classList.remove("on"); $("tvBox").innerHTML = "";
  const drawn = T?.series ? await drawNative(T, A.R.P, F) : false;
  if (!drawn) { $("ncBox").style.display = "none"; openTV(); $("tvOpen").textContent = "트레이딩뷰 닫기"; } // 계산 서버가 일봉을 안 주면(구버전) 트레이딩뷰를 바로 펼침
  else $("tvOpen").textContent = "트레이딩뷰로 크게 보기";
});

// ── 종목 최신 뉴스 (분석할 때 펀더멘털 검색과 함께 수집, "다시 찾기"는 Gemini 1회) ─────────────
const kstStr = ms => { const d = new Date(ms + 9 * 3600e3); return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
function renderStockNews() {
  const R = A.R, F = R?.S?.F, box = $("snews");
  if (!F?.ticker && !F?.name) { box.style.display = "none"; return; }
  box.style.display = "block";
  const list = (F.news || []).map(n => typeof n === "string" ? { title: n } : n).filter(n => n.title)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 6);
  const at = R.newsAt || (R.at ? new Date(R.at).getTime() : null);
  const srcs = R.S.newsSources || R.S.sources || [];
  box.innerHTML = `<div class="sh"><b>최신 뉴스</b><small>${at ? `${kstStr(at)} 검색` : ""}</small><button type="button" id="snRe" class="mini">다시 찾기</button></div>
    ${list.length ? list.map(n => `<div class="it"><div class="mt">${n.effect ? `<span class="ef ${n.effect === "호재" ? "up" : n.effect === "악재" ? "dn" : ""}">${esc(n.effect)}</span>` : ""}${esc(n.date || "")}${n.source ? ` · ${esc(n.source)}` : ""}</div>
      <div class="tt">${esc(n.title)}</div>${n.why ? `<div class="wy">${esc(n.why)}</div>` : ""}</div>`).join("") : `<div class="it wy">확인된 최근 뉴스가 없어요. "다시 찾기"를 눌러보세요.</div>`}
    ${srcs.length ? `<details class="evd" style="margin-top:6px"><summary>출처 링크 ${Math.min(srcs.length, 10)}개</summary>${srcs.slice(0, 10).map(x => `<div><a href="${esc(x.uri)}" target="_blank" rel="noopener">${esc(x.title || "링크")}</a></div>`).join("")}</details>` : ""}`;
}
$("snews").addEventListener("click", async e => {
  if (e.target.id !== "snRe" || A.busy) return;
  const R = A.R, F = R?.S?.F; if (!F) return;
  if (!A.cfg.key) { e.target.textContent = "API 키 필요"; return; }
  A.busy = true; e.target.disabled = true; e.target.textContent = "찾는 중…";
  try {
    const r = await A.gemini(`오늘은 ${A.today()}. ${F.name || ""}(${F.ticker || ""}, ${F.market || ""}) 종목의 최신 뉴스를 구글 검색으로 찾아라. 최근 30일 이내, 이 회사와 직접 관련된 기사·공시만(실적, 수주·계약, 신제품, 가이던스, 애널리스트 목표가 변경, 증자·소송·규제 등). 날짜가 확인된 것만, 최신순 최대 6개. 루머·출처 불명은 빼라. 한국어.
설명 없이 JSON 하나만: {"news":[{"date":"YYYY-MM-DD","title":"무슨 일인지(40자)","effect":"호재|악재|중립","why":"주가에 왜 중요한지(35자)","source":"매체명"}]}`, { search: true, label: "종목 뉴스" });
    F.news = r.data.news || []; R.newsAt = Date.now(); R.S.newsSources = (r.sources || []).slice(0, 10);
    A.save(); renderStockNews();
  } catch (err) { e.target.textContent = "실패 · 다시"; e.target.disabled = false; }
  finally { A.busy = false; }
});
document.addEventListener("aic:render", renderStockNews);

// ── 애널리스트 투자의견: 컨센서스, 평균 목표가, 최근 3개월 상향/하향 ─────────────
function renderAnalyst() {
  const R = A.R, F = R?.S?.F, an = F?.analyst, box = $("sanal");
  if (!an || (!an.rating && !num(an.target))) { box.style.display = "none"; return; }
  box.style.display = "block";
  const kr = /KRW|원/.test(F.currency || ""), px = num(F.price), tg = num(an.target), tp = num(an.target_prev);
  const m = v => v == null ? "—" : kr ? Math.round(v).toLocaleString("ko-KR") + "원" : "$" + Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const up = px && tg ? (tg / px - 1) * 100 : null, chg = tg && tp ? (tg / tp - 1) * 100 : null;
  const tr = chg != null ? (chg > 1 ? "상향" : chg < -1 ? "하향" : "유지") : (an.trend || ""); // 숫자가 있으면 AI 말 대신 직접 계산
  const arrow = tr === "상향" ? `<span class="an-up">▲ 목표가 상향</span>` : tr === "하향" ? `<span class="an-dn">▼ 목표가 하향</span>` : tr ? "■ 목표가 유지" : "";
  const rc = (an.recent || []).filter(r => r.firm || r.rating).slice(0, 4);
  box.innerHTML = `<div class="sh"><b>애널리스트 투자의견</b><small>${esc(an.source || "")}</small></div>
    <div style="display:flex;gap:14px;align-items:baseline;flex-wrap:wrap;margin-top:6px">
      <span class="an-big">${esc(an.rating || "—")}</span><span>평균 목표가 <b>${m(tg)}</b>${up != null ? ` <span class="${up >= 0 ? "an-up" : "an-dn"}">(현재가 대비 ${up >= 0 ? "+" : ""}${up.toFixed(1)}%)</span>` : ""}</span>
      ${an.count ? `<small style="opacity:.75">${esc(an.count)}명</small>` : ""}</div>
    ${arrow ? `<div class="wy" style="margin-top:4px">최근 3개월 ${arrow}${tp ? ` · 목표가 ${m(tp)} → ${m(tg)}${chg != null ? ` (${chg >= 0 ? "+" : ""}${chg.toFixed(1)}%)` : ""}` : ""}${an.rating_prev && an.rating_prev !== an.rating ? ` · 의견 ${esc(an.rating_prev)} → ${esc(an.rating)}` : ""}</div>` : ""}
    ${rc.length ? rc.map(r => { const a = num(r.target), b = num(r.target_prev);
      const td = a && b ? (a > b ? ["up", "목표가 ▲"] : a < b ? ["dn", "목표가 ▼"] : ["", "목표가 유지"]) : null; // 목표가 방향은 숫자로 직접
      const ra = String(r.rating_action || r.action || ""), rd = /등급 ?상향|upgrade/i.test(ra) ? "등급 상향" : /등급 ?하향|downgrade/i.test(ra) ? "등급 하향" : /신규|initiat/i.test(ra) ? "신규" : "";
      return `<div class="it"><div class="mt">${td ? `<span class="ef ${td[0]}">${td[1]}</span>` : ""}${rd ? `<span class="ef ${rd === "등급 상향" ? "up" : rd === "등급 하향" ? "dn" : ""}">${rd}</span>` : ""}${esc(r.date || "")} · ${esc(r.firm || "")}</div>
        <div class="wy">${esc(r.rating || "")}${a ? ` · 목표가 ${b ? `${m(b)} → ` : ""}<b class="${td ? "an-" + td[0] : ""}">${m(a)}</b>${b ? ` (${a >= b ? "+" : ""}${((a / b - 1) * 100).toFixed(1)}%)` : ""}` : ""}</div></div>`; }).join("") : ""}
    <div class="wy" style="font-size:11.5px;opacity:.6;margin-top:6px">AI가 검색해 정리한 값이라 틀릴 수 있어요. 중요한 결정 전엔 출처에서 확인하세요.</div>`;
}
document.addEventListener("aic:render", renderAnalyst);
}
