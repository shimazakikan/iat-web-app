(function () {
'use strict';
const $ = (id) => document.getElementById(id);

const DEFAULT_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSco3DGyDlJd5ugHF8ASy2HhWKRD-6HpfQMbn5yyxMs8v-MKYw/viewform?usp=pp_url&entry.2112385461=TITLE&entry.52644205=RT1&entry.1481115456=RT2&entry.309432672=DIFF&entry.2087486707=ACC&entry.1858454762=ORDER&entry.1561693764=PRE';

/* ---------- 共通ユーティリティ ---------- */
function parseWords(text) {
  const seen = new Set(), out = [];
  String(text).split(/[\r\n\t,、]+/).forEach((w) => {
    w = w.trim();
    if (w && !seen.has(w)) { seen.add(w); out.push(w); }
  });
  return out;
}
function b64u(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
async function pipe(bytes, stream) {
  const w = stream.writable.getWriter();
  w.write(bytes); w.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}
async function encodeConfig(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') {
    return 'z' + b64u(await pipe(raw, new CompressionStream('deflate-raw')));
  }
  return 'r' + b64u(raw);
}
async function decodeConfig(str) {
  let bytes = unb64u(str.slice(1));
  if (str[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  else if (str[0] !== 'r') throw new Error('bad format');
  return JSON.parse(new TextDecoder().decode(bytes));
}
function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN; }
function fmt(x, d) { return isFinite(x) ? x.toFixed(d || 0) : '-'; }
function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : ''; }

/* ---------- 起動 ---------- */
const param = new URLSearchParams(location.search).get('d');
if (param) initRunner(param); else initCreator();

/* ================= A. 作成モード ================= */
function initCreator() {
  $('creator').classList.remove('hidden');
  $('f-g').value = DEFAULT_FORM;
  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('f-err'); err.textContent = '';
    const cat = (n, w) => [$(n).value.trim(), parseWords($(w).value)];
    const a = cat('f-an', 'f-aw'), b = cat('f-bn', 'f-bw'), p1 = cat('f-p1n', 'f-p1w'), p2 = cat('f-p2n', 'f-p2w');
    for (const [label, c] of [['対象A', a], ['対象B', b], ['属性1', p1], ['属性2', p2]]) {
      if (!c[0] || c[1].length < 1) { err.textContent = label + 'の名前と単語を入力してください。'; return; }
    }
    const g = $('f-g').value.trim();
    if (g && !safeUrl(g)) { err.textContent = 'GoogleフォームのURLは http(s):// で始めてください。'; return; }
    const q = $('f-q').value.trim(), qc = parseWords($('f-qc').value);
    if (q && qc.length < 2) { err.textContent = 'アンケートの選択肢は2つ以上入力してください（質問なしにするなら質問文を空欄に）。'; return; }
    const cfg = { v: 1, t: $('f-title').value.trim(), a, b, p: [p1, p2] };
    if (q) cfg.q = [q, qc];
    if (g && g !== DEFAULT_FORM) cfg.g = g; // 既定URLはURLに含めず短く保つ
    const url = location.origin + location.pathname + '?d=' + await encodeConfig(cfg);
    $('issued').classList.remove('hidden');
    $('o-url').value = url;
    $('o-open').href = url;
    $('o-info').textContent = 'URLの長さ：' + url.length + '文字';
    const qr = $('qr'); qr.innerHTML = '';
    try {
      if (typeof QRCode === 'undefined') throw new Error('qr lib missing');
      new QRCode(qr, { text: url, width: 280, height: 280, correctLevel: QRCode.CorrectLevel.L });
    } catch (ex) {
      qr.textContent = url.length > 2300
        ? 'URLが長すぎてQRコードにできません。単語数を減らしてください（URLは利用できます）。'
        : 'QRコードを生成できませんでした（ライブラリの読み込みに失敗した可能性があります）。';
    }
    $('issued').scrollIntoView({ behavior: 'smooth' });
  });
  $('o-copy').addEventListener('click', async () => {
    await copyText($('o-url').value);
    $('o-copy').textContent = 'コピーしました ✓';
    setTimeout(() => { $('o-copy').textContent = 'URLをコピー'; }, 1500);
  });
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { /* ignore */ }
  ta.remove();
  return ok;
}

