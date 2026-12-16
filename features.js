// 추가 기능: 차트 · 내 포트폴리오 (AI 없이 일봉 데이터로)
{
const A = window.AIC; if (!A) throw new Error("app.js가 먼저 필요해요");
const $ = id => document.getElementById(id);
const { esc, num, clamp, store } = A;
const f2 = v => v == null ? "—" : Number(v).toLocaleString("ko-KR", { maximumFractionDigits: 2 });
const lock = async (btn, fn) => {
  if (A.busy) return;
  A.busy = true; btn.disabled = true;
  try { await fn(); } finally { A.busy = false; btn.disabled = false; }
};
function alertBox(m) { const e = $("err"); e.textContent = m; e.style.display = "block"; }
const errHTML = e => `<div class="rc"><div class="alert" style="margin:0">${esc("오류: " + e.message)}</div></div>`;
// ── 탭 ─────────────────────────────────────────────────
function tab(t) {
  for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("on", b.dataset.t === t);
  for (const k of ["ana", "swing", "pf"]) $("tab-" + k).hidden = k !== t;
  if (t === "pf") { renderPF(); if (!pf.px && holdings().length && !A.busy) lock($("pfGo"), async () => { try { await loadPrices(); $("pfStatus").textContent = ""; } catch (e) {} renderPF(); }); }
  if (t === "swing" && window.AIC_SWING) window.AIC_SWING.show();
}
$("tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) tab(b.dataset.t); });

// 분석 결과가 있을 때만 추가 점검 카드 보이기
// ── 4. 내 포트폴리오 (보유 주수 → 시세로 비중 자동 계산) ──────
const COLORS = ["#e25b4b", "#f0a033", "#6a4fd8", "#3a6fd1", "#2fbf7f", "#e05fa8", "#20a4c4", "#9a7b4f", "#8fb339", "#c0392b"], CASH = "#f5d35b";
const MAXIN = 10, RULE_N = 4;
let pf = store.get("aic-pf2", { items: [], krw: "", usd: "", px: null }), pfView = "now";
pf.items = (pf.items || []).filter(h => String(h.t || "").trim());
if (pf.px && pf.px.v !== 2) pf.px = null; // 예전 AI 검색 시세는 버리고 일봉 종가로 다시
const savePF = () => store.set("aic-pf2", pf);
const chk = () => store.get("aic-pfchk", null);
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
  if (del != null) { pf.items.splice(+del, 1); pf.items = pf.items.filter(h => String(h.t).trim()); savePF(); store.set("aic-pfchk", null); resetForm(); renderPF(); }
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
  savePF(); store.set("aic-pfchk", null); resetForm();
  if (!pf.px?.map?.[keyOf(t)] && !mp) { try { await loadPrices(); } catch (er) { $("pfOut").innerHTML = errHTML(er); } }
  $("pfStatus").textContent = `${t} 저장했어요.`; renderPF();
}));
for (const id of ["pfKRW", "pfUSD"]) $(id).addEventListener("change", () => { pf.krw = $("pfKRW").value.replace(/[^0-9.]/g, ""); pf.usd = $("pfUSD").value.replace(/[^0-9.]/g, ""); savePF(); renderPF(); });
const holdings = () => pf.items.filter(h => String(h.t).trim() && num(h.q) > 0);

