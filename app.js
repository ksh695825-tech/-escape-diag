'use strict';
/* 방탈출형 진단 · 학생 화면
 * 시작 → 방1 → 숫자 → 방2 → 숫자 → 방3 → 숫자 → 최종 계산 → 결과
 * 방을 마칠 때마다 그 방의 응답을 즉시 서버로 보낸다(같은 제출 ID의 행을 갱신).
 * 점수·판정·유형은 학생 화면 어디에도 표시하지 않는다.
 */
const CFG = window.ESCAPE_CONFIG;
const ROOMS = window.ROOMS;
const PROGRESS_KEY = 'escape-diag-progress-v1';
const OUTBOX_KEY = 'escape-diag-outbox-v1';
const DEMO_KEY = 'escape-diag-demo-events-v1';
const MAX_UNCONFIRMED_TRIES = 5;
const STAGES = ['r1', 'r2', 'r3'];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));
const optionsOf = (q) => (q.options === 'SUBJECTS' ? window.SUBJECTS : q.options);
function shuffle(n) {
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------- 설정 점검 ---------- */
const ANSWER = CFG.FORMULA.calc(...CFG.NUMBERS);
const CONFIG_ERRORS = [];
if (!CFG.NUMBERS.every((n) => Number.isInteger(n) && n >= 0 && n <= 9)) CONFIG_ERRORS.push('방 숫자는 0~9 한 자리여야 해요.');
if (!(Number.isInteger(ANSWER) && ANSWER >= 0 && ANSWER <= 99)) CONFIG_ERRORS.push(`최종 정답은 0~99 정수여야 해요. (지금: ${ANSWER})`);
if (CONFIG_ERRORS.length) console.error('[설정 오류]', CONFIG_ERRORS);

/* ---------- 화면 순서 ---------- */
const SCREENS = [{ kind: 'start' }];
ROOMS.forEach((room, r) => {
  room.questions.forEach((_, q) => SCREENS.push({ kind: 'q', r, q }));
  SCREENS.push({ kind: 'num', r });
});
SCREENS.push({ kind: 'final' });
const FINAL_STEP = SCREENS.length - 1;

/* ---------- 상태 ---------- */
function freshState() {
  return {
    sid: '', id: '', idType: 'num', round: CFG.ROUND,
    step: 0,
    phase: 'play', // play | failed(코드 실패, 재도전 대기) | retry
    order: ROOMS.slice(0, 2).map((room) => room.questions.map((q) => shuffle(q.options.length))),
    r1: [null, null, null], r2: [null, null, null],
    me: { block: null, weak: [], like: [], time: null, days: [], materials: [], message: '' },
    sent: {}, // 보낸 단계 (앱 쪽 중복 방지)
    tries: 0,
  };
}
let st = read(PROGRESS_KEY, null);
let gate = null; // 'resume' | 'retry' : 앱을 다시 열었을 때 보여 줄 안내
if (st && st.phase === 'failed') gate = 'retry';
else if (st && st.step > 0) gate = 'resume';
else st = freshState();
let result = null; // 'success' | 'fail' | 'revealed'
let msg = '';
const saveProgress = () => write(PROGRESS_KEY, st);

/* ---------- 점수·판정 (코드 안에서만) ---------- */
const roomScore = (r) => {
  const picks = st[r === 0 ? 'r1' : 'r2'];
  return picks.every((i) => i != null) ? picks.reduce((s, i, q) => s + ROOMS[r].questions[q].options[i].score, 0) : null;
};
const choiceText = (r, q) => {
  const o = ROOMS[r].questions[q].options[st[r === 0 ? 'r1' : 'r2'][q]];
  return `${o.t} (${o.score})`; // 점수 표시는 시트에만 저장
};
function judgeNow() {
  const P = st.sent.r1 ? roomScore(0) : null;
  const M = st.sent.r2 ? roomScore(1) : null;
  const block = st.sent.r3 ? ROOMS[2].questions[0].options[st.me.block] : null;
  return window.judge(P, M, block, CFG.THRESHOLD);
}

/* ---------- 전송: 단계별 이벤트 → 보관함 → 순서대로 전송 ---------- */
const STAGE_SEQ = { start: 0, r1: 1, r2: 2, r3: 3, final: 4, retry: 5 };
function stageData(stage, extra) {
  if (stage === 'r1') return { P: roomScore(0), choices: [0, 1, 2].map((q) => choiceText(0, q)) };
  if (stage === 'r2') return { M: roomScore(1), choices: [0, 1, 2].map((q) => choiceText(1, q)) };
  if (stage === 'r3') {
    const me = st.me;
    return {
      block: ROOMS[2].questions[0].options[me.block].t,
      weak: me.weak.join(', '), like: me.like.join(', '),
      time: ROOMS[2].questions[3].options[me.time].t,
      days: me.days.join(', '), materials: me.materials.join(', '),
      message: me.message.trim(),
    };
  }
  return extra || {};
}
function emit(stage, extra) {
  if (stage !== 'ping') {
    if (st.sent[stage]) return; // 같은 단계는 한 번만
    st.sent[stage] = true;
    saveProgress();
  }
  const box = read(OUTBOX_KEY, []);
  box.push({
    eid: uuid(), tries: 0,
    body: {
      key: CFG.SHARED_KEY, sid: st.sid, stage, seq: STAGE_SEQ[stage] ?? -1,
      id: st.idType === 'alias' ? `(별칭) ${st.id}` : st.id, round: st.round,
      data: stageData(stage, extra),
      judge: stage === 'start' || stage === 'ping' ? null : judgeNow(),
    },
  });
  write(OUTBOX_KEY, box);
  flushOutbox();
}

/* 결과: 'ok' 서버 확인 / 'unconfirmed' 서버에 닿았지만 확인 못 함·거절 / 'offline' 네트워크 실패 */
async function send(body) {
  if (!CFG.APPS_SCRIPT_URL) {
    const demo = read(DEMO_KEY, []);
    demo.push(body);
    write(DEMO_KEY, demo);
    console.info('[시연 모드] 시트 대신 이 기기에 저장:', body.stage, body);
    return 'ok';
  }
  const payload = JSON.stringify(body);
  try {
    const res = await fetch(CFG.APPS_SCRIPT_URL, { method: 'POST', body: payload }); // text/plain 단순 요청
    const data = await res.json();
    if (!data.ok) console.warn('서버가 기록을 거절했어요:', data.error);
    return data.ok ? 'ok' : 'unconfirmed';
  } catch {
    try {
      await fetch(CFG.APPS_SCRIPT_URL, { method: 'POST', mode: 'no-cors', body: payload });
      return 'unconfirmed'; // 같은 단계 재전송은 서버가 무시
    } catch { return 'offline'; }
  }
}
let flushing = null;
async function flushOutbox() {
  if (flushing) { await flushing; }
  flushing = (async () => {
    const box = read(OUTBOX_KEY, []);
    const done = new Set();
    const keep = new Map();
    for (const item of box) {
      const r = await send(item.body);
      done.add(item.eid);
      if (r === 'ok') continue;
      if (r === 'unconfirmed') item.tries += 1;
      if (item.tries < MAX_UNCONFIRMED_TRIES) keep.set(item.eid, item);
      if (r === 'offline') { // 순서를 지키기 위해 나머지는 다음에
        box.slice(box.indexOf(item) + 1).forEach((x) => { done.add(x.eid); keep.set(x.eid, x); });
        break;
      }
    }
    const added = read(OUTBOX_KEY, []).filter((it) => !done.has(it.eid)); // 보내는 동안 새로 들어온 것
    write(OUTBOX_KEY, [...keep.values(), ...added]);
  })();
  try { await flushing; } finally { flushing = null; }
}

/* ---------- 렌더 ---------- */
function render() {
  const sc = SCREENS[st.step];
  const app = $('#app');
  let html;
  if (result) { document.body.dataset.theme = result === 'fail' ? 'fail' : 'success'; html = viewResult(); }
  else if (gate === 'resume') { document.body.dataset.theme = 'start'; html = viewResume(); }
  else if (gate === 'retry') { document.body.dataset.theme = 'start'; html = viewRetryGate(); }
  else {
    document.body.dataset.theme = sc.kind === 'q' || sc.kind === 'num' ? ROOMS[sc.r].theme : sc.kind;
    html = { start: viewStart, q: viewQuestion, num: viewNumber, final: viewFinal }[sc.kind](sc);
  }
  app.innerHTML = html + numberNote();
  const focus = app.querySelector('[autofocus]');
  if (focus) focus.focus();
}
function numberNote() {
  if (!CFG.NUMBER_NOTE || result || gate) return '';
  const got = STAGES.filter((s) => st.sent[s]).length;
  if (!got) return '';
  return `<div class="note-bar">📝 내 숫자 노트 ${CFG.NUMBERS.map((n, i) => `<span>방 ${i + 1} <b>${i < got ? n : '?'}</b></span>`).join('')}</div>`;
}
function progressBar(r, q) {
  const room = ROOMS[r];
  return `<div class="progress">
    <span class="room-pill">방 ${r + 1}/3 · ${room.name}</span>
    <span class="dots">${room.questions.map((_, i) => `<i class="${i < q ? 'done' : i === q ? 'now' : ''}"></i>`).join('')}</span>
  </div>`;
}
function viewStart() {
  return `<section class="card center">
    ${CONFIG_ERRORS.length ? `<p class="cfg-err">설정 확인 필요: ${esc(CONFIG_ERRORS.join(' '))}</p>` : ''}
    <div class="door" aria-hidden="true"><span>🚪</span></div>
    <h1>방과 후 교실 탈출</h1>
    <p class="lead">방과 후 교실에 갇혔어요!<br>방마다 숫자를 얻고, 마지막에 그 숫자로 문을 열어요.</p>
    <p class="notice">정답은 없어요. 편하게 골라 주세요.<br>15분이면 끝나요.</p>
    ${st.idType === 'num' ? `
    <label class="id-field">학번
      <input id="sid" inputmode="numeric" maxlength="10" autocomplete="off" placeholder="예: 10305" value="${esc(st.id)}" autofocus>
      <small>이름이나 연락처는 적지 마세요.</small>
    </label>
    <button class="btn ghost small" data-act="idtype" data-v="alias">학번이 없어요 → 별칭으로 할게요</button>` : `
    <label class="id-field">별칭
      <input id="sid" maxlength="20" autocomplete="off" placeholder="선생님이 알아볼 수 있는 별칭" value="${esc(st.id)}" autofocus>
      <small>학번이 없을 때만 써요. 친구와 겹칠 수 있으니 선생님께 별칭을 꼭 알려 줘요. 이름·연락처는 안 돼요.</small>
    </label>
    <button class="btn ghost small" data-act="idtype" data-v="num">← 학번으로 할게요</button>`}
    <p class="err" id="err" role="alert"></p>
    <button class="btn primary wide big" data-act="start">시작하기 →</button>
    ${CFG.APPS_SCRIPT_URL ? '' : '<p class="demo">시연 모드 · 결과는 이 기기에만 저장돼요</p>'}
  </section>`;
}
function viewResume() {
  return `<section class="card center">
    <div class="door" aria-hidden="true"><span>🔑</span></div>
    <h1>풀던 방탈출이 있어요</h1>
    <p class="muted">${esc(st.id)} 님이 풀던 기록이에요. 이어서 풀까요?</p>
    <div class="col-btns">
      <button class="btn primary big" data-act="resume">이어서 풀기</button>
      <button class="btn ghost" data-act="newStudent">다른 학생이에요 · 새로 시작</button>
    </div>
  </section>`;
}
function viewRetryGate() {
  return `<section class="card center">
    <div class="door" aria-hidden="true"><span>🔁</span></div>
    <h1>다시 도전해 볼까요?</h1>
    <p class="muted">${esc(st.id)} 님, 지난번엔 아쉽게 문을 열지 못했어요.<br>한 번 더 도전할 수 있어요.</p>
    <div class="col-btns">
      <button class="btn primary big" data-act="retry">재도전하기</button>
      <button class="btn ghost" data-act="newStudent">다른 학생이에요 · 새로 시작</button>
    </div>
  </section>`;
}
function viewQuestion({ r, q }) {
  const room = ROOMS[r];
  const qq = room.questions[q];
  let body;
  if (r < 2) {
    const sel = st[r === 0 ? 'r1' : 'r2'][q];
    body = `<div class="opts">${st.order[r][q].map((i, k) => `
      <button class="opt ${sel === i ? 'on' : ''}" data-act="pick" data-v="${i}" aria-pressed="${sel === i}">
        <span class="opt-key">${'ABC'[k]}</span><span>${esc(qq.options[i].t)}</span></button>`).join('')}</div>`;
  } else if (qq.type === 'text') {
    body = `<textarea id="msg" rows="5" maxlength="500" placeholder="자유롭게 적어 주세요" autofocus>${esc(st.me.message)}</textarea>`;
  } else {
    const val = st.me[qq.key];
    const opts = optionsOf(qq);
    const isOn = (i) => (qq.type === 'single' ? val === i : val.includes(opts[i].t));
    body = `<div class="opts ${opts.length > 5 ? 'grid' : ''}">${opts.map((o, i) => `
      <button class="opt ${isOn(i) ? 'on' : ''} ${qq.type === 'multi' ? 'check' : ''}" data-act="${qq.type === 'single' ? 'pick' : 'toggle'}" data-v="${i}" aria-pressed="${isOn(i)}">
        <span class="opt-key">${qq.type === 'multi' ? (isOn(i) ? '✓' : '') : ''}</span><span>${esc(o.t)}</span></button>`).join('')}</div>`;
  }
  const last = q === room.questions.length - 1;
  return `${progressBar(r, q)}
  <section class="card">
    ${q === 0 ? `<div class="room-intro"><span>${room.emoji}</span>${esc(room.intro)}</div>` : ''}
    <div class="q-no">Q${q + 1}</div>
    <h2 class="q-title">${esc(qq.title)}</h2>
    ${qq.sub ? `<p class="q-sub">${esc(qq.sub)}</p>` : ''}
    ${body}
    <p class="err" id="err" role="alert"></p>
    <div class="nav">
      <button class="btn ghost" data-act="back" ${q === 0 ? 'disabled' : ''}>← 이전</button>
      <button class="btn primary" data-act="next" ${canNext() ? '' : 'disabled'}>${last ? '방 나가기 🔓' : '다음 →'}</button>
    </div>
  </section>`;
}
function viewNumber({ r }) {
  return `${progressBar(r, ROOMS[r].questions.length)}
  <section class="card center">
    <p class="muted">${ROOMS[r].emoji} ${esc(ROOMS[r].name)} 탈출!</p>
    <h2>숫자를 얻었어요</h2>
    <div class="hint-num">${CFG.NUMBERS[r]}</div>
    <p class="lead">이 숫자를 기억해 두세요. 마지막에 써요.</p>
    <button class="btn primary wide big" data-act="next">${r < 2 ? `방 ${r + 2}로 가기 →` : '마지막 문으로 →'}</button>
  </section>`;
}
function viewFinal() {
  const retry = st.phase === 'retry';
  const left = retry ? 1 : CFG.MAX_TRIES - st.tries;
  return `<section class="card center">
    <div class="door locked" aria-hidden="true"><span>🔒</span></div>
    <h2>${retry ? '재도전! 마지막 문' : '마지막 문'}</h2>
    <p class="formula"><b>${esc(CFG.FORMULA.label)}</b>을 계산한 값을 적으면 탈출해요.</p>
    <p class="muted">계산기를 써도 돼요.</p>
    <input id="answer" class="answer" inputmode="numeric" maxlength="2" autocomplete="off" placeholder="?" aria-label="계산한 값" autofocus>
    <p class="err" id="err" role="alert">${esc(msg)}</p>
    <button class="btn primary wide big" data-act="answer">탈출하기</button>
    <p class="muted small">남은 기회 ${left}번</p>
  </section>`;
}
function viewResult() {
  if (result === 'fail') {
    return `<section class="card center">
      <div class="door" aria-hidden="true"><span>🔒</span></div>
      <h1>이번엔 탈출하지 못했어요.</h1>
      <p class="lead">선생님이 내일 다시 도전할 수 있게 알려 줄게요.</p>
    </section>`;
  }
  const confetti = Array.from({ length: 18 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(i % 6) * 0.25}s;--c:${['#16a34a', '#f59e0b', '#8b5cf6', '#0ea5e9', '#ef4444'][i % 5]}"></i>`).join('');
  return `<section class="card center escaped">
    <div class="confetti" aria-hidden="true">${confetti}</div>
    ${result === 'revealed' ? `<p class="reveal">정답은 <b>${ANSWER}</b>이었어요. 선생님이 문을 열어 줄게요!</p>` : ''}
    <div class="door open" aria-hidden="true"><span>🚪</span><em>✨</em></div>
    <div class="badge">탈출 성공!</div>
    <h2>수고했어요.</h2>
    <p class="lead">다음 시간에 선생님이 안내해 줄게요.</p>
  </section>`;
}

/* ---------- 이동 ---------- */
function canNext() {
  const sc = SCREENS[st.step];
  if (sc.kind !== 'q') return true;
  if (sc.r < 2) return st[sc.r === 0 ? 'r1' : 'r2'][sc.q] != null;
  const qq = ROOMS[2].questions[sc.q];
  const v = st.me[qq.key];
  if (qq.type === 'text') return true;
  if (qq.type === 'single') return v != null;
  return v.length > 0;
}
function go(step) { st.step = step; msg = ''; saveProgress(); render(); window.scrollTo(0, 0); }
function finish(kind) {
  result = kind;
  if (kind === 'fail') { st.phase = 'failed'; saveProgress(); } // 같은 기기에서 재도전할 수 있게 보관
  else localStorage.removeItem(PROGRESS_KEY);
  render();
}

const actions = {
  idtype(v) { st.idType = v; st.id = ''; render(); },
  start() {
    const id = $('#sid').value.trim();
    if (st.idType === 'num' && !/^\d{3,10}$/.test(id)) { $('#err').textContent = '학번을 숫자로 적어 주세요. 학번이 없으면 아래에서 별칭을 골라 주세요.'; return; }
    if (st.idType === 'alias' && !id) { $('#err').textContent = '별칭을 적어 주세요.'; return; }
    st.id = id;
    st.sid = uuid();
    st.round = CFG.ROUND;
    emit('start'); // 시작하자마자 시트에 행을 만든다
    go(1);
  },
  resume() { gate = null; emit('ping'); render(); },
  retry() { gate = null; st.phase = 'retry'; st.step = FINAL_STEP; msg = ''; saveProgress(); emit('ping'); render(); },
  newStudent() {
    if (!confirm('지금 기기에 남은 기록에서 빠져나와 새로 시작할까요? (이미 보낸 응답은 선생님께 남아 있어요)')) return;
    st = freshState(); gate = null; localStorage.removeItem(PROGRESS_KEY); render();
  },
  pick(v) {
    const sc = SCREENS[st.step];
    if (sc.r < 2) st[sc.r === 0 ? 'r1' : 'r2'][sc.q] = +v;
    else st.me[ROOMS[2].questions[sc.q].key] = +v;
    saveProgress(); render();
  },
  toggle(v) {
    const qq = ROOMS[2].questions[SCREENS[st.step].q];
    const t = optionsOf(qq)[+v].t;
    let arr = st.me[qq.key];
    if (arr.includes(t)) arr = arr.filter((x) => x !== t);
    else if (qq.exclusive === t) arr = [t];
    else {
      arr = arr.filter((x) => x !== qq.exclusive);
      if (qq.max && arr.length >= qq.max) { render(); $('#err').textContent = `최대 ${qq.max}개까지 고를 수 있어요.`; return; }
      arr = [...arr, t];
    }
    st.me[qq.key] = arr; saveProgress(); render();
  },
  next() {
    if (!canNext()) return;
    const sc = SCREENS[st.step];
    if (sc.kind === 'q' && sc.q === ROOMS[sc.r].questions.length - 1) emit(STAGES[sc.r]); // 방을 마치면 즉시 전송
    go(st.step + 1);
  },
  back() {
    const sc = SCREENS[st.step];
    if (sc.kind === 'q' && sc.q > 0) go(st.step - 1); // 같은 방 안에서만 (마친 방은 이미 저장됨)
  },
  answer() {
    const raw = $('#answer').value.trim();
    if (!/^\d{1,2}$/.test(raw)) { $('#err').textContent = '숫자를 적어 주세요.'; return; }
    const ok = +raw === ANSWER;
    st.tries += 1;
    if (st.phase === 'retry') {
      emit('retry', { tries: st.tries, retry: ok ? '예(직접 정답)' : '예(정답 공개)' });
      finish(ok ? 'success' : 'revealed');
      return;
    }
    if (ok) { emit('final', { tries: st.tries, result: 'success' }); finish('success'); return; }
    if (st.tries < CFG.MAX_TRIES) {
      msg = `아깝다! 다시 계산해 보세요. (기회 ${CFG.MAX_TRIES - st.tries}번 남았어요)`;
      saveProgress(); render();
      return;
    }
    emit('final', { tries: st.tries, result: 'fail' });
    finish('fail');
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled && actions[el.dataset.act]) actions[el.dataset.act](el.dataset.v);
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'msg') { st.me.message = e.target.value; saveProgress(); }
  if (e.target.id === 'answer') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  if (e.target.id === 'sid') actions.start();
  if (e.target.id === 'answer') actions.answer();
});

render();
flushOutbox(); // 지난번에 못 보낸 것 자동 재전송
window.addEventListener('online', flushOutbox);
