const $ = id => document.getElementById(id);
const book = $('book'), view = $('view'), flow = $('flow'), pdfBox = $('pdf');
const GAP = 48;
const S = { type: null, key: '', page: 0, total: 0, per: 1, font: 18, pdf: null, job: 0 };

/* Browser storage can be unavailable, so never depend on it */
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const load = k => { try { return localStorage.getItem(k); } catch { return null; } };

/* ---------- Day / night ---------- */
function setMode(m) {
  document.documentElement.dataset.mode = m;
  $('mode').textContent = m === 'night' ? 'Day' : 'Night';
  save('mode', m);
}
setMode(load('mode') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day'));
$('mode').onclick = () => setMode(document.documentElement.dataset.mode === 'night' ? 'day' : 'night');

/* ---------- Opening files ---------- */
async function openFile(file) {
  if (!file) return;
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'doc') return fail('Old .doc files are not supported. Save it as .docx and try again.');
  if (!['pdf', 'epub', 'docx'].includes(ext)) return fail('Please choose a PDF, EPUB or DOCX file.');
  const job = ++S.job;
  say('Opening ' + file.name + '…');
  try {
    const data = await file.arrayBuffer();
    let pdf = null, sections = null;
    if (ext === 'pdf') pdf = await pdfjsLib.getDocument({ data }).promise;
    else if (ext === 'epub') sections = await readEpub(data);
    else {
      const result = await mammoth.convertToHtml({ arrayBuffer: data });
      sections = [clean(new DOMParser().parseFromString(result.value, 'text/html').body)];
    }
    if (job !== S.job) return;   // a newer file was opened meanwhile
    show(file.name, file.name + ':' + file.size, pdf, sections);
  } catch (e) {
    console.error(e);
    if (job === S.job) fail('Could not open this file. It may be damaged or password protected.');
  }
}

/* An EPUB is a zip: container.xml -> package file -> chapters in reading order */
async function readEpub(data) {
  const zip = await JSZip.loadAsync(data);
  const xml = (text, type = 'application/xml') => new DOMParser().parseFromString(text, type);
  const read = path => zip.file(path).async('string');
  const resolve = (base, href) => decodeURIComponent(new URL(href.split('#')[0], 'http://z/' + base).pathname.slice(1));
  const container = xml(await read('META-INF/container.xml'));
  const opfPath = container.getElementsByTagName('rootfile')[0].getAttribute('full-path');
  const opf = xml(await read(opfPath));
  const items = {};
  for (const i of opf.getElementsByTagNameNS('*', 'item')) items[i.getAttribute('id')] = i.getAttribute('href');

  const sections = [];
  for (const ref of opf.getElementsByTagNameNS('*', 'itemref')) {
    const href = items[ref.getAttribute('idref')];
    if (!href) continue;
    const path = resolve(opfPath, href);
    if (!zip.file(path)) continue;
    const doc = xml(await read(path), 'text/html');
    // Pictures live inside the zip, so turn each one into a data: URL
    for (const img of doc.querySelectorAll('img, image')) {
      const src = img.getAttribute('src') || img.getAttribute('xlink:href') || img.getAttribute('href');
      const entry = src && zip.file(resolve(path, src));
      if (!entry) continue;
      const ext = src.split('.').pop().toLowerCase();
      const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
      const plain = doc.createElement('img');
      plain.setAttribute('src', `data:${mime};base64,` + await entry.async('base64'));
      (img.closest('svg') || img).replaceWith(plain);
    }
    sections.push(clean(doc.body));
  }
  return sections;
}

/* Uploaded files are untrusted: keep only safe tags and attributes */
const ALLOWED = new Set('P H1 H2 H3 H4 H5 H6 DIV SPAN EM I STRONG B U S SUP SUB BR HR UL OL LI BLOCKQUOTE PRE CODE TABLE THEAD TBODY TR TD TH IMG A FIGURE FIGCAPTION SECTION ARTICLE ASIDE NAV HEADER FOOTER SMALL DL DT DD'.split(' '));
function clean(source) {
  const out = document.createElement('section');
  (function copy(from, to) {
    for (const node of from.childNodes) {
      if (node.nodeType === 3) to.append(node.textContent);
      if (node.nodeType !== 1) continue;
      const tag = node.tagName.toUpperCase();
      if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(tag)) continue;
      if (!ALLOWED.has(tag)) { copy(node, to); continue; }
      const el = document.createElement(tag);
      for (const name of ['src', 'alt', 'href', 'colspan', 'rowspan']) {
        const value = node.getAttribute(name);
        if (value === null) continue;
        if (name === 'src' && !value.startsWith('data:image/')) continue;
        if (name === 'href' && !/^https?:/i.test(value)) continue;
        el.setAttribute(name, value);
      }
      if (el.hasAttribute('href')) { el.target = '_blank'; el.rel = 'noopener'; }
      copy(node, el);
      to.append(el);
    }
  })(source, out);
  return out;
}

/* ---------- Showing the book ---------- */
function show(name, key, pdf, sections) {
  S.pdf?.destroy();
  S.pdf = pdf;
  S.type = pdf ? 'pdf' : 'flow';
  S.key = 'pos:' + key;
  $('title').textContent = name;
  $('drop').hidden = true;
  book.hidden = false;
  flow.hidden = !!pdf;
  pdfBox.hidden = !pdf;
  pdfBox.replaceChildren();
  flow.replaceChildren(...(sections || []));
  flow.style.transform = '';
  $('smaller').hidden = $('bigger').hidden = !!pdf;

  const select = $('chapters');
  select.replaceChildren();
  (sections || []).forEach((s, i) => {
    const heading = s.querySelector('h1, h2, h3');
    if (heading) select.add(new Option(heading.textContent.trim().slice(0, 60), i));
  });
  select.hidden = select.length < 2;

  layout(Number(load(S.key)) || 0);
  flow.querySelectorAll('img').forEach(img => img.decode().then(() => layout(), () => {}));
}

