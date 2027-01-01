/* ------------------------- state & storage ------------------------- */

const QUIZ_LENGTH = 50;
let state = { view: "home", examCode: null, tab: "study", quiz: null, catFilter: "all", quoteIdx: Math.floor(Math.random()*QUOTES.length) };

function loadProgress(code){
  try{ return JSON.parse(localStorage.getItem("credquest_" + code)) || { best: 0, attempts: 0, seenIdx: [] }; }
  catch(e){ return { best: 0, attempts: 0, seenIdx: [] }; }
}
function saveProgress(code, pct){
  const p = loadProgress(code);
  p.attempts += 1;
  if (pct > p.best) p.best = pct;
  localStorage.setItem("credquest_" + code, JSON.stringify(p));
}

/* Picks the next QUIZ_LENGTH questions from the exam's full pool, tracking
   which questions have already been surfaced (per exam, in localStorage) so
   retries circulate through the whole pool before anything repeats. Once the
   pool is exhausted, it wraps back around. */
function hardQuestionCount(exam){
  return exam.questions.filter(q => q.difficulty === "hard").length;
}

function pickQuizQuestions(exam, hardOnly){
  const pool = [];
  exam.questions.forEach((q, i) => { if (!hardOnly || q.difficulty === "hard") pool.push(i); });
  const take = Math.min(QUIZ_LENGTH, pool.length);
  const progress = loadProgress(exam.code);
  const seen = new Set(progress.seenIdx || []);
  if (pool.every(i => seen.has(i))) pool.forEach(i => seen.delete(i));

  const unseenIdx = pool.filter(i => !seen.has(i));
  let batchIdx = shuffle(unseenIdx).slice(0, take);

  if (batchIdx.length < take){
    const excluded = new Set(batchIdx);
    const wrapPool = pool.filter(i => !excluded.has(i));
    batchIdx = batchIdx.concat(shuffle(wrapPool).slice(0, take - batchIdx.length));
  }

  batchIdx.forEach(i => seen.add(i));
  progress.seenIdx = Array.from(seen);
  localStorage.setItem("credquest_" + exam.code, JSON.stringify(progress));

  return shuffle(batchIdx.map(i => exam.questions[i]));
}

/* ------------------------------ render ------------------------------ */

function render(){
  const app = document.getElementById("app");
  if (state.view === "home") app.innerHTML = renderHome();
  else app.innerHTML = renderExam(state.examCode);
  wireEvents();
}

function badgesFor(entry){
  const built = !!EXAMS[entry.code];
  let out = [];
  out.push(built ? `<span class="miniBadge mb-ready">Practice ready</span>` : `<span class="miniBadge mb-soon">Coming soon</span>`);
  if (entry.beta) out.push(`<span class="miniBadge mb-beta">Beta</span>`);
  if (entry.isNew) out.push(`<span class="miniBadge mb-new">New</span>`);
  if (entry.expert) out.push(`<span class="miniBadge mb-expert">Expert</span>`);
  if (RETIRING[entry.code]) out.push(`<span class="miniBadge mb-beta">Retiring</span>`);
  return out.join("");
}

function retirementNotice(code){
  const r = RETIRING[code];
  if (!r) return "";
  const over = new Date() >= new Date(`${r.iso}T00:00:00`);
  const advice = over
    ? `To earn a current certification, look at`
    : `Only keep studying for it if you can take the exam before then. Otherwise, look at`;
  return `
      <div class="retireNotice" role="note"><strong>${code} ${over ? "retired" : "retires"} on ${r.date}.</strong>
        ${advice} its successor, <a href="${r.replacedByUrl}" target="_blank" rel="noopener">${r.replacedBy}: ${r.replacedByName}</a>.</div>`;
}

