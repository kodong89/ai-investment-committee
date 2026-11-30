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
              long: { "밸류": 25, "업황": 25, "재무": 25, "추세": 15, "수급": 10 },
              value: { "저평가": 40, "좋은 기업": 40, "안전·추세": 20 } };
const WHY = { swing: "수급 20 · 손익비 20 · 촉매 15 · 모멘텀 15 · 재무 15 · 추세 10 · 변동성 5",
              long: "밸류에이션 25 · 업황 사이클 25 · 재무 25 · 추세 15 · 수급 10",
              value: "저평가 40(업종 안에서 PER·PBR 낮음, PEG) · 좋은 기업 40(ROE·이익률·성장·부채) · 안전·추세 20(하락 중인 종목 제외)" };

// 종목 옆 간단 분류: 세부 업종 → 짧은 이름, 없으면 큰 섹터
const KIND = [
  [/retail|merchandise|백화점|판매업체|유통/i, "유통"], [/household|가정용/i, "생활용품"], [/핸드셋/, "휴대폰 부품"], [/포장/, "포장재"],
  [/semiconductor|반도체/i, "반도체"], [/aerospace|defense|우주항공|국방/i, "방산·우주"], [/조선|shipbuild/i, "조선"],
  [/디스플레이/, "디스플레이"], [/2차전지|battery/i, "2차전지"], [/heavy electrical|electrical comp|전기장비|전기제품/i, "전력기기"],
  [/electric util|independent power|renewable electricity|전기유틸|가스유틸/i, "전력·유틸리티"], [/oil|gas|석유|에너지/i, "에너지"],
  [/biotech|생물공학|생명과학/i, "바이오"], [/pharma|제약/i, "제약"], [/health care equip|health care supplies|건강관리장비|의료/i, "의료기기"],
  [/health care|managed health|life sciences/i, "헬스케어"], [/application software|systems software|소프트웨어/i, "소프트웨어"],
  [/it consulting|data processing|it서비스/i, "IT서비스"], [/interactive media|internet|양방향미디어/i, "인터넷"],
  [/communications equip|통신장비/i, "통신장비"], [/technology hardware|electronic|전자장비|전자제품|컴퓨터/i, "전자부품"],
  [/movies|entertainment|방송|엔터테인먼트/i, "엔터·미디어"], [/게임/, "게임"], [/cosmetic|personal care|화장품|생활용품/i, "화장품"],
  [/food|beverage|soft drink|식품|음료/i, "식음료"], [/restaurant|hotel|leisure|casino|호텔|레저/i, "레저·외식"],
  [/automobile manuf|^자동차$/i, "자동차"], [/auto parts|자동차부품/i, "자동차부품"], [/marine|해운/i, "해운"], [/airline|항공사/i, "항공"],
  [/bank|은행/i, "은행"], [/insurance|보험/i, "보험"], [/brokerage|capital markets|asset management|증권|창업투자/i, "증권·투자"],
  [/payment|transaction|consumer finance|카드|핀테크/i, "결제·핀테크"], [/construction|engineering|건설/i, "건설"],
  [/machinery|기계/i, "기계"], [/steel|metal|mining|철강|비철/i, "철강·소재"], [/chemical|화학/i, "화학"],
  [/apparel|textile|섬유|의류/i, "의류"], [/real estate|reit|부동산/i, "부동산"],
  [/telecom|통신서비스|무선통신/i, "통신"], [/transport|logistics|trucking|railroad|운송|물류/i, "운송·물류"],
];
const SEC = { "Information Technology": "기술주", "Health Care": "헬스케어", "Financials": "금융주", "Consumer Discretionary": "소비재",
  "Consumer Staples": "필수소비재", "Energy": "에너지", "Industrials": "산업재", "Materials": "소재", "Utilities": "유틸리티",
  "Real Estate": "부동산", "Communication Services": "커뮤니케이션" };
const kind = x => {
  for (const s of [x.ind, x.cycle_name, x.sec]) { if (!s) continue; const k = KIND.find(([re]) => re.test(s)); if (k) return k[1]; }
  for (const s of [x.sec, x.cycle_name]) if (SEC[s]) return SEC[s];
  const raw = x.ind || x.cycle_name || ""; return /[가-힣]/.test(raw) ? raw.slice(0, 10) : ""; // 한국 업종명은 그대로, 영어 미분류는 생략
};