/* ================= B. 実施モード ================= */
async function initRunner(param) {
  $('runner').classList.remove('hidden');
  let cfg;
  try { cfg = await decodeConfig(param); }
  catch (e) {
    showScreen('s-result'); $('s-result').innerHTML = '<h2>URLが正しくありません</h2><p>実験URLを確認してください。</p>';
    return;
  }
  document.title = cfg.t || '簡易IAT';

  // カテゴリ
  const A = { name: cfg.a[0], words: cfg.a[1], kind: 't' };
  const B = { name: cfg.b[0], words: cfg.b[1], kind: 't' };
  const P1 = { name: cfg.p[0][0], words: cfg.p[0][1], kind: 'a' };
  const P2 = { name: cfg.p[1][0], words: cfg.p[1][1], kind: 'a' };

  // カウンターバランス：0 = (A+属性1 / B+属性2) を先に、1 = (B+属性1 / A+属性2) を先に
  const order = Math.random() < 0.5 ? 0 : 1;
  const C1 = { name: A.name + '+' + P1.name + ' / ' + B.name + '+' + P2.name, left: [A, P1], right: [B, P2] };
  const C2 = { name: B.name + '+' + P1.name + ' / ' + A.name + '+' + P2.name, left: [B, P1], right: [A, P2] };
  const first = order === 0 ? C1 : C2, second = order === 0 ? C2 : C1;
  const orderLabel = order === 0 ? 'A先（' + C1.name + ' → ' + C2.name + '）' : 'B先（' + C2.name + ' → ' + C1.name + '）';

  const blocks = [
    { name: '練習1（対象）', n: 8, left: [first.left[0]], right: [first.right[0]], combo: 0,
      desc: '左右に出る対象の単語を、正しい側に分類してください。' },
    { name: '練習2（属性）', n: 8, left: [P1], right: [P2], combo: 0,
      desc: '左右に出る属性の単語を、正しい側に分類してください。' },
    { name: '本番①', n: 20, left: first.left, right: first.right, combo: first === C1 ? 1 : 2, test: true,
      desc: '対象と属性が混ざって出ます。該当する側に分類してください。' },
    { name: '練習3（左右入れ替え）', n: 8, left: [second.left[0]], right: [second.right[0]], combo: 0,
      desc: '対象の左右が入れ替わります。新しい配置に慣れてください。' },
    { name: '本番②', n: 20, left: second.left, right: second.right, combo: second === C1 ? 1 : 2, test: true,
      desc: '対象と属性が混ざって出ます。新しい組み合わせで分類してください。' }
  ];

  const rows = [];
  let survey = '', bi = 0;

  // 事前アンケート
  if (cfg.q && cfg.q[0] && cfg.q[1].length) {
    $('sv-q').textContent = cfg.q[0];
    cfg.q[1].forEach((c) => {
      const b = document.createElement('button');
      b.textContent = c;
      b.addEventListener('click', () => { survey = c; showBlockIntro(); });
      $('sv-choices').appendChild(b);
    });
    showScreen('s-survey');
  } else showBlockIntro();

  function showScreen(id) {
    ['s-survey', 's-intro', 's-trial', 's-result'].forEach((s) => $(s).classList.toggle('hidden', s !== id));
  }
  function labelsEl(cats) {
    const d = document.createElement('div');
    cats.forEach((c, i) => {
      if (i) { const o = document.createElement('span'); o.className = 'lab-or'; o.textContent = 'または'; d.appendChild(o); }
      const s = document.createElement('div');
      s.className = c.kind === 't' ? 'lab-t' : 'lab-a';
      s.textContent = c.name;
      d.appendChild(s);
    });
    return d;
  }
  function fillLabels(el, cats) { el.replaceChildren(...labelsEl(cats).childNodes); }

  function showBlockIntro() {
    const b = blocks[bi];
    $('in-title').textContent = '(' + (bi + 1) + '/5) ' + b.name;
    $('in-desc').textContent = b.desc;
    fillLabels($('in-left'), b.left);
    fillLabels($('in-right'), b.right);
    showScreen('s-intro');
  }
  $('in-start').addEventListener('click', startTrials);

  /* ---- 試行生成 ---- */
  function makeTrials(b) {
    const groups = [];
    b.left.forEach((c) => groups.push({ c, side: 'L' }));
    b.right.forEach((c) => groups.push({ c, side: 'R' }));
    const per = Math.floor(b.n / groups.length);
    let list = [];
    groups.forEach((g) => {
      let pool = [];
      for (let i = 0; i < per; i++) {
        if (!pool.length) pool = shuffle(g.c.words);
        list.push({ word: g.c.words.length ? pool.pop() : '', side: g.side, kind: g.c.kind, cat: g.c.name });
      }
    });
    const ok = (l) => l.every((t, i) => !i || t.word !== l[i - 1].word) &&
      l.every((t, i) => i < 3 || !(t.side === l[i - 1].side && t.side === l[i - 2].side && t.side === l[i - 3].side));
    let best = shuffle(list);
    for (let k = 0; k < 200 && !ok(best); k++) best = shuffle(list);
    return best;
  }

  /* ---- 試行実行 ---- */
  let trials = [], ti = 0, t0 = 0, awaiting = false, firstRT = null, firstOK = true, cur = null, timer = null;

  function startTrials() {
    const b = blocks[bi];
    trials = makeTrials(b); ti = 0;
    fillLabels($('btn-l'), b.left); fillLabels($('btn-r'), b.right);
    $('t-head').textContent = b.name;
    showScreen('s-trial');
    nextTrial();
  }
  function nextTrial() {
    $('t-x').classList.remove('on');
    $('t-stim').textContent = '';
    if (ti >= trials.length) { endBlock(); return; }
    cur = trials[ti];
    timer = setTimeout(() => {
      const el = $('t-stim');
      el.textContent = cur.word;
      el.className = cur.kind;
      fitText(el);
      firstRT = null; firstOK = true;
      requestAnimationFrame(() => { t0 = performance.now(); awaiting = true; });
    }, 300);
  }
  function fitText(el) {
    // 枠に収まるまで文字を縮小。最小サイズでも横に収まらなければ折り返す
    const max = Math.min(72, Math.max(32, window.innerHeight * 0.2)), min = 22;
    const fits = () => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
    el.classList.remove('wrap');
    let size = max;
    el.style.fontSize = size + 'px';
    while (size > min && !fits()) { size -= 2; el.style.fontSize = size + 'px'; }
    if (!fits()) {
      el.classList.add('wrap');
      while (size > 14 && !fits()) { size -= 2; el.style.fontSize = size + 'px'; }
    }
  }
  function respond(side) {
    if (!awaiting) return;
    const rt = performance.now() - t0;
    if (firstRT === null) firstRT = rt;
    if (side === cur.side) {
      awaiting = false;
      rows.push({ block: bi, name: blocks[bi].name, combo: blocks[bi].test ? blocks[bi].combo : 0, test: !!blocks[bi].test,
        n: ti + 1, word: cur.word, cat: cur.cat, ok: firstOK ? 1 : 0, rt: rt, first: firstRT, correctSide: cur.side === 'L' ? '左' : '右' });
      ti++;
      nextTrial();
    } else {
      firstOK = false;
      $('t-x').classList.add('on');
    }
  }
  function endBlock() {
    bi++;
    if (bi < blocks.length) showBlockIntro(); else showResult();
  }
  function press(side) {
    if (!$('s-trial').classList.contains('hidden')) respond(side);
  }
  ['btn-l', 'btn-r'].forEach((id) => {
    $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); press(id === 'btn-l' ? 'L' : 'R'); });
  });
  document.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 'e' || k === 'arrowleft') { press('L'); e.preventDefault(); }
    else if (k === 'i' || k === 'arrowright') { press('R'); e.preventDefault(); }
  });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('dblclick', (e) => e.preventDefault());

  /* ---- 結果 ---- */
  function stats(filter) {
    const r = rows.filter(filter);
    return { rt: mean(r.map((x) => x.rt)), acc: r.length ? mean(r.map((x) => x.ok)) * 100 : NaN };
  }
  function showResult() {
    clearTimeout(timer);
    const s1 = stats((r) => r.combo === 1), s2 = stats((r) => r.combo === 2);
    const effect = s2.rt - s1.rt;
    const per = blocks.map((_, i) => stats((r) => r.block === i));

    $('r-title').textContent = cfg.t || '';
    const tb = $('r-table'); tb.replaceChildren();
    const addRow = (cells, th) => {
      const tr = document.createElement('tr');
      cells.forEach((c) => { const td = document.createElement(th ? 'th' : 'td'); td.textContent = c; tr.appendChild(td); });
      tb.appendChild(tr);
    };
    addRow(['', '平均反応時間', '正答率'], true);
    addRow(['組み合わせ1：' + C1.name, fmt(s1.rt) + ' ms', fmt(s1.acc, 1) + ' %']);
    addRow(['組み合わせ2：' + C2.name, fmt(s2.rt) + ' ms', fmt(s2.acc, 1) + ' %']);
    $('r-effect').textContent = 'IAT効果（組み合わせ2 − 組み合わせ1）：' + fmt(effect) + ' ms';
    $('r-order').textContent = '実施順序：' + orderLabel + ' ／ 正答率は初回回答の正誤、反応時間は正解を押すまでの時間。正の値は組み合わせ1の方が速いことを示します。';

    // 事前入力リンク：プレースホルダーを結果で置換（含まない独自URLはそのまま）
    const tmpl = safeUrl(cfg.g) || DEFAULT_FORM;
    const allTest = stats((r) => r.test);
    const vals = {
      TITLE: cfg.t || '', RT1: fmt(s1.rt), RT2: fmt(s2.rt), DIFF: fmt(effect),
      ACC: fmt(allTest.acc, 1), ORDER: order === 0 ? 'A先' : 'B先', PRE: survey || 'なし'
    };
    const link = tmpl.replace(/=(TITLE|RT1|RT2|DIFF|ACC|ORDER|PRE)(?=&|#|$)/g, (m, k) => '=' + encodeURIComponent(vals[k]));
    $('r-form').href = link;
    $('r-form').classList.remove('hidden');
    showScreen('s-result');

    const header = ['タイトル', '日時', '順序パターン', '事前アンケート',
      ...blocks.map((b) => b.name + ' 平均RT(ms)'), '組み合わせ1 平均RT(ms)', '組み合わせ1 正答率(%)',
      '組み合わせ2 平均RT(ms)', '組み合わせ2 正答率(%)', 'IAT効果(ms)(組2-組1)'];
    const clean = (v) => String(v).replace(/[\t\r\n]+/g, ' ');
    const line = [cfg.t, new Date().toLocaleString('ja-JP'), order === 0 ? 'A先' : 'B先', survey,
      ...per.map((p) => fmt(p.rt, 1)), fmt(s1.rt, 1), fmt(s1.acc, 1), fmt(s2.rt, 1), fmt(s2.acc, 1), fmt(effect, 1)].map(clean);

    $('r-copy').onclick = async () => {
      const text = ($('r-header').checked ? header.map(clean).join('\t') + '\n' : '') + line.join('\t');
      $('r-msg').textContent = (await copyText(text)) ? 'コピーしました。スプレッドシートに貼り付けてください。' : 'コピーに失敗しました。';
    };
    $('r-csv').onclick = () => {
      const esc = (v) => '"' + String(v).replace(/"/g, '""') + '"';
      const head = ['試行番号', 'ブロック名', '提示語', 'カテゴリ', '正誤(初回,1=正解)', '反応時間ms(正解まで)', '初回反応時間ms', '正解側', '順序パターン', '事前アンケート'];
      const lines = [head].concat(rows.map((r) => [r.n, r.name, r.word, r.cat, r.ok, r.rt.toFixed(1), r.first.toFixed(1), r.correctSide, order === 0 ? 'A先' : 'B先', survey]));
      const csv = '\uFEFF' + lines.map((l) => l.map(esc).join(',')).join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const d = new Date(), p = (n) => String(n).padStart(2, '0');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'iat_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }
}
})();