function renderHome(){
  const exampleCards = EXAMPLE_CODES.map(code => {
    const entry = CATALOG.find(e => e.code === code);
    const exam = EXAMS[code];
    const color = CAT_COLOR[entry.category] || "var(--accent)";
    return `
      <button class="exampleCard" style="--cat-color:${color}" data-goto="${code}">
        <div class="code">${code}</div>
        <div class="cert">${exam ? exam.cert : entry.title}</div>
        <div class="title">${exam ? exam.title : entry.category}</div>
        <span class="catChip" style="--cat-color:${color}">${entry.category.replace(" Platforms","").replace(" Solutions","")}</span>
      </button>
    `;
  }).join("");

  const quote = QUOTES[state.quoteIdx];

  const cats = ["all", ...Array.from(new Set(CATALOG.map(e => e.category)))];
  const filterChips = cats.map(c => `
    <button class="filterChip ${state.catFilter === c ? "active" : ""}" style="--cat-color:${CAT_COLOR[c] || "var(--accent)"}" data-catfilter="${c}">${c === "all" ? "All credentials" : c}</button>
  `).join("");

  const visible = state.catFilter === "all" ? CATALOG : CATALOG.filter(e => e.category === state.catFilter);
  const tierOrder = ["Fundamentals","Role-based","Specialty","Business"];
  const grouped = tierOrder.map(tier => {
    const items = visible.filter(e => e.tier === tier);
    if (!items.length) return "";
    const cards = items.map(e => {
      const color = CAT_COLOR[e.category] || "var(--accent)";
      return `
        <div class="catalogCard" style="--cat-color:${color}" data-goto="${e.code}">
          <div class="row1"><span class="code">${e.code}</span></div>
          <div class="title">${e.title}${e.provider === "GitHub" ? " (GitHub)" : ""}</div>
          <div class="miniBadges">${badgesFor(e)}</div>
        </div>
      `;
    }).join("");
    return `<div class="hint" style="margin:20px 2px 10px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;font-size:.75rem;">${tier}</div><div class="catalogGrid">${cards}</div>`;
  }).join("");

  return `
    <div class="top">
      <div class="brand"><span class="dot"></span> Credential Quest</div>
      <span class="tagline">Free Microsoft certification trainer</span>
    </div>

    <div class="hero">
      <h1>Which certification are you chasing?</h1>
      <p>Search any exam from Microsoft's certification poster — every credential across Cloud &amp; AI Platforms, AI Business Solutions, Security, and GitHub. Get a Learn-grounded skills breakdown plus a practice quiz, free.</p>
      <div class="searchWrap">
        <div class="searchRow">
          <input id="examInput" placeholder="Try AZ-900, or 'security fundamentals'…" autocomplete="off">
          <button class="btn-primary" id="goBtn">Let's go →</button>
        </div>
        <div id="suggestBox"></div>
      </div>
      <div class="err" id="errMsg" style="text-align:center;"></div>
      <div class="hint">Based on Microsoft's official certification poster. Last checked ${LAST_CHECKED}.</div>
    </div>

    <div class="sectionLabel">Popular starting points</div>
    <div class="sectionSub">The six Fundamentals credentials — the classic on-ramp into the Microsoft ecosystem.</div>
    <div class="exampleGrid">${exampleCards}</div>

    <div class="sectionLabel">While you're procrastinating studying</div>
    <div class="quoteCard">
      <span class="mark">“</span>
      <blockquote>${quote}</blockquote>
      <button class="btn-ghost refreshQuote" id="nextQuoteBtn">Another →</button>
    </div>

    <div class="sectionLabel">Browse every credential</div>
    <div class="sectionSub">Straight off Microsoft's official certification poster (aka.ms/CertificationsPoster). Last checked ${LAST_CHECKED}.</div>
    <div class="filterRow">${filterChips}</div>
    ${grouped}

    <div class="disclaimer">
      Skills-measured outlines and resource links are pulled from the official Microsoft Learn study guides. Practice questions are original — not reproductions of real exam questions, which Microsoft never publishes; question pools for practice-ready exams are written from the actual content of each exam's real Microsoft Learn training modules. Questions are AI-generated and have not been 100% human-verified, so occasional errors are possible — use this as a study aid alongside official Microsoft Learn material, not as a guaranteed-accurate source. Each practice run surfaces 50 questions that rotate through the full pool before repeating. Credential names, codes, and categories are drawn directly from Microsoft's official certification poster — this is an independent community study tool, not an official Microsoft product.
    </div>
    <div class="footer">Not affiliated with or endorsed by Microsoft. All trademarks belong to their respective owners.<br>Built by <a href="https://vivian.tiiman.com" target="_blank" rel="noopener">Vivian Voss</a>.</div>
  `;
}