async function load(force) {
  if (J && !force) return J;
  const r = await fetch("screener.json?t=" + Math.floor(Date.now() / 6e5));
  if (!r.ok) throw new Error(`결과 파일을 못 불러왔어요 (HTTP ${r.status}). 잠시 뒤 다시 눌러 주세요.`);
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
  if (mode === "value") {
    const v = [f.fpe != null ? `${m === "kr" ? "추정" : "선행"} PER ${f.fpe}` : "", f.per != null ? `PER ${f.per}` : "", f.pbr != null ? `PBR ${f.pbr}` : "",
      f.peg != null ? `PEG ${f.peg}` : "", f.ev_ebitda != null ? `EV/EBITDA ${f.ev_ebitda}` : "", f.div ? `배당 ${f.div}%` : "", x.upside != null ? `목표가 ${sg(x.upside)}` : ""].filter(Boolean);
    lines.splice(0, 0, `<b>저평가</b> ${v.join(" · ") || "—"}${x.vnote ? `<br><small>${esc(x.vnote)}</small>` : ""}`);
    lines.push(`<b>좋은 기업</b> ${[f.roe != null ? `ROE ${f.roe}%` : "", f.opm != null ? `영업이익률 ${f.opm}%` : f.margin != null ? `순이익률 ${f.margin}%` : "", f.debt != null ? `부채비율 ${Math.round(f.debt)}%` : ""].filter(Boolean).join(" · ") || "—"}`);
  } else if (mode === "swing") {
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
  return `<button type="button" class="fc" data-t="${esc(m === "kr" ? x.code : x.ticker)}" data-m="${m}">
    <div class="hd"><span class="rk">${i + 1}</span><span class="nm">${esc(x.name)}${kind(x) ? ` <span class="kd">(${esc(kind(x))})</span>` : ""} <small>${esc(m === "kr" ? x.code : x.ticker)} · ${money(x.price, m)}</small></span><span class="sc">${x.score}<small>점</small></span></div>
    <div class="chips">${chgChips(x, i)}${x.signal ? `<span class="sig">🚀 ${esc(x.state)}</span>` : mode === "swing" ? `<span class="stt">${esc(x.state)}</span>` : x.cycle ? `<span class="stt">업황 ${esc(x.cycle.label)}</span>` : ""}${mode === "long" && x.signal === false && /돌파 중/.test(x.state || "") ? `<span class="stt">${esc(x.state)}</span>` : ""}${warn ? `<span class="wrn">실적 임박</span>` : ""}${chips}</div>
    ${x.chg?.state_prev && stCat(x.chg.state_prev) !== stCat(x.state) ? `<div class="ln chgl">어제 <s>${esc(x.chg.state_prev)}</s> → 오늘 <b>${esc(x.state)}</b></div>` : ""}
    ${lines.map(l => `<div class="ln">${l}</div>`).join("")}
    ${cat ? `<div class="cat">📅 ${esc(cat.catalyst || "")}${cat.risk ? `<br>⚠ ${esc(cat.risk)}` : ""}${cat.date ? ` <small>(${esc(cat.date)})</small>` : ""}</div>` : ""}
  </button>`;
}

// 직전 거래일 대비: NEW, 순위 ▲▼
function chgChips(x, i) {
  const c = x.chg; if (!c) return "";
  if (c.new) return `<span class="new">NEW</span>`;
  const d = (c.rank_prev ?? i + 1) - (i + 1);
  return d > 0 ? `<span class="up">▲${d}</span>` : d < 0 ? `<span class="dn">▼${-d}</span>` : "";
}
const stCat = st => String(st || "").split(" · ")[0].replace(/\s*\(.*$/, ""); // 상태 종류만 비교(퍼센트 변화는 무시)
const md = d => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "";

function render() {
  const m = S.mkt, mode = S.mode, R = J?.markets?.[m];
  if (!R) { $("fOut").innerHTML = ""; return; }
  const L = R[mode] || [], rg = R.regime;
  const warn = rg && rg !== "상승장" ? `<div style="margin-top:6px;color:#8a2412"><b>지금 ${m === "kr" ? "한국" : "미국"} 시장은 ${esc(rg)}이에요.</b> ${mode === "swing" ? "백테스트상 신규 매수는 상승장에서만 유리했어요. 관심 목록으로 두고 지수가 200일선을 회복하면 보세요." : "하락장에선 싼 종목이 더 싸질 수 있어요. 한 번에 사지 말고 나눠서 천천히 모으세요."}</div>` : "";
  const cyc = (R.cycles_top || []).slice(0, 5).map(([k, v]) => `<span class="tag2" style="margin:2px 4px 2px 0">${esc(k)} · ${esc(v.label)} ${v.breadth}%</span>`).join("");
  $("fOut").innerHTML = `<div class="rc" style="margin-top:10px">
      <div><b>${m === "kr" ? "한국" : "미국"} · ${mode === "swing" ? "스윙" : mode === "long" ? "중장기" : "가치주"}</b> · 기준일 ${esc(R.as_of || "—")} 종가</div>
      <div style="font-size:13px;color:#5b6b66">대상 ${R.data_n}종목 → 1차 조건 통과 ${mode === "swing" ? R.swing_pass : mode === "long" ? R.long_pass : R.value_pass} → 상위 ${L.length}</div>
      <div style="font-size:13px;color:#5b6b66">점수 비중: ${WHY[mode]}</div>${warn}
      ${(() => { const sig = L.filter(x => x.signal), nw = L.filter(x => x.chg?.new), out = (R[mode + "_out"] || []).length;
        return `${sig.length ? `<div class="sigline">🚀 오늘 진입 신호: <b>${sig.map(x => esc(x.name)).join(", ")}</b>${sig.some(x => x.chg?.signal_new) ? " (새로 발생)" : ""}</div>` : `<div style="font-size:13px;margin-top:6px">오늘 진입 신호 종목은 없어요. "돌파 대기"인 종목이 20일 고점을 거래량과 함께 넘으면 여기에 떠요.</div>`}
        ${R.prev_as_of && L.some(x => x.chg) ? `<div style="font-size:13px;color:#5b6b66;margin-top:2px">직전 거래일(${md(R.prev_as_of)}) 대비: 새로 ${nw.length} · 빠짐 ${out}</div>` : ""}`; })()}
      ${cyc ? `<h4 style="margin:10px 0 4px">업황 좋은 업종</h4><div>${cyc}</div>` : ""}</div>
    ${L.length ? L.map((x, i) => card(x, i, m, mode)).join("") : `<div class="rc" style="margin-top:8px">조건을 통과한 종목이 없어요. ${mode === "swing" ? "하락장에서는 200일선 위 종목이 거의 없어서 그래요." : ""}</div>`}
    ${L.length ? `<button id="fCat" type="button" class="ghost2">📅 촉매 뉴스 확인 (상위 10개 · API 1회)</button>` : ""}
    <p style="font-size:12px;color:var(--lime);opacity:.75;margin-top:10px">종목을 누르면 위원회 분석으로 넘어가요. 매일 장 마감 후 자동 계산(한국 16:40, 미국 07:30 무렵). 수급의 기관·외국인 순매수는 한국만 있어요(미국은 거래량으로 대신). 목표가·재무는 Yahoo·네이버 자료라 빠지거나 늦을 수 있어요.</p>`;
}

async function show(force) {
  $("fStatus").textContent = "불러오는 중…";
  try { await load(force); $("fStatus").textContent = `갱신 ${new Date(J.updated).toLocaleString("ko-KR")}`; render(); }
  catch (e) { $("fStatus").textContent = ""; $("fOut").innerHTML = `<div class="rc">종목 찾기 오류: ${esc(e.message || e)}<br><small>인터넷 연결을 확인하고 다시 눌러 주세요. 계속 안 되면 이 화면을 캡처해서 알려주세요.</small></div>`; }
}

$("fGo").addEventListener("click", () => { $("fOut").innerHTML = ""; show(true); });
$("fOut").addEventListener("click", async e => {
  if (e.target.closest("#fCat")) { e.stopPropagation(); return catalysts(); }
  const b = e.target.closest(".fc"); if (!b || A.busy) return;
  document.querySelector('#tabs button[data-t="ana"]').click(); window.scrollTo({ top: 0, behavior: "smooth" }); A.convene(b.dataset.t, b.dataset.m);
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