/* Work out how many pages there are. "where" is 0..1 through the book */
function layout(where = S.total ? S.page / S.total : 0) {
  if (!S.type) return;
  S.per = view.clientWidth > 700 ? 2 : 1;
  book.classList.toggle('two', S.per === 2);
  if (S.type === 'flow') {
    const column = Math.floor((view.clientWidth - GAP * (S.per - 1)) / S.per);
    Object.assign(flow.style, {
      width: column * S.per + GAP * (S.per - 1) + 'px',
      columnWidth: column + 'px', columnGap: GAP + 'px', fontSize: S.font + 'px'
    });
    S.column = column;
    S.total = Math.max(1, Math.round((flow.scrollWidth + GAP) / (column + GAP)));
  } else {
    S.total = S.pdf.numPages;
  }
  go(Math.round(where * S.total), false);
}

function go(page, animate = true) {
  if (!S.type) return;
  page = Math.max(0, Math.min(page, S.total - 1));
  S.page = page - (page % S.per);          // always start on a left-hand page
  if (S.type === 'flow') flow.style.transform = `translateX(${-S.page * (S.column + GAP)}px)`;
  else drawPdf();
  if (animate) {
    view.classList.remove('turn');
    void view.offsetWidth;                 // restart the animation
    view.classList.add('turn');
  }
  const last = Math.min(S.page + S.per, S.total);
  const range = last > S.page + 1 ? `${S.page + 1}–${last}` : S.page + 1;
  $('count').textContent = `Page ${range} of ${S.total}`;
  $('slider').max = S.total - 1;
  $('slider').value = S.page;
  $('slider').disabled = false;
  $('prev').disabled = S.page === 0;
  $('next').disabled = last >= S.total;
  save(S.key, S.page / S.total);
  if (!$('chapters').hidden) syncChapter();
}

/* Only the visible PDF pages are drawn, so large files stay fast */
let drawing = 0;
async function drawPdf() {
  const ticket = ++drawing, pdf = S.pdf;
  const width = (view.clientWidth - GAP * (S.per - 1)) / S.per, height = view.clientHeight;
  const canvases = [];
  for (let n = S.page + 1; n <= Math.min(S.page + S.per, S.total); n++) {
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(width / base.width, height / base.height);
    const ratio = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: scale * ratio });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = viewport.width / ratio + 'px';
    canvas.style.height = viewport.height / ratio + 'px';
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (ticket !== drawing) return;        // the reader already moved on
    canvases.push(canvas);
  }
  pdfBox.style.gap = GAP + 'px';
  pdfBox.replaceChildren(...canvases);
}

/* ---------- Chapters ---------- */
const chapterPage = i => {
  const first = flow.children[i].firstElementChild || flow.children[i];
  const x = first.getClientRects()[0]?.left ?? 0;
  return Math.max(0, Math.floor((x - flow.getBoundingClientRect().left + 1) / (S.column + GAP)));
};
function syncChapter() {
  let current = $('chapters').options[0].value;
  for (const o of $('chapters').options) if (chapterPage(o.value) < S.page + S.per) current = o.value;
  $('chapters').value = current;
}
$('chapters').onchange = e => go(chapterPage(e.target.value));

/* ---------- Controls ---------- */
function say(text) {
  $('msg').textContent = text;
  if (!book.hidden) $('title').textContent = text;
}
function fail(text) { say(text); }

$('file').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
$('next').onclick = () => go(S.page + S.per);
$('prev').onclick = () => go(S.page - S.per);
$('slider').oninput = e => go(Number(e.target.value), false);
$('bigger').onclick = () => { S.font = Math.min(30, S.font + 2); layout(); };
$('smaller').onclick = () => { S.font = Math.max(12, S.font - 2); layout(); };

addEventListener('keydown', e => {
  if (['INPUT', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown') go(S.page + S.per);
  if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(S.page - S.per);
});

let startX = null;
view.addEventListener('pointerdown', e => startX = e.clientX);
view.addEventListener('pointerup', e => {
  if (startX !== null && Math.abs(e.clientX - startX) > 50) go(S.page + (e.clientX < startX ? S.per : -S.per));
  startX = null;
});
view.style.touchAction = 'pan-y';

const main = $('main');
addEventListener('dragover', e => { e.preventDefault(); main.classList.add('over'); });
addEventListener('dragleave', () => main.classList.remove('over'));
addEventListener('drop', e => { e.preventDefault(); main.classList.remove('over'); openFile(e.dataTransfer.files[0]); });

let timer;
addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(layout, 150); });

$('sample').onclick = () => {
  const lines = ['The lamp in the library window stayed on long after closing time.', 'Mira turned the page slowly, afraid the old paper might tear.', 'Outside, the rain kept a steady rhythm against the glass.', 'Somewhere between two shelves, a clock she could not see struck nine.'];
  const sections = ['The Lamp', 'The Map', 'The Door'].map((title, c) => {
    const s = document.createElement('section');
    s.append(Object.assign(document.createElement('h2'), { textContent: `Chapter ${c + 1}: ${title}` }));
    for (let p = 0; p < 14; p++) {
      s.append(Object.assign(document.createElement('p'), { textContent: [0, 1, 2, 3].map(i => lines[(i + p + c) % 4]).join(' ') }));
    }
    return s;
  });
  show('Sample book', 'sample', null, sections);
};