function renderExam(code){
  const exam = EXAMS[code];
  if (!exam) { state.view = "home"; return renderHome(); }
  const progress = loadProgress(code);

  const domainsHtml = exam.domains.map(d => `
    <div class="domainCard">
      <div class="domainHead"><span class="name">${d.name}</span><span class="weight">${d.weight}</span></div>
      <div class="barTrack"><div class="barFill" style="width:${d.mid * 2}%"></div></div>
      <div class="hint" style="margin:-6px 0 10px;"><a href="${d.link}" target="_blank" rel="noopener">🎓 Take the free Microsoft Learn training for this skill →</a></div>
      <ul class="skillList">${d.skills.map(s => `<li>${s}</li>`).join("")}</ul>
    </div>
  `).join("");

  const resourcesHtml = exam.resources.map(r => `<li><a href="${r.url}" target="_blank" rel="noopener">${r.label}</a></li>`).join("");
  const prereqHtml = exam.prereqs.map(p => `<li>${p}</li>`).join("");

  let studyTab = `
    <div class="metaRow">
      <span class="pill">Level: ${exam.level}</span>
      <span class="pill">Pass score: ${exam.passScore}</span>
      ${exam.beta ? '<span class="pill">Beta exam</span>' : ''}
    </div>
    <div class="linkRow">
      <a href="${exam.studyGuideUrl}" target="_blank" rel="noopener">📘 Official study guide</a>
      <a href="${exam.certUrl}" target="_blank" rel="noopener">🎓 Certification page</a>
    </div>
    <div class="sectionLabel">Skills measured</div>
    ${domainsHtml}
    <div class="resBox">
      <h4>Prerequisites</h4>
      <ul>${prereqHtml}</ul>
      <h4>Resources</h4>
      <ul>${resourcesHtml}</ul>
    </div>
  `;

  let quizTab = renderQuiz(exam);

  return `
    <button class="backBtn" id="backBtn">← All credentials</button>
    <div class="examHeader">
      <div class="code">${exam.code}</div>
      <h2>${exam.cert}</h2>
      <div class="hint">${exam.title}</div>
      ${retirementNotice(exam.code)}
      ${progress.attempts > 0 ? `<div class="hint" style="margin-top:6px;">Best score: <strong>${progress.best}%</strong> · ${progress.attempts} attempt${progress.attempts>1?'s':''}</div>` : ''}
    </div>
    <div class="tabs">
      <button class="tab ${state.tab === 'study' ? 'active' : ''}" data-tab="study">📘 Study Guide</button>
      <button class="tab ${state.tab === 'quiz' ? 'active' : ''}" data-tab="quiz">🎮 Practice Quiz</button>
    </div>
    <div id="tabContent">${state.tab === 'study' ? studyTab : quizTab}</div>
  `;
}

/* -------------------------------- quiz ------------------------------- */