// 시세·환율: 계산 서버의 일봉 종가 + market.json 원달러 (AI·API 키 없음)
async function loadPrices() {
  const H = holdings(); if (!H.length) { pf.px = null; return; }
  $("pfStatus").textContent = "보유 종목 시세와 환율을 불러오는 중…";
  const map = {}, miss = [];
  let fx = null; try { fx = num((await A.getMarket())?.usdkrw); } catch (e) {}
  await Promise.all(H.map(async h => {
    try {
      const S = await A.quote(h.t), st = S.T.st, F = S.F;
      map[keyOf(h.t)] = { name: F.name, ticker: F.ticker, currency: F.currency, price: num(F.price), date: S.T.date,
        leveraged: /2x|3x|레버리지|leverag|ultra|bull|bear/i.test(F.name || ""),
        st: st ? { green: st.green, line: st.line, days: st.days, entries: st.entries || [] } : null,
        below200: num(S.T.ema200) && num(F.price) ? num(F.price) < num(S.T.ema200) : null };
    } catch (e) { miss.push(`${h.t} → ${e.message}`); }
  }));
  pf.px = { v: 2, at: Date.now(), fx: fx || pf.px?.fx || 1400, map, miss, log: [] };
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
function signalOf(t) {
  const st = pf.px?.map?.[keyOf(t)]?.st; if (!st) return null;
  return st.green ? ["녹색", "b"] : ["빨강", "s"];
}
function renderPF() {
  pfRowsHTML();
  const C0 = calc(), o = null, H = C0.rows, showSug = false;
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
  const row = r => { const sig = signalOf(r.t);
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
    ${H.length > RULE_N ? `<div class="over">매매규칙 ${RULE_N}종목 초과 · 지금 ${H.length}종목이에요. 보유 종목 점검을 누르면 정리할 종목(슈퍼트렌드 빨강)을 알려줘요.</div>` : ""}
    <div class="pfb2"><div class="donut"><svg viewBox="0 0 100 100"><circle r="42" cx="50" cy="50" fill="none" stroke="#1d232c" stroke-width="14"/>${arcs}</svg>
      <div class="c"><div><small>현금</small><b>${f2(Math.round(val(null, true)))}%</b><small>총 ${won(C0.total)}</small></div></div></div>
      <div class="pl">${H.map(row).join("")}${cashRow}</div></div>
    <div class="tot">평가금액 <b>${won(C0.total - C0.cash)}</b>${C0.cost ? `<span>매수금액 <b>${won(C0.cost)}</b></span><span>평가손익 <b class="pnl ${C0.pnl >= 0 ? "up" : "dn"}">${wonS(C0.pnl)} (${sgn(C0.pnlPct)}${Math.abs(C0.pnlPct).toFixed(1)}%)</b></span>` : ""}${C0.noAvg ? `<span style="color:#9aa4b2">평단 미입력 ${C0.noAvg}종목은 손익 제외</span>` : ""}</div>
    ${C0.missing.length && pf.px?.miss?.length ? `<details style="margin:0 18px 8px;font-size:12px;color:#9aa4b2"><summary style="min-height:32px">시세를 못 찾은 이유 보기</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere;background:#151a22;border-radius:8px;padding:8px;margin-top:4px">${esc((pf.px.miss || []).map(x => "· " + x).join("\n"))}</div></details>` : ""}
    <div style="padding:4px 18px 12px;font-size:12px;color:#9aa4b2">시세 ${esc(new Date(pf.px.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }))} · 환율 ${f2(C0.fx)}원 <button type="button" id="pfRefresh" class="mini" style="min-height:30px">시세 새로고침</button>${C0.missing.length ? ` · <span style="color:#ff6f59">${esc(C0.missing.map(r => r.t).join(", "))} 시세를 못 찾았어요. 종목을 눌러 현재가를 직접 넣거나 티커(예: TSLL)로 바꿔 보세요</span>` : ""}</div>`;
  renderPFOut(chk());
}
$("pfCard").addEventListener("click", e => {
  const b = e.target.closest(".sw button"); if (b) { pfView = b.dataset.v; renderPF(); return; }
  const pi = e.target.closest(".pi[data-i]"); if (pi && +pi.dataset.i >= 0) { startEdit(+pi.dataset.i); $("pfEdit").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  if (e.target.id === "pfRefresh") lock(e.target, async () => { try { await loadPrices(); $("pfStatus").textContent = "시세를 새로 불러왔어요."; } catch (er) { $("pfOut").innerHTML = errHTML(er); } renderPF(); });
});
function renderPFOut(o) {
  if (!o) { if (!$("pfOut").querySelector(".alert")) $("pfOut").innerHTML = ""; return; }
  const col = { "정리": "#ff6f59", "확인 불가": "#9aa4b2", "보유": "#2fbf7f" };
  $("pfOut").innerHTML = `<div class="rc" style="margin-top:14px">
    <h4>보유 종목 점검 · 내 매매 규칙 기준</h4>
    ${(o.warn || []).map(w => `<div class="alert" style="margin:6px 0">${esc(w)}</div>`).join("")}
    <div class="opts">${o.items.map(h => `<div class="opt"${h.sig === "정리" ? ' style="border-color:#ff6f59;background:#fff5f3"' : ""}><b>${esc(h.name)}</b> <span class="tag2" style="background:${col[h.sig] || "#9aa4b2"};color:#fff">${esc(h.sig)}</span>${h.now != null ? ` <small style="color:#5b6b66">비중 ${f2(Math.round(h.now))}%</small>` : ""}
      ${h.notes.map(n => `<div style="font-size:13px;color:#5b6b66;margin-top:2px">· ${esc(n)}</div>`).join("")}</div>`).join("")}</div>
    <p style="font-size:12px;color:#5b6b66;margin:10px 0 0">${esc(new Date(o.at).toLocaleString("ko-KR"))} 기준 · 일봉 종가로 계산한 슈퍼트렌드(ATR10×3.5) · 빨강이면 내 규칙상 정리, 녹색이면 선 아래로 종가 이탈할 때까지 보유${o.regime ? ` · 장 흐름 ${esc(o.regime)}` : ""}</p></div>`;
}
$("pfGo").addEventListener("click", () => lock($("pfGo"), async () => {
  $("pfStatus").textContent = "보유 종목 일봉을 받아 슈퍼트렌드를 계산하는 중…";
  try { await loadPrices(); } catch (e) {}
  const C0 = calc(); if (!C0.rows.length) { $("pfStatus").textContent = ""; return; }
  const cap = num(A.cfg.maxPos) ?? 30;
  let M = null; try { M = await A.getMarket(); } catch (e) {}
  const items = C0.rows.map(r => {
    const p = pf.px?.map?.[keyOf(r.t)], st = p?.st, notes = []; let sig = "보유";
    if (!st) { sig = "확인 불가"; notes.push("일봉 데이터를 못 받았어요 · 종목명을 티커나 6자리 코드로 바꿔 보세요"); }
    else if (!st.green) { sig = "정리"; notes.push(`슈퍼트렌드 빨강 ${st.days}일째 · 내 규칙상 정리 대상 (종가가 ${f2(Math.round(st.line * 100) / 100)} 위로 회복하기 전엔 추가 매수 금지)`); }
    else notes.push(`슈퍼트렌드 녹색 ${st.days}일째 · 손절선 ${f2(Math.round(st.line * 100) / 100)}${r.price ? ` (현재가 대비 ${((st.line / r.price - 1) * 100).toFixed(1)}%)` : ""}`);
    if (p?.below200) notes.push("200일선 아래 · 장기 추세가 꺾임");
    if (r.lev && r.pnlPct != null && r.pnlPct <= -7) { sig = "정리"; notes.push(`레버리지 ETF 손실 ${r.pnlPct.toFixed(1)}% · -7% 손절 규칙`); }
    if (r.now != null && r.now > cap + 0.5) notes.push(`비중 ${Math.round(r.now)}% · 종목당 상한 ${cap}% 초과`);
    return { t: r.t, name: r.name, sig, notes, now: r.now };
  }).sort((a, b) => ({ 정리: 0, "확인 불가": 1, 보유: 2 })[a.sig] - ({ 정리: 0, "확인 불가": 1, 보유: 2 })[b.sig]);
  const warn = [];
  if (C0.rows.length > RULE_N) warn.push(`${C0.rows.length}종목 보유 · 매매규칙 최대 ${RULE_N}종목 초과. 빨강 종목부터 정리하세요.`);
  const o = { at: Date.now(), items, warn, regime: M ? `미국 ${M.regime_us || "-"} · 한국 ${M.regime_kr || "-"}` : null };
  store.set("aic-pfchk", o); renderPF();
  $("pfStatus").textContent = "점검 완료";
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

}
