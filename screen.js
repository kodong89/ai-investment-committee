// 종목 찾기: GitHub Actions가 매일 장 마감 후 계산한 screener.json을 보여줌 (API 사용 없음)
// 촉매 뉴스 확인 버튼만 Gemini 1회 사용
{
const A = window.AIC; if (!A) throw new Error("app.js가 먼저 필요해요");
const $ = id => document.getElementById(id);
const { esc, num, store } = A;
const S = Object.assign({ mkt: "kr", mode: "swing" }, store.get("aic-find", {}));
let J = null, CAT = store.get("aic-findcat", {});

const seg = (id, key) => {
  for (const b of $(id).querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === S[key]);
  $(id).onclick = e => { const b = e.target.closest("button"); if (!b) return; S[key] = b.dataset.v; store.set("aic-find", S); seg(id, key); if (J) render(); };
};
seg("fMkt", "mkt"); seg("fMode", "mode");

const money = (v, m) => v == null ? "—" : m === "kr" ? "₩" + Math.round(v).toLocaleString("ko-KR") : "$" + Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
const sg = (v, u = "%") => v == null ? "—" : (v > 0 ? "+" : "") + v + u;
const MAX = { swing: { "모멘텀": 15, "추세·신고가": 10, "수급": 20, "촉매": 15, "손익비": 20, "변동성": 5, "재무": 15 },
              long: { "밸류": 25, "업황": 25, "재무": 25, "추세": 15, "수급": 10 } };
const WHY = { swing: "수급 20 · 손익비 20 · 촉매 15 · 모멘텀 15 · 재무 15 · 추세 10 · 변동성 5",
              long: "밸류에이션 25 · 업황 사이클 25 · 재무 25 · 추세 15 · 수급 10" };

async function load(force) {
  if (J && !force) return J;
  const r = await fetch("screener.json?t=" + Math.floor(Date.now() / 6e5));
  if (!r.ok) throw new Error("아직 결과가 없어요. 첫 계산이 끝나면(약 10~20분) 다시 눌러 주세요.");
  J = await r.json(); return J;
}

function card(x, i, m, mode) {
  const p = x.parts || {}, f = x.fund || {}, mx = MAX[mode];
  const chips = Object.entries(p).map(([k, v]) => `<span>${esc(k)} ${Math.max(0, Math.round(v))}/${mx[k] ?? ""}</span>`).join("");
  const lines = [];
  lines.push(`ATR ${x.atr_pct}% · 6개월 ${sg(x.r126)} · 지수 대비 ${sg(x.rs63, "%p")} · 고점 ${sg(x.from_high)}`);
  const flow = m === "kr" && x.flow20 != null ? `기관+외국인 20일 순매수 = 거래량의 ${sg(x.flow20)}${x.flow5_pos ? " · 최근 5일 순매수" : ""}` : "";
  const ud = x.ud != null ? `상승일 거래량이 하락일의 ${x.ud}배` : "";
  lines.push(`<b>수급</b> ${[flow, ud, x.rv5 != null && m === "us" ? `최근 5일 거래량 평소의 ${x.rv5}배` : ""].filter(Boolean).join(" · ") || "—"}`);
  if (mode === "swing") {
    lines.push(`<b>촉매</b> ${(x.catalysts || []).map(esc).join(" · ") || "확인된 일정 없음"}`);
    lines.push(`<b>계획</b> 손절 ${money(x.stop, m)} · ${x.blue_sky ? "신고가권(위 저항 없음)" : `목표 ${money(x.target, m)} · 손익비 ${x.rr}`} · EMA20 ${money(x.ema20, m)} 이탈 시 청산`);
  } else {
    const val = m === "kr" ? [f.per != null ? `PER ${f.per}` : "", f.fpe != null ? `추정 PER ${f.fpe}` : "", f.pbr != null ? `PBR ${f.pbr}` : ""] : [f.peg != null ? `PEG ${f.peg}` : "", f.fpe != null ? `선행 PER ${f.fpe}` : "", f.ev_ebitda != null ? `EV/EBITDA ${f.ev_ebitda}` : ""];
    if (x.upside != null) val.push(`목표가 ${sg(x.upside)}`);
    lines.push(`<b>밸류</b> ${val.filter(Boolean).join(" · ") || "—"}`);
    const c = x.cycle;
    lines.push(`<b>업황</b> ${c ? `${esc(x.cycle_name)} <b>${esc(c.label)}</b> · 업종 200일선 위 ${c.breadth}% (40일 전보다 ${sg(c.breadth_chg, "%p")}) · 업종 3개월 ${sg(c.med_r63)}` : "업종 자료 없음"}`);
  }
  lines.push(`<b>재무</b> ${[f.rev_growth != null ? `매출${m === "kr" ? "(올해 추정)" : ""} ${sg(f.rev_growth)}` : "", f.eps_growth != null ? `${m === "kr" ? "영업이익" : "이익"} ${sg(f.eps_growth)}` : "", f.roe != null ? `ROE ${f.roe}%` : "", f.margin != null ? `순이익률 ${f.margin}%` : ""].filter(Boolean).join(" · ") || "—"}`);
  const warn = (x.catalysts || []).some(c => c.includes("⚠"));
  const cat = CAT[`${m}:${x.ticker}`];
  return `<button type="button" class="fc" data-t="${esc(m === "kr" ? x.code : x.ticker)}">
    <div class="hd"><span class="rk">${i + 1}</span><span class="nm">${esc(x.name)} <small>${esc(m === "kr" ? x.code : x.ticker)} · ${money(x.price, m)}</small></span><span class="sc">${x.score}<small>점</small></span></div>
    <div class="chips">${mode === "swing" ? `<span class="stt">${esc(x.state)}</span>` : x.cycle ? `<span class="stt">업황 ${esc(x.cycle.label)}</span>` : ""}${warn ? `<span class="wrn">실적 임박</span>` : ""}${chips}</div>
    ${lines.map(l => `<div class="ln">${l}</div>`).join("")}
    ${cat ? `<div class="cat">📅 ${esc(cat.catalyst || "")}${cat.risk ? `<br>⚠ ${esc(cat.risk)}` : ""}${cat.date ? ` <small>(${esc(cat.date)})</small>` : ""}</div>` : ""}
  </button>`;
}

function render() {
  const m = S.mkt, mode = S.mode, R = J?.markets?.[m];
  if (!R) { $("fOut").innerHTML = ""; return; }
  const L = R[mode] || [], rg = R.regime;
  const warn = rg && rg !== "상승장" ? `<div style="margin-top:6px;color:#8a2412"><b>지금 ${m === "kr" ? "한국" : "미국"} 시장은 ${esc(rg)}이에요.</b> ${mode === "swing" ? "백테스트상 신규 매수는 상승장에서만 유리했어요. 관심 목록으로 두고 지수가 200일선을 회복하면 보세요." : "중장기는 분할 매수로 천천히 접근하세요."}</div>` : "";
  const cyc = (R.cycles_top || []).slice(0, 5).map(([k, v]) => `<span class="tag2" style="margin:2px 4px 2px 0">${esc(k)} · ${esc(v.label)} ${v.breadth}%</span>`).join("");
  $("fOut").innerHTML = `<div class="rc" style="margin-top:10px">
      <div><b>${m === "kr" ? "한국" : "미국"} · ${mode === "swing" ? "스윙" : "중장기"}</b> · 기준일 ${esc(R.as_of || "—")}</div>
      <div style="font-size:13px;color:#5b6b66">대상 ${R.data_n}종목 → 1차 조건 통과 ${mode === "swing" ? R.swing_pass : R.long_pass} → 상위 ${L.length}</div>
      <div style="font-size:13px;color:#5b6b66">점수 비중: ${WHY[mode]}</div>${warn}
      ${cyc ? `<h4 style="margin:10px 0 4px">업황 좋은 업종</h4><div>${cyc}</div>` : ""}</div>
    ${L.length ? L.map((x, i) => card(x, i, m, mode)).join("") : `<div class="rc" style="margin-top:8px">조건을 통과한 종목이 없어요. ${mode === "swing" ? "하락장에서는 200일선 위 종목이 거의 없어서 그래요." : ""}</div>`}
    ${L.length ? `<button id="fCat" type="button" class="ghost2">📅 촉매 뉴스 확인 (상위 10개 · API 1회)</button>` : ""}
    <p style="font-size:12px;color:var(--lime);opacity:.75;margin-top:10px">종목을 누르면 위원회 분석으로 넘어가요. 매일 장 마감 후 자동 계산(한국 16:40, 미국 07:30 무렵). 수급의 기관·외국인 순매수는 한국만 있어요(미국은 거래량으로 대신). 목표가·재무는 Yahoo·네이버 자료라 빠지거나 늦을 수 있어요.</p>`;
}

async function show(force) {
  $("fStatus").textContent = "불러오는 중…";
  try { await load(force); $("fStatus").textContent = `갱신 ${new Date(J.updated).toLocaleString("ko-KR")}`; render(); }
  catch (e) { $("fStatus").textContent = ""; $("fOut").innerHTML = `<div class="rc">${esc(e.message)}</div>`; }
}

$("fGo").addEventListener("click", () => show(true));
$("fOut").addEventListener("click", async e => {
  if (e.target.closest("#fCat")) { e.stopPropagation(); return catalysts(); }
  const b = e.target.closest(".fc"); if (!b || A.busy) return;
  document.querySelector('#tabs button[data-t="ana"]').click(); window.scrollTo({ top: 0, behavior: "smooth" }); A.convene(b.dataset.t);
});

async function catalysts() {
  if (A.busy) return; if (!A.cfg.key) { $("fStatus").textContent = "촉매 확인은 설정에서 Gemini API 키가 필요해요."; return; }
  const m = S.mkt, L = (J?.markets?.[m]?.[S.mode] || []).slice(0, 10); if (!L.length) return;
  A.busy = true; const btn = $("fCat"); if (btn) btn.disabled = true; $("fStatus").textContent = "종목별 촉매·위험 일정을 검색하는 중…";
  try {
    const list = L.map(x => `${x.name}(${m === "kr" ? x.code : x.ticker})`).join(", ");
    const d = (await A.gemini(`오늘은 ${A.today()}. 다음 ${m === "kr" ? "한국" : "미국"} 종목들 각각에 대해 구글 검색으로 앞으로 1~3개월 안의 주가 촉매(실적 발표일, 신제품·수주·정책·임상·지수 편입 등 확정 일정이나 공식 발표)와 주의할 위험(유상증자, 보호예수 해제, 소송, 규제 등)을 찾아라. 공식 발표·공시·주요 언론으로 확인된 것만, 없으면 빈 문자열. 지어내지 말 것. 한국어.
종목: ${list}
설명 없이 JSON 하나만: {"items":[{"ticker":"티커 또는 6자리 코드","catalyst":"촉매 한 줄(40자)","date":"YYYY-MM-DD 또는 빈 문자열","risk":"위험 한 줄(30자, 없으면 빈 문자열)"}]}`, { search: true, label: "촉매 확인" })).data;
    for (const it of d.items || []) {
      const k = String(it.ticker || "").toUpperCase().replace(/\.(KS|KQ)$/, "");
      const x = L.find(x => (m === "kr" ? x.code : x.ticker).toUpperCase() === k); if (x) CAT[`${m}:${x.ticker}`] = it;
    }
    store.set("aic-findcat", CAT); render(); $("fStatus").textContent = `촉매 확인 완료 · ${new Date().toLocaleTimeString("ko-KR")}`;
  } catch (e) { $("fStatus").textContent = "촉매 확인 실패: " + (e.message || e); }
  finally { A.busy = false; }
}

window.AIC_FIND = { show: () => show(false) };
}