function shuffle(arr){
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function startQuiz(exam, hardOnly = false){
  state.quiz = {
    hardOnly,
    order: pickQuizQuestions(exam, hardOnly),
    idx: 0,
    score: 0,
    answered: false,
    selected: null,
    multiSelected: [],
    orderShuffled: null,
    orderPickedIdx: [],
    codePicked: [],
    results: []
  };
}

/* Question text can contain literal markup (SSML, HTML, <placeholders>), so it
   must be escaped or the browser swallows it as real tags. */
function esc(text){
  return String(text).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}

const TYPE_LABEL = { single: "Single choice", multi: "Select all that apply", order: "Put in order", code: "Complete the code" };
const DIFF_LABEL = { easy: "🟢 Quick", medium: "🟡 Medium", hard: "🔴 Scenario" };

function recordAnswer(isCorrect, q){
  const quiz = state.quiz;
  quiz.answered = true;
  const type = q.type || "single";
  const result = { domain: q.domain, type, isCorrect };
  if (type === "code"){
    result.blanks = q.blanks.length;
    result.blanksRight = q.blanks.filter((b, i) => quiz.codePicked[i] === b.correct).length;
  }
  quiz.results.push(result);
  if (isCorrect){ quiz.score += 1; burstConfetti(); }
}

function renderExplain(isCorrect, explain, idx, total){
  return `
    <div class="explainBox">${isCorrect ? "✅ " : "💡 "}${esc(explain)}</div>
    <div class="nextRow"><button class="btn-primary" id="nextBtn">${idx + 1 === total ? "See results" : "Next question →"}</button></div>
  `;
}

function renderSingle(q, quiz){
  const optsHtml = q.options.map((opt, i) => {
    let cls = "opt";
    if (quiz.answered){
      if (i === q.correct) cls += " correct";
      else if (i === quiz.selected) cls += " wrong";
    }
    return `<button class="${cls}" data-opt="${i}" ${quiz.answered ? "disabled" : ""}>${esc(opt)}</button>`;
  }).join("");
  return `
    <div class="options">${optsHtml}</div>
    ${quiz.answered ? renderExplain(quiz.selected === q.correct, q.explain, quiz.idx, quiz.order.length) : ''}
  `;
}

function renderMulti(q, quiz){
  const pickCount = q.correct.length;
  const optsHtml = q.options.map((opt, i) => {
    let cls = "opt";
    const isSelected = quiz.multiSelected.includes(i);
    const isCorrect = q.correct.includes(i);
    if (quiz.answered){
      if (isCorrect) cls += " correct";
      else if (isSelected) cls += " wrong";
    } else if (isSelected){
      cls += " selected";
    }
    const mark = quiz.answered ? "" : (isSelected ? "☑ " : "☐ ");
    return `<button class="${cls}" data-multiopt="${i}" ${quiz.answered ? "disabled" : ""}>${mark}${esc(opt)}</button>`;
  }).join("");
  const isCorrectAnswer = quiz.multiSelected.length === q.correct.length && quiz.multiSelected.every(i => q.correct.includes(i));
  return `
    <div class="hint" style="margin-bottom:10px;">Select ${pickCount}.</div>
    <div class="options">${optsHtml}</div>
    ${quiz.answered
      ? renderExplain(isCorrectAnswer, q.explain, quiz.idx, quiz.order.length)
      : `<div class="nextRow"><button class="btn-primary" id="submitMultiBtn" ${quiz.multiSelected.length === 0 ? "disabled" : ""}>Check answer</button></div>`}
  `;
}

function renderOrder(q, quiz){
  if (!quiz.orderShuffled){ quiz.orderShuffled = shuffle(q.items); quiz.orderPickedIdx = []; }
  const pickedHtml = quiz.orderPickedIdx.map((shuffledIdx, pos) => {
    const item = quiz.orderShuffled[shuffledIdx];
    let cls = "opt orderPicked";
    if (quiz.answered){
      cls += (q.items[pos] === item) ? " correct" : " wrong";
      return `<div class="${cls}"><span class="pill" style="margin-right:8px;">${pos + 1}</span>${esc(item)}</div>`;
    }
    return `<button class="${cls} removable" data-orderpos="${pos}" title="Click to remove"><span class="pill" style="margin-right:8px;">${pos + 1}</span>${esc(item)}<span class="orderRemove" aria-hidden="true">×</span></button>`;
  }).join("");
  const remainingHtml = quiz.orderShuffled.map((item, i) => {
    if (quiz.orderPickedIdx.includes(i)) return "";
    return `<button class="opt" data-orderidx="${i}" ${quiz.answered ? "disabled" : ""}>${esc(item)}</button>`;
  }).join("");
  const allPicked = quiz.orderPickedIdx.length === q.items.length;
  const isCorrectAnswer = allPicked && quiz.orderPickedIdx.every((shuffledIdx, pos) => quiz.orderShuffled[shuffledIdx] === q.items[pos]);
  return `
    <div class="hint" style="margin-bottom:10px;">Click each item, in the order you think is correct. Click a placed item to remove it.</div>
    <div class="orderPickedList">${pickedHtml || '<div class="hint">Nothing picked yet — click an item below to start.</div>'}</div>
    <div class="options">${remainingHtml}</div>
    ${allPicked
      ? (quiz.answered
          ? renderExplain(isCorrectAnswer, q.explain, quiz.idx, quiz.order.length)
          : `<div class="nextRow"><button class="btn-ghost" id="resetOrderBtn">Reset</button><button class="btn-primary" id="submitOrderBtn">Check order</button></div>`)
      : (quiz.orderPickedIdx.length > 0 ? `<div class="nextRow"><button class="btn-ghost" id="resetOrderBtn">Reset</button></div>` : '')}
  `;
}

/* "code" questions: q.code holds {{0}}, {{1}}... and q.blanks[n] is
   { options, correct, why }. Every blank must be right to score. */
function isCodeCorrect(q, quiz){
  return q.blanks.every((b, i) => quiz.codePicked[i] === b.correct);
}

function renderCode(q, quiz){
  const codeHtml = q.code.split(/\{\{(\d+)\}\}/).map((part, i) => {
    if (i % 2 === 0) return esc(part);
    const n = Number(part);
    const blank = q.blanks[n];
    const picked = quiz.codePicked[n];
    const cls = !quiz.answered ? "" : picked === blank.correct ? " correct" : " wrong";
    const opts = blank.options.map((o, j) => `<option value="${j}" ${picked === j ? "selected" : ""}>${esc(o)}</option>`).join("");
    return `<select class="codeBlank${cls}" data-blank="${n}" aria-label="Blank ${n + 1}" ${quiz.answered ? "disabled" : ""}><option value="" ${picked === undefined ? "selected" : ""} disabled>Blank ${n + 1}</option>${opts}</select>`;
  }).join("");
  const ready = q.blanks.every((b, i) => quiz.codePicked[i] !== undefined);
  const whyHtml = quiz.answered ? `<ul class="blankList">${q.blanks.map((b, i) => `
      <li>${quiz.codePicked[i] === b.correct ? "✅" : "❌"} Blank ${i + 1}: <code>${esc(b.options[b.correct])}</code><br>${esc(b.why)}</li>`).join("")}</ul>` : "";
  return `
    <div class="hint" style="margin-bottom:10px;">Choose an option for each blank. All of them must be right to score.</div>
    <pre class="codeBox" tabindex="0" aria-label="Code to complete"><code>${codeHtml}</code></pre>
    ${whyHtml}
    ${quiz.answered
      ? renderExplain(isCodeCorrect(q, quiz), q.explain, quiz.idx, quiz.order.length)
      : `<div class="nextRow"><button class="btn-primary" id="submitCodeBtn" ${ready ? "" : "disabled"}>Check answer</button></div>`}
  `;
}

const RENDER_BODY = { single: renderSingle, multi: renderMulti, order: renderOrder, code: renderCode };

/* Offered only when the hard questions fill a whole quiz, and only before the
   first answer, since switching starts a new quiz. */
function renderLevelSwitch(exam, quiz){
  const hard = hardQuestionCount(exam);
  if (hard < QUIZ_LENGTH || quiz.idx > 0 || quiz.answered) return "";
  const btn = (hardOnly, label) => `<button class="levelBtn" data-hardonly="${hardOnly}" aria-pressed="${quiz.hardOnly === hardOnly}">${label}</button>`;
  return `<div class="levelSwitch" role="group" aria-label="Question level">${btn(false, "All questions")}${btn(true, `🔴 Scenarios only (${hard})`)}</div>`;
}

/* Groups the answers by domain or question type, weakest group first. */
function scoreBy(results, key){
  const groups = new Map();
  results.forEach(r => {
    const g = groups.get(r[key]) || { name: r[key], right: 0, total: 0 };
    g.total += 1;
    if (r.isCorrect) g.right += 1;
    groups.set(r[key], g);
  });
  return [...groups.values()].sort((a, b) => a.right / a.total - b.right / b.total || b.total - a.total);
}

function renderBreakdown(results){
  const section = (title, rows) => `
    <h3>${title}</h3>
    <ul>${rows.map(r => {
      const pct = Math.round((r.right / r.total) * 100);
      return `<li><span>${esc(r.name)}</span><strong>${r.right} of ${r.total} (${pct}%)</strong>
        <div class="progressTrack" aria-hidden="true"><div class="progressFill" style="width:${pct}%"></div></div></li>`;
    }).join("")}</ul>`;
  const types = scoreBy(results, "type").map(r => ({ ...r, name: TYPE_LABEL[r.name] }));
  const code = results.filter(r => r.type === "code");
  const sum = key => code.reduce((n, r) => n + r[key], 0);
  return `<div class="breakdown">
    ${section("By topic, weakest first", scoreBy(results, "domain"))}
    ${types.length > 1 ? section("By question type", types) : ""}
    ${code.length ? `<p>In the code questions, you filled in ${sum("blanksRight")} of ${sum("blanks")} blanks correctly. A question only scores if every blank is right.</p>` : ""}
  </div>`;
}

function renderQuiz(exam){
  if (!state.quiz) startQuiz(exam);
  const quiz = state.quiz;

  if (quiz.idx >= quiz.order.length){
    const pct = Math.round((quiz.score / quiz.order.length) * 100);
    saveProgress(exam.code, pct);
    let msg = pct === 100 ? "Flawless. You're exam-ready. 🏆"
      : pct >= 80 ? "So close — polish the weakest topics below and you're set. 💪"
      : pct >= 50 ? "Solid start. Give the weakest topics another pass. 📘"
      : "Good foundation to build on — revisit the study guide and try again. 🌱";
    return `
      <div class="scoreScreen">
        <div class="hint">You scored</div>
        <div class="big">${pct}%</div>
        <div class="msg">${msg}</div>
        ${renderBreakdown(quiz.results)}
        <div class="actions">
          <button class="btn-primary" id="retryBtn">Retry quiz</button>
          <button class="btn-ghost" id="studyAgainBtn">Back to study guide</button>
        </div>
      </div>
    `;
  }

  const q = quiz.order[quiz.idx];
  const total = quiz.order.length;
  const type = q.type || "single";
  const body = RENDER_BODY[type](q, quiz);

  return `
    ${renderLevelSwitch(exam, quiz)}
    <div class="quizTop">
      <span>Question ${quiz.idx + 1} / ${total}</span>
      <div class="progressTrack"><div class="progressFill" style="width:${(quiz.idx / total) * 100}%"></div></div>
      <span>Score: ${quiz.score}</span>
    </div>
    <div class="domainTag">${q.domain}<span class="typeTag">${TYPE_LABEL[type]}</span>${q.difficulty ? `<span class="typeTag">${DIFF_LABEL[q.difficulty]}</span>` : ''}</div>
    <div class="qText">${esc(q.q)}</div>
    ${body}
  `;
}

function burstConfetti(){
  const colors = ["#00ef98","#00c67d","#ffb84d","#ff5d6c","#eef2f4"];
  const el = document.createElement("div");
  el.className = "confetti";
  for (let i = 0; i < 26; i++){
    const s = document.createElement("span");
    s.style.left = Math.random() * 100 + "vw";
    s.style.background = colors[Math.floor(Math.random()*colors.length)];
    s.style.animationDuration = (1.6 + Math.random()*1.2) + "s";
    s.style.animationDelay = (Math.random()*0.3) + "s";
    el.appendChild(s);
  }
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ------------------------------- events ------------------------------ */

function matchCatalog(query){
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return CATALOG.filter(e => e.code.toLowerCase().includes(q) || e.title.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)).slice(0, 8);
}

/* Each exam gets its own direct URL: /az-104 (defaults to the study guide
   tab), or /az-104#studyguide / /az-104#practice to pick the tab explicitly.
   urlForState() derives that URL from current state; syncUrl() writes it to
   the address bar (pushState for real navigation, replaceState for in-place
   tab switches so tab clicks don't pile up in browser history). */
function urlForState(){
  if (state.view !== "exam" || !state.examCode) return "/";
  const hash = state.tab === "quiz" ? "#practice" : "#studyguide";
  return "/" + state.examCode.toLowerCase() + hash;
}
function syncUrl(replace){
  const url = urlForState();
  if (replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
}

function showNotFound(code){
  const errEl = document.getElementById("errMsg");
  const entry = CATALOG.find(e => e.code === code);
  const retired = RETIRED[code];
  if (errEl){
    if (retired) errEl.textContent = retired.replacedBy
      ? `${code} was retired on ${retired.date}. Its certification is now earned with ${retired.replacedBy}.`
      : `${code} was retired on ${retired.date}, so it's no longer on the certification poster.`;
    else if (entry) errEl.textContent = `${code} — ${entry.title} — is on the poster but not built out yet. Ask to have it added!`;
    else errEl.textContent = `"${code}" isn't on the certification poster. Try a code like AZ-900 or a keyword like "security".`;
  }
}

function goToExam(code, tab){
  code = (code || "").trim().toUpperCase();
  if (!code) return;
  if (EXAMS[code]){
    state.view = "exam"; state.examCode = code; state.tab = tab === "quiz" ? "quiz" : "study"; state.quiz = null;
    render();
    window.scrollTo(0, 0);
    syncUrl(false);
    return;
  }
  state.view = "home";
  render();
  showNotFound(code);
}

/* Reads the current URL (path = exam code, hash = tab) and applies it to
   state. Used on first load and on browser back/forward (popstate) — never
   pushes/replaces the URL itself, it only ever reacts to one. */
function applyRoute(){
  const code = window.location.pathname.replace(/^\/+|\/+$/g, "").toUpperCase();
  if (!code){
    state.view = "home"; state.examCode = null; state.quiz = null;
    render();
    return;
  }
  if (EXAMS[code]){
    const tab = window.location.hash.replace("#", "") === "practice" ? "quiz" : "study";
    state.view = "exam"; state.examCode = code; state.tab = tab; state.quiz = null;
    render();
    return;
  }
  state.view = "home"; state.examCode = null; state.quiz = null;
  render();
  showNotFound(code);
}

function wireEvents(){
  const goBtn = document.getElementById("goBtn");
  const input = document.getElementById("examInput");
  const suggestBox = document.getElementById("suggestBox");

  function renderSuggest(){
    if (!input || !suggestBox) return;
    const matches = matchCatalog(input.value);
    if (!matches.length){ suggestBox.innerHTML = ""; return; }
    suggestBox.innerHTML = `<div class="suggestBox">${matches.map(e => `
      <div class="suggestItem" data-goto="${e.code}">
        <span class="code">${e.code}</span>
        <span class="title">${e.title}</span>
        <span class="tag">${EXAMS[e.code] ? "Ready" : "Soon"}</span>
      </div>
    `).join("")}</div>`;
    suggestBox.querySelectorAll("[data-goto]").forEach(el => {
      el.addEventListener("click", () => {
        suggestBox.innerHTML = "";
        goToExam(el.getAttribute("data-goto"));
      });
    });
  }

  if (input){
    input.addEventListener("input", renderSuggest);
    input.addEventListener("keydown", e => { if (e.key === "Enter") goToExam(input.value); });
    input.addEventListener("focus", renderSuggest);
    document.addEventListener("click", e => {
      if (suggestBox && !suggestBox.contains(e.target) && e.target !== input) suggestBox.innerHTML = "";
    });
  }
  if (goBtn) goBtn.addEventListener("click", () => goToExam(input.value));

  document.querySelectorAll("[data-goto]").forEach(el => {
    el.addEventListener("click", () => goToExam(el.getAttribute("data-goto")));
  });

  document.querySelectorAll("[data-catfilter]").forEach(el => {
    el.addEventListener("click", () => { state.catFilter = el.getAttribute("data-catfilter"); render(); });
  });

  const nextQuoteBtn = document.getElementById("nextQuoteBtn");
  if (nextQuoteBtn) nextQuoteBtn.addEventListener("click", () => {
    let next = Math.floor(Math.random() * QUOTES.length);
    if (QUOTES.length > 1) while (next === state.quoteIdx) next = Math.floor(Math.random() * QUOTES.length);
    state.quoteIdx = next;
    render();
  });

  const backBtn = document.getElementById("backBtn");
  if (backBtn) backBtn.addEventListener("click", () => {
    state.view = "home"; state.examCode = null; state.quiz = null;
    render();
    window.scrollTo(0, 0);
    history.pushState(null, "", "/");
  });

  document.querySelectorAll(".tab").forEach(el => {
    el.addEventListener("click", () => {
      state.tab = el.getAttribute("data-tab");
      render();
      syncUrl(true);
    });
  });

  document.querySelectorAll("[data-opt]").forEach(el => {
    el.addEventListener("click", () => {
      const quiz = state.quiz;
      const i = parseInt(el.getAttribute("data-opt"), 10);
      const q = quiz.order[quiz.idx];
      quiz.selected = i;
      recordAnswer(i === q.correct, q);
      render();
    });
  });

  document.querySelectorAll("[data-multiopt]").forEach(el => {
    el.addEventListener("click", () => {
      const quiz = state.quiz;
      const i = parseInt(el.getAttribute("data-multiopt"), 10);
      const pos = quiz.multiSelected.indexOf(i);
      if (pos === -1) quiz.multiSelected.push(i); else quiz.multiSelected.splice(pos, 1);
      render();
    });
  });

  const submitMultiBtn = document.getElementById("submitMultiBtn");
  if (submitMultiBtn) submitMultiBtn.addEventListener("click", () => {
    const quiz = state.quiz;
    const q = quiz.order[quiz.idx];
    const isCorrect = quiz.multiSelected.length === q.correct.length && quiz.multiSelected.every(i => q.correct.includes(i));
    recordAnswer(isCorrect, q);
    render();
  });

  document.querySelectorAll("[data-orderidx]").forEach(el => {
    el.addEventListener("click", () => {
      const quiz = state.quiz;
      quiz.orderPickedIdx.push(parseInt(el.getAttribute("data-orderidx"), 10));
      render();
    });
  });

  document.querySelectorAll("[data-orderpos]").forEach(el => {
    el.addEventListener("click", () => {
      if (state.quiz.answered) return;
      state.quiz.orderPickedIdx.splice(parseInt(el.getAttribute("data-orderpos"), 10), 1);
      render();
    });
  });

  const resetOrderBtn = document.getElementById("resetOrderBtn");
  if (resetOrderBtn) resetOrderBtn.addEventListener("click", () => {
    state.quiz.orderPickedIdx = [];
    render();
  });

  const submitOrderBtn = document.getElementById("submitOrderBtn");
  if (submitOrderBtn) submitOrderBtn.addEventListener("click", () => {
    const quiz = state.quiz;
    const q = quiz.order[quiz.idx];
    const isCorrect = quiz.orderPickedIdx.every((shuffledIdx, pos) => quiz.orderShuffled[shuffledIdx] === q.items[pos]);
    recordAnswer(isCorrect, q);
    render();
  });

  /* No re-render on change: that would drop keyboard focus and the code box's scroll position. */
  const submitCodeBtn = document.getElementById("submitCodeBtn");
  document.querySelectorAll("[data-blank]").forEach(el => {
    el.addEventListener("change", () => {
      const quiz = state.quiz;
      quiz.codePicked[Number(el.getAttribute("data-blank"))] = Number(el.value);
      submitCodeBtn.disabled = !quiz.order[quiz.idx].blanks.every((b, i) => quiz.codePicked[i] !== undefined);
    });
  });
  if (submitCodeBtn) submitCodeBtn.addEventListener("click", () => {
    const quiz = state.quiz;
    const q = quiz.order[quiz.idx];
    recordAnswer(isCodeCorrect(q, quiz), q);
    render();
  });

  document.querySelectorAll("[data-hardonly]").forEach(el => {
    el.addEventListener("click", () => {
      const hardOnly = el.getAttribute("data-hardonly") === "true";
      if (hardOnly === state.quiz.hardOnly) return;
      startQuiz(EXAMS[state.examCode], hardOnly);
      render();
    });
  });

  const nextBtn = document.getElementById("nextBtn");
  if (nextBtn) nextBtn.addEventListener("click", () => {
    state.quiz.idx += 1;
    state.quiz.answered = false;
    state.quiz.selected = null;
    state.quiz.multiSelected = [];
    state.quiz.orderShuffled = null;
    state.quiz.orderPickedIdx = [];
    state.quiz.codePicked = [];
    render();
  });

  const retryBtn = document.getElementById("retryBtn");
  if (retryBtn) retryBtn.addEventListener("click", () => {
    startQuiz(EXAMS[state.examCode], state.quiz.hardOnly);
    render();
  });
  const studyAgainBtn = document.getElementById("studyAgainBtn");
  if (studyAgainBtn) studyAgainBtn.addEventListener("click", () => {
    state.tab = "study"; state.quiz = null;
    render();
    syncUrl(true);
  });
}

window.addEventListener("popstate", applyRoute);
applyRoute();
