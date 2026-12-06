'use strict';

const cats = [
  ['home', 'Trang chủ', '⌂'],
  ['lectures', 'Bài giảng chuyên môn', '▤'],
  ['trials', 'Landmark Trials', '◈'],
  ['guidelines', 'Clinical Guidelines', '▣'],
  ['protocols', 'Clinical Protocols', '☷'],
  ['calculators', 'Calculators', '⊞'],
  ['other', 'Khác', '⋯']
];

const VALID_CATEGORIES = cats.filter(c => c[0] !== 'home').map(c => c[0]);
const VALID_FORMATS = ['PDF', 'Word', 'PowerPoint', 'Excel', 'Markdown', 'Link'];
const EXT_MAP = {
  pdf: 'PDF',
  doc: 'Word',
  docx: 'Word',
  ppt: 'PowerPoint',
  pptx: 'PowerPoint',
  xls: 'Excel',
  xlsx: 'Excel',
  md: 'Markdown'
};
const DRAFT_KEY = 'oncology-admin-draft-v1';

const $ = s => document.querySelector(s);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

let docs = [];
let originalDocs = [];
let baseSignature = '';
let ready = false;
let page = 'home';
let repository = '';
let adminMode = false;
let editingId = null;
let activeTab = 'list';
const temporary = new Map();
const deletedStack = [];

const normalize = s => String(s ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/gi, 'd')
  .toLowerCase();

const todayStr = () => new Date().toISOString().slice(0, 10);
const clone = v => JSON.parse(JSON.stringify(v));
const catLabel = id => cats.find(x => x[0] === id)?.[1] || id;

function safeURL(s) {
  if (!s) return '';
  try {
    const u = new URL(s, location.href);
    return ['http:', 'https:', 'blob:'].includes(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

function isSafeLocalPath(s) {
  if (!s || s.includes('..') || s.startsWith('/') || s.startsWith('\\') || s.includes(':')) return false;
  return /^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/.test(s);
}

function validateUrlInput(raw) {
  const val = String(raw || '').trim();
  if (!val) return { ok: true, value: '' };
  if (/^https:\/\//i.test(val)) {
    try {
      const u = new URL(val);
      return u.protocol === 'https:' ? { ok: true, value: u.href } : { ok: false, error: 'Chỉ chấp nhận liên kết HTTPS hợp lệ.' };
    } catch {
      return { ok: false, error: 'Liên kết HTTPS không đúng định dạng.' };
    }
  }
  if (isSafeLocalPath(val)) return { ok: true, value: val };
  return { ok: false, error: 'Chỉ chấp nhận liên kết HTTPS (https://…) hoặc đường dẫn nội bộ hợp lệ (documents/…, articles/…).' };
}

function drivePreview(s) {
  try {
    const u = new URL(s);
    if (u.hostname === 'drive.google.com') {
      const id = u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] || u.searchParams.get('id');
      if (id && /^[\w-]+$/.test(id)) return `https://drive.google.com/file/d/${id}/preview`;
    }
  } catch {}
  return '';
}

function option(select, value, label) {
  const o = el('option', label);
  o.value = value;
  select.append(o);
}

function genId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function sanitizeFileName(name) {
  return String(name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
}

function buildFileMeta(file, docId) {
  const parts = file.name.split('.');
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : '';
  const format = EXT_MAP[ext];
  if (!format) return null;
  const shortId = String(docId || genId()).slice(0, 12);
  const name = `${shortId}-${sanitizeFileName(file.name)}`;
  const repoPath = (ext === 'md' ? 'articles/' : 'documents/') + name;
  return { ext, format, name, repoPath };
}

function saveBlob(blob, name) {
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function revokeTemp(id) {
  const prev = temporary.get(id);
  if (prev?.url) URL.revokeObjectURL(prev.url);
  temporary.delete(id);
}

function canonicalDoc(d) {
  return {
    id: String(d.id || ''),
    title: String(d.title || ''),
    author: String(d.author || ''),
    category: String(d.category || 'other'),
    specialty: String(d.specialty || ''),
    year: d.year === null || d.year === '' || d.year === undefined ? null : Number(d.year),
    updated: String(d.updated || ''),
    format: String(d.format || 'PDF'),
    keywords: Array.isArray(d.keywords) ? d.keywords.map(String) : [],
    summary: String(d.summary || ''),
    source: String(d.source || ''),
    url: String(d.url || ''),
    demo: Boolean(d.demo)
  };
}

function getDocStatus(doc) {
  const orig = originalDocs.find(x => x.id === doc.id);
  if (!orig) return 'added';
  const temp = temporary.get(doc.id);
  if ((temp && temp.repoPath === doc.url) || orig.url !== doc.url) return 'replaced';
  if (JSON.stringify(canonicalDoc(orig)) !== JSON.stringify(canonicalDoc(doc))) return 'edited';
  return 'unchanged';
}

function computeChanges() {
  const added = [];
  const edited = [];
  const replaced = [];
  const currentIds = new Set(docs.map(d => d.id));

  for (const d of docs) {
    const st = getDocStatus(d);
    if (st === 'added') added.push(d);
    else if (st === 'replaced') replaced.push(d);
    else if (st === 'edited') edited.push(d);
  }

  const deleted = originalDocs.filter(orig => !currentIds.has(orig.id));

  const activeLocalUrls = new Set(
    docs.map(d => d.url).filter(u => u && !/^https?:\/\//i.test(u))
  );
  const obsoleteFiles = [...new Set(
    originalDocs
      .map(d => d.url)
      .filter(u => u && !/^https?:\/\//i.test(u) && !activeLocalUrls.has(u))
  )];

  const uploadFiles = [];
  for (const d of docs) {
    const temp = temporary.get(d.id);
    if (temp && temp.repoPath === d.url) {
      uploadFiles.push({ doc: d, ...temp });
    }
  }

  const total = added.length + edited.length + replaced.length + deleted.length;
  return { added, edited, replaced, deleted, obsoleteFiles, uploadFiles, total };
}

function saveDraft() {
  if (!ready) return;
  const changes = computeChanges();
  try {
    if (changes.total > 0) {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        baseSignature,
        repository,
        docs: docs.map(canonicalDoc)
      }));
    } else {
      localStorage.removeItem(DRAFT_KEY);
    }
  } catch {}
}

function clearDraftStorage() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {}
}

function showStatus(msg, isError = false) {
  const elStatus = $('#editstatus');
  if (!msg) {
    elStatus.hidden = true;
    elStatus.textContent = '';
    elStatus.classList.remove('error');
    return;
  }
  elStatus.hidden = false;
  elStatus.textContent = msg;
  elStatus.classList.toggle('error', Boolean(isError));
}

function confirmAction({ title, message, note = '', okText = 'Xác nhận', danger = true }) {
  return new Promise(resolve => {
    const dlg = $('#confirmDialog');
    $('#confirmTitle').textContent = title;
    $('#confirmMessage').textContent = message;
    const noteEl = $('#confirmNote');
    if (note) {
      noteEl.textContent = note;
      noteEl.hidden = false;
    } else {
      noteEl.hidden = true;
      noteEl.textContent = '';
    }
    const okBtn = $('#confirmOk');
    const cancelBtn = $('#confirmCancel');
    okBtn.textContent = okText;
    okBtn.className = danger ? 'danger' : 'primary';

    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(result);
    };
    const onOk = () => finish(true);
    const onCancel = () => finish(false);
    const onClose = () => finish(false);

    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
  });
}

// Build navigation and category selectors
option($('#adminCatFilter'), '', 'Tất cả danh mục');
for (const [id, label, icon] of cats) {
  const a = el('a', `${icon}   ${label}`, 'navbtn');
  a.href = '#' + id;
  a.dataset.page = id;
  $('#nav').append(a);
  if (id !== 'home') {
    option($('#editcat'), id, label);
    option($('#adminCatFilter'), id, label);
  }
}

function filters() {
  for (const [id, key, label] of [
    ['type', 'format', 'Tất cả định dạng'],
    ['specialty', 'specialty', 'Tất cả chuyên ngành'],
    ['year', 'year', 'Tất cả năm']
  ]) {
    const s = $('#' + id);
    const old = s.value;
    s.replaceChildren();
    option(s, '', label);
    const values = [...new Set(docs.map(d => String(d[key] ?? '')).filter(Boolean))]
      .sort((a, b) => id === 'year' ? b.localeCompare(a) : a.localeCompare(b, 'vi'));
    for (const v of values) option(s, v, v);
    if (values.includes(old)) s.value = old;
  }
}

function updateBadgesAndBanner() {
  const c = computeChanges();
  const parts = [];
  if (c.added.length) parts.push(`+${c.added.length} thêm`);
  if (c.edited.length) parts.push(`${c.edited.length} sửa`);
  if (c.replaced.length) parts.push(`${c.replaced.length} thay tệp`);
  if (c.deleted.length) parts.push(`-${c.deleted.length} xóa`);

  const badge = $('#changeBadge');
  badge.textContent = c.total ? `${c.total} thay đổi (${parts.join(' · ')})` : 'Chưa có thay đổi';
  badge.classList.toggle('has-changes', c.total > 0);

  const banner = $('#draftBanner');
  const showBanner = adminMode || c.total > 0;
  banner.hidden = !showBanner;
  if (showBanner) {
    $('#draftTitle').textContent = adminMode
      ? 'Chế độ quản trị nhanh đang bật'
      : 'Đang xem bản nháp quản trị cục bộ';
    $('#draftSummary').textContent = c.total
      ? `Có ${c.total} thay đổi chưa công bố lên GitHub (${parts.join(' · ')}). Xuất documents.json để cập nhật website.`
      : 'Bạn có thể thêm, chỉnh sửa, thay thế tệp hoặc xóa trực tiếp trên từng thẻ tài liệu.';
    $('#bannerDiscard').hidden = c.total === 0;
    $('#bannerExitMode').hidden = !adminMode;
  }

  const modeBtn = $('#adminMode');
  modeBtn.classList.toggle('active', adminMode);
  modeBtn.setAttribute('aria-pressed', String(adminMode));
}

function statusChipInfo(status) {
  if (status === 'added') return ['MỚI THÊM', 'chip chip-added'];
  if (status === 'replaced') return ['ĐÃ THAY TỆP', 'chip chip-replaced'];
  if (status === 'edited') return ['ĐÃ CHỈNH SỬA', 'chip chip-edited'];
  return null;
}

function render() {
  const q = normalize($('#search').value).trim().split(/\s+/).filter(Boolean);
  const filtered = docs
    .filter(d =>
      (page === 'home' || d.category === page) &&
      q.every(w => normalize([d.title, d.author, d.specialty, d.summary, ...(d.keywords || [])].join(' ')).includes(w)) &&
      (!$('#type').value || d.format === $('#type').value) &&
      (!$('#specialty').value || d.specialty === $('#specialty').value) &&
      (!$('#year').value || String(d.year) === $('#year').value)
    )
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));

  $('#count').textContent = `${filtered.length} tài liệu phù hợp`;
  $('#stats').replaceChildren();
  for (const [n, l] of [
    [docs.length, 'Tổng tài liệu'],
    [docs.filter(d => !d.demo).length, 'Tài liệu không minh họa'],
    [new Set(docs.map(d => d.specialty).filter(Boolean)).size, 'Chuyên ngành']
  ]) {
    const s = el('div', undefined, 'stat');
    s.append(el('strong', n), el('span', l));
    $('#stats').append(s);
  }

  const area = $('#items');
  area.replaceChildren();
  if (!filtered.length) {
    area.append(el('div', 'Chưa có tài liệu phù hợp. Hãy đổi bộ lọc hoặc bổ sung tài liệu.', 'empty'));
  }

  for (const d of filtered) {
    const card = el('article', undefined, 'doc');
    const chips = el('div', undefined, 'chips');
    for (const t of [d.format, catLabel(d.category), d.specialty].filter(Boolean)) {
      chips.append(el('span', t, 'chip'));
    }
    if (d.demo) chips.append(el('span', 'MINH HỌA', 'chip demo'));
    const st = getDocStatus(d);
    const stInfo = statusChipInfo(st);
    if (stInfo) chips.append(el('span', stInfo[0], stInfo[1]));

    card.append(
      chips,
      el('h3', d.title),
      el('div', [d.author || 'Chưa cung cấp tác giả', d.year || 'Chưa rõ năm', `Cập nhật ${d.updated || '—'}`].join(' · '), 'meta'),
      el('p', d.summary || 'Chưa có tóm tắt'),
      el('div', (d.keywords || []).join(' · '), 'meta'),
      el('div', 'Nguồn: ' + (d.source || 'Chưa cung cấp'), 'source')
    );

    const actions = el('div', undefined, 'actions');
    const temp = temporary.get(d.id);
    const resolvedUrl = safeURL((temp && temp.repoPath === d.url ? temp.url : '') || d.url);
    if (resolvedUrl) {
      const b = el('button', 'Xem tài liệu', 'primary');
      b.type = 'button';
      b.onclick = () => view(d, resolvedUrl);
      actions.append(b);

      const isExternal = /^https?:\/\//i.test(d.url || '');
      const a = el('a', isExternal ? 'Mở nguồn / tải tại nguồn' : 'Tải tệp');
      a.href = resolvedUrl;
      if (!isExternal) {
        a.download = (temp && temp.repoPath === d.url ? temp.name : d.url.split('/').pop()) || '';
      } else {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      actions.append(a);
    } else {
      actions.append(el('span', 'Chưa đính kèm tệp', 'meta'));
    }

    if (adminMode) {
      const adminBtns = el('div', undefined, 'card-admin-actions');
      const editBtn = el('button', '✎ Sửa');
      editBtn.type = 'button';
      editBtn.onclick = () => openAdminAndEdit(d.id);

      const replaceBtn = el('button', '↻ Thay tệp');
      replaceBtn.type = 'button';
      replaceBtn.onclick = () => openAdminAndReplace(d.id);

      const delBtn = el('button', '✕ Xóa', 'danger-ghost');
      delBtn.type = 'button';
      delBtn.onclick = () => requestDelete(d.id);

      adminBtns.append(editBtn, replaceBtn, delBtn);
      actions.append(adminBtns);
    }

    card.append(actions);
    area.append(card);
  }

  updateBadgesAndBanner();
  if ($('#editor').open) {
    renderAdminList();
    renderReplaceSelect();
    renderSyncPanel();
  }
}

function route() {
  page = cats.some(x => x[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  const label = catLabel(page);
  $('#crumb').textContent = label;
  $('#heading').textContent = page === 'home' ? 'Thư viện ung thư học' : label;
  $('#listtitle').textContent = page === 'home' ? 'Tài liệu mới cập nhật' : 'Danh sách tài liệu';
  document.querySelectorAll('[data-page]').forEach(a => {
    a.classList.toggle('active', a.dataset.page === page);
    if (a.dataset.page === page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $('#sidebar').classList.remove('open');
  render();
}

// Safe Markdown subset: headings, paragraphs, lists, fenced code, emphasis, inline code, HTTPS links. Raw HTML is always text.
function inline(parent, s) {
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*[^*]+\*)/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    parent.append(document.createTextNode(s.slice(last, m.index)));
    const t = m[0];
    let n;
    if (t.startsWith('**')) n = el('strong', t.slice(2, -2));
    else if (t.startsWith('`')) n = el('code', t.slice(1, -1));
    else if (t.startsWith('[')) {
      const k = t.match(/^\[([^\]]+)\]\((.+)\)$/);
      n = el('a', k[1]);
      n.href = safeURL(k[2]);
      n.target = '_blank';
      n.rel = 'noopener noreferrer';
    } else n = el('em', t.slice(1, -1));
    parent.append(n);
    last = m.index + t.length;
  }
  parent.append(document.createTextNode(s.slice(last)));
}

function markdown(text) {
  const root = el('div', undefined, 'markdown');
  let list = null;
  let code = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('```')) {
      if (code) {
        root.append(code);
        code = null;
      } else code = el('pre', '');
      list = null;
      continue;
    }
    if (code) {
      code.textContent += line + '\n';
      continue;
    }
    let m = line.match(/^(#{1,6})\s+(.*)$/);
    if (m) {
      list = null;
      const h = el('h' + m[1].length);
      inline(h, m[2]);
      root.append(h);
      continue;
    }
    m = line.match(/^([-*]|\d+\.)\s+(.*)$/);
    if (m) {
      const tag = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (!list || list.tagName.toLowerCase() !== tag) {
        list = el(tag);
        root.append(list);
      }
      const li = el('li');
      inline(li, m[2]);
      list.append(li);
      continue;
    }
    list = null;
    if (line.trim()) {
      const p = el('p');
      inline(p, line);
      root.append(p);
    }
  }
  if (code) root.append(code);
  return root;
}

async function view(d, url) {
  $('#vtitle').textContent = d.title;
  const body = $('#vbody');
  body.replaceChildren();
  const a = el('a', 'Mở tệp trong tab mới');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  body.append(a);
  $('#viewer').showModal();

  const isLocalUnsynced = d.url && !/^https?:\/\//i.test(d.url) &&
    !temporary.has(d.id) &&
    !originalDocs.some(orig => orig.url === d.url);

  if (isLocalUnsynced) {
    body.append(el('p', `Tệp "${d.url}" thuộc bản nháp trước khi tải lại trang và chưa có trên máy chủ. Hãy dùng chức năng "Thay thế tệp" để chọn lại tệp xem thử hoặc tải tệp lên GitHub.`, 'meta'));
    return;
  }

  const preview = drivePreview(d.url);
  if (preview || d.format === 'PDF') {
    const frame = el('iframe');
    frame.title = d.title;
    frame.src = preview || url;
    body.append(frame, el('p', 'Nếu trình duyệt hoặc nguồn không cho nhúng, hãy dùng liên kết mở tệp ở trên.', 'meta'));
  } else if (d.format === 'Markdown') {
    try {
      const r = await fetch(url);
      if (!r.ok) throw Error(r.status);
      body.append(markdown(await r.text()));
    } catch {
      body.append(el('p', 'Không đọc được Markdown. Kiểm tra đường dẫn hoặc quyền truy cập nguồn.'));
    }
  } else {
    body.append(el('p', 'Định dạng này được tải xuống hoặc mở bằng ứng dụng tương thích.'));
  }
}

// --- Admin UI Logic ---

function switchTab(tabName) {
  activeTab = tabName;
  document.querySelectorAll('.tabbtn').forEach(btn => {
    const isActive = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });
  document.querySelectorAll('.tab-panel').forEach(panel => {
    const isActive = panel.dataset.panel === tabName;
    panel.hidden = !isActive;
    panel.classList.toggle('active', isActive);
  });
  if (tabName === 'list') renderAdminList();
  else if (tabName === 'replace') renderReplaceSelect();
  else if (tabName === 'sync') renderSyncPanel();
}

function renderAdminList() {
  const q = normalize($('#adminSearch').value).trim().split(/\s+/).filter(Boolean);
  const catFilter = $('#adminCatFilter').value;
  const stFilter = $('#adminStatusFilter').value;

  const list = docs
    .filter(d => {
      if (catFilter && d.category !== catFilter) return false;
      if (stFilter === 'modified' && getDocStatus(d) === 'unchanged') return false;
      if (stFilter === 'demo' && !d.demo) return false;
      if (stFilter === 'real' && d.demo) return false;
      return q.every(w =>
        normalize([d.id, d.title, d.author, d.specialty, d.url, ...(d.keywords || [])].join(' ')).includes(w)
      );
    })
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));

  $('#adminCount').textContent = `Hiển thị ${list.length} / ${docs.length} tài liệu`;

  const container = $('#adminList');
  container.replaceChildren();
  if (!list.length) {
    container.append(el('div', 'Không có tài liệu nào khớp bộ lọc quản trị.', 'empty'));
  }

  for (const d of list) {
    const row = el('div', undefined, 'admin-row');
    const main = el('div', undefined, 'admin-row-main');

    const chips = el('div', undefined, 'chips');
    chips.append(el('span', d.format || '—', 'chip'), el('span', catLabel(d.category), 'chip'));
    if (d.specialty) chips.append(el('span', d.specialty, 'chip'));
    if (d.demo) chips.append(el('span', 'MINH HỌA', 'chip demo'));
    const stInfo = statusChipInfo(getDocStatus(d));
    if (stInfo) chips.append(el('span', stInfo[0], stInfo[1]));

    const title = el('div', d.title, 'admin-row-title');
    const meta = el('div', [
      `ID: ${d.id}`,
      d.author || 'Chưa rõ tác giả',
      d.year || 'Chưa rõ năm',
      `Cập nhật ${d.updated || '—'}`
    ].join(' · '), 'meta');
    const urlText = el('div', d.url ? `Tệp/Nguồn: ${d.url}` : 'Chưa đính kèm tệp hoặc liên kết', 'admin-row-url');

    main.append(chips, title, meta, urlText);

    const actions = el('div', undefined, 'admin-row-actions');
    const temp = temporary.get(d.id);
    const resolvedUrl = safeURL((temp && temp.repoPath === d.url ? temp.url : '') || d.url);
    if (resolvedUrl) {
      const viewBtn = el('button', 'Xem');
      viewBtn.type = 'button';
      viewBtn.onclick = () => view(d, resolvedUrl);
      actions.append(viewBtn);
    }

    const editBtn = el('button', '✎ Chỉnh sửa');
    editBtn.type = 'button';
    editBtn.onclick = () => openEditForm(d.id);

    const replaceBtn = el('button', '↻ Thay thế');
    replaceBtn.type = 'button';
    replaceBtn.onclick = () => openReplaceForm(d.id);

    const delBtn = el('button', '✕ Xóa', 'danger-ghost');
    delBtn.type = 'button';
    delBtn.onclick = () => requestDelete(d.id);

    actions.append(editBtn, replaceBtn, delBtn);
    row.append(main, actions);
    container.append(row);
  }

  // Deleted documents recovery list
  const delBox = $('#deletedSection');
  const delList = $('#deletedList');
  const currentIds = new Set(docs.map(d => d.id));
  const restorable = deletedStack.filter(entry => !currentIds.has(entry.doc.id));
  // Also include original docs deleted in a previous reload (from draft)
  for (const orig of originalDocs) {
    if (!currentIds.has(orig.id) && !restorable.some(e => e.doc.id === orig.id)) {
      restorable.push({ doc: clone(orig), temp: null });
    }
  }

  delList.replaceChildren();
  delBox.hidden = restorable.length === 0;
  for (const entry of restorable) {
    const row = el('div', undefined, 'deleted-row');
    const info = el('span', `${entry.doc.title} (${catLabel(entry.doc.category)} · ${entry.doc.format})`);
    const restoreBtn = el('button', '↶ Khôi phục');
    restoreBtn.type = 'button';
    restoreBtn.onclick = () => restoreDeleted(entry.doc.id);
    row.append(info, restoreBtn);
    delList.append(row);
  }
}

function openAddForm() {
  editingId = null;
  const form = $('#editform');
  form.reset();
  form.elements.id.value = '';
  form.elements.updated.value = todayStr();
  form.elements.category.value = page !== 'home' ? page : 'lectures';
  form.elements.clearAttachment.checked = false;

  $('#formModeTitle').textContent = 'Thêm tài liệu mới';
  $('#formModeSub').textContent = 'Nhập thông tin tài liệu, chọn tệp hoặc liên kết HTTPS. Không nhập dữ liệu định danh người bệnh.';
  $('#tabFormBtn').textContent = 'Thêm tài liệu';
  $('#submitBtn').textContent = 'Thêm tài liệu';
  $('#cancelEditBtn').textContent = 'Làm mới biểu mẫu';
  $('#switchToAddBtn').hidden = true;
  $('#currentAttachment').hidden = true;
  $('#fileHint').textContent = 'Khi chọn tệp, định dạng sẽ tự nhận diện và trình duyệt sẽ tải bản có tên chuẩn để bạn đưa lên GitHub.';

  switchTab('form');
  form.elements.title.focus();
}

function openEditForm(id) {
  const d = docs.find(x => x.id === id);
  if (!d) return;
  editingId = d.id;

  const form = $('#editform');
  form.reset();
  form.elements.id.value = d.id;
  form.elements.title.value = d.title || '';
  form.elements.author.value = d.author || '';
  form.elements.category.value = VALID_CATEGORIES.includes(d.category) ? d.category : 'other';
  form.elements.specialty.value = d.specialty || '';
  form.elements.year.value = d.year ?? '';
  form.elements.updated.value = d.updated || todayStr();
  form.elements.format.value = VALID_FORMATS.includes(d.format) ? d.format : 'PDF';
  form.elements.keywords.value = (d.keywords || []).join(', ');
  form.elements.summary.value = d.summary || '';
  form.elements.source.value = d.source || '';
  form.elements.url.value = d.url || '';
  form.elements.demo.checked = Boolean(d.demo);
  form.elements.clearAttachment.checked = false;

  $('#formModeTitle').textContent = `Chỉnh sửa: ${d.title}`;
  $('#formModeSub').textContent = `ID: ${d.id} · Lưu thay đổi sẽ giữ nguyên ID và cập nhật tức thì trong thư viện.`;
  $('#tabFormBtn').textContent = 'Đang chỉnh sửa';
  $('#submitBtn').textContent = 'Lưu thay đổi';
  $('#cancelEditBtn').textContent = 'Hủy chỉnh sửa';
  $('#switchToAddBtn').hidden = false;

  const attBox = $('#currentAttachment');
  attBox.hidden = false;
  $('#currentAttachmentText').textContent = d.url
    ? `${d.format} · ${d.url}`
    : 'Chưa đính kèm tệp hoặc liên kết nào.';
  $('#fileHint').textContent = 'Chỉ chọn tệp mới nếu bạn muốn thay thế tệp hiện tại; để trống để giữ nguyên tệp/liên kết.';

  switchTab('form');
  form.elements.title.focus();
}

function renderReplaceSelect(selectedId) {
  const select = $('#replaceTarget');
  const keep = selectedId || select.value;
  select.replaceChildren();

  if (!docs.length) {
    option(select, '', 'Chưa có tài liệu nào');
    updateReplacePreview();
    return;
  }

  for (const d of docs) {
    option(select, d.id, `${d.title} (${catLabel(d.category)} · ${d.format})`);
  }
  if (keep && docs.some(d => d.id === keep)) {
    select.value = keep;
  }
  updateReplacePreview();
}

function updateReplacePreview() {
  const id = $('#replaceTarget').value;
  const d = docs.find(x => x.id === id);
  if (!d) {
    $('#replaceDocTitle').textContent = 'Chưa chọn tài liệu';
    $('#replaceDocMeta').textContent = 'Hãy thêm tài liệu trước khi thực hiện thay thế.';
    return;
  }
  $('#replaceDocTitle').textContent = d.title;
  $('#replaceDocMeta').textContent = [
    `ID: ${d.id}`,
    `Định dạng hiện tại: ${d.format}`,
    `Tệp/Liên kết hiện tại: ${d.url || 'Chưa có'}`,
    `Cập nhật: ${d.updated || '—'}`
  ].join(' · ');
  $('#replaceFormatInput').value = VALID_FORMATS.includes(d.format) ? d.format : 'PDF';
  $('#replaceSourceInput').value = d.source || '';
}

function openReplaceForm(id) {
  const form = $('#replaceform');
  form.reset();
  form.elements.replaceMode.value = 'file';
  form.elements.touchDate.checked = true;
  toggleReplaceModeUI();
  $('#replaceFilePreview').textContent = 'Định dạng và đường dẫn đích sẽ được cập nhật tự động theo tệp đã chọn.';
  renderReplaceSelect(id);
  switchTab('replace');
}

function toggleReplaceModeUI() {
  const mode = $('#replaceform').elements.replaceMode.value;
  $('#replaceFileWrap').hidden = mode !== 'file';
  $('#replaceUrlWrap').hidden = mode !== 'url';
}

function renderSyncPanel() {
  const c = computeChanges();
  const metrics = $('#syncSummary');
  metrics.replaceChildren();
  for (const [val, lbl] of [
    [c.added.length, 'Tài liệu thêm mới'],
    [c.edited.length, 'Tài liệu chỉnh sửa'],
    [c.replaced.length, 'Tài liệu thay thế tệp'],
    [c.deleted.length, 'Tài liệu đã xóa']
  ]) {
    const box = el('div', undefined, 'sync-metric');
    box.append(el('strong', val), el('span', lbl));
    metrics.append(box);
  }

  $('#discardDraftBtn').disabled = c.total === 0;

  const upBox = $('#uploadChecklist');
  const upItems = $('#uploadChecklistItems');
  upItems.replaceChildren();
  upBox.hidden = c.uploadFiles.length === 0;
  for (const item of c.uploadFiles) {
    const row = el('div', undefined, 'checklist-row');
    const left = el('div');
    left.append(
      el('strong', item.doc.title),
      document.createTextNode(' → '),
      el('span', item.repoPath, 'checklist-path')
    );
    const dlBtn = el('button', '⬇ Tải lại tệp');
    dlBtn.type = 'button';
    dlBtn.onclick = () => saveBlob(item.file, item.name);
    row.append(left, dlBtn);
    upItems.append(row);
  }

  const obsBox = $('#obsoleteChecklist');
  const obsItems = $('#obsoleteChecklistItems');
  obsItems.replaceChildren();
  obsBox.hidden = c.obsoleteFiles.length === 0;
  for (const path of c.obsoleteFiles) {
    const row = el('div', undefined, 'checklist-row');
    row.append(
      el('span', path, 'checklist-path'),
      el('span', 'Không còn tài liệu nào tham chiếu — có thể xóa trên GitHub', 'meta')
    );
    obsItems.append(row);
  }
}

function openAdminPanel(tab = 'list') {
  if (!ready) {
    alert('Chưa tải được danh mục JSON. Không thể mở quản trị an toàn.');
    return;
  }
  showStatus('');
  if (!$('#editor').open) $('#editor').showModal();
  if (tab === 'add') openAddForm();
  else switchTab(tab);
}

function openAdminAndEdit(id) {
  if (!ready) return;
  showStatus('');
  if (!$('#editor').open) $('#editor').showModal();
  openEditForm(id);
}

function openAdminAndReplace(id) {
  if (!ready) return;
  showStatus('');
  if (!$('#editor').open) $('#editor').showModal();
  openReplaceForm(id);
}

async function requestDelete(id) {
  const idx = docs.findIndex(x => x.id === id);
  if (idx === -1) return;
  const d = docs[idx];
  const isLocalOrig = d.url && !/^https?:\/\//i.test(d.url) && originalDocs.some(o => o.url === d.url);
  const confirmed = await confirmAction({
    title: 'Xác nhận xóa tài liệu',
    message: `Bạn có chắc muốn xóa tài liệu "${d.title}" khỏi danh mục?`,
    note: isLocalOrig
      ? `Lưu ý: Tệp nội bộ "${d.url}" sẽ được liệt kê trong mục Đồng bộ GitHub để bạn dọn trên repository. Bạn vẫn có thể khôi phục trước khi xuất JSON.`
      : 'Bạn vẫn có thể khôi phục tài liệu này trong mục Quản trị trước khi xuất JSON.',
    okText: 'Xóa tài liệu',
    danger: true
  });
  if (!confirmed) return;

  docs.splice(idx, 1);
  const existingTemp = temporary.get(d.id) || null;
  deletedStack.unshift({ doc: clone(d), temp: existingTemp });

  if (editingId === d.id) {
    editingId = null;
    if (activeTab === 'form') switchTab('list');
  }

  saveDraft();
  filters();
  render();
  showStatus(`Đã xóa tài liệu "${d.title}". Bạn có thể nhấn Khôi phục bên dưới nếu cần hoàn tác.`);
}

function restoreDeleted(id) {
  if (docs.some(d => d.id === id)) return;
  const stackIdx = deletedStack.findIndex(e => e.doc.id === id);
  let docToRestore = null;
  if (stackIdx !== -1) {
    const entry = deletedStack.splice(stackIdx, 1)[0];
    docToRestore = clone(entry.doc);
    if (entry.temp) temporary.set(docToRestore.id, entry.temp);
  } else {
    const orig = originalDocs.find(o => o.id === id);
    if (orig) docToRestore = clone(orig);
  }
  if (!docToRestore) return;

  docs.push(docToRestore);
  saveDraft();
  filters();
  render();
  showStatus(`Đã khôi phục tài liệu "${docToRestore.title}".`);
}

async function discardAllChanges() {
  const c = computeChanges();
  if (!c.total) return;
  const confirmed = await confirmAction({
    title: 'Khôi phục dữ liệu gốc',
    message: `Hủy bỏ toàn bộ ${c.total} thay đổi chưa công bố và khôi phục lại danh mục ban đầu từ data/documents.json?`,
    note: 'Các tệp tạm đang xem thử trong trình duyệt sẽ bị gỡ bỏ.',
    okText: 'Khôi phục bản gốc',
    danger: true
  });
  if (!confirmed) return;

  for (const id of [...temporary.keys()]) revokeTemp(id);
  deletedStack.length = 0;
  docs = clone(originalDocs);
  editingId = null;
  clearDraftStorage();
  filters();
  render();
  if ($('#editor').open) {
    switchTab('list');
    showStatus('Đã khôi phục toàn bộ danh mục về bản gốc từ data/documents.json.');
  }
}

function exportDocumentsJson() {
  const payload = {
    repository,
    documents: docs.map(canonicalDoc)
  };
  saveBlob(
    new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json' }),
    'documents.json'
  );
  if ($('#editor').open) {
    showStatus('Đã xuất tệp documents.json. Hãy thay thế data/documents.json trên GitHub để công bố.');
  }
}

function openGithubRepo() {
  let repoUrl = safeURL(repository);
  if (!repoUrl && location.hostname.endsWith('.github.io')) {
    const user = location.hostname.replace(/\.github\.io$/i, '');
    const repoName = location.pathname.split('/').filter(Boolean)[0];
    if (user && repoName) repoUrl = `https://github.com/${user}/${repoName}`;
  }
  if (repoUrl && new URL(repoUrl).hostname === 'github.com') {
    window.open(repoUrl, '_blank', 'noopener');
  } else {
    alert('Điền trường "repository" trong data/documents.json (ví dụ: https://github.com/DrTun-ng/Oncology-library) theo hướng dẫn README.');
  }
}

// --- Event Listeners ---

for (const id of ['search', 'type', 'specialty', 'year']) {
  $('#' + id).addEventListener(id === 'search' ? 'input' : 'change', render);
}

$('#reset').onclick = () => {
  for (const id of ['search', 'type', 'specialty', 'year']) $('#' + id).value = '';
  render();
};

window.addEventListener('hashchange', route);

$('#menu').onclick = () => $('#sidebar').classList.toggle('open');
document.querySelector('main').addEventListener('click', e => {
  if (!e.target.closest('#menu')) $('#sidebar').classList.remove('open');
});

$('#theme').onclick = () => {
  document.body.classList.toggle('dark');
  try {
    localStorage.setItem('oncology-theme', document.body.classList.contains('dark') ? 'dark' : 'light');
  } catch {}
};

try {
  document.body.classList.toggle(
    'dark',
    (localStorage.getItem('oncology-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'
  );
} catch {}

for (const b of document.querySelectorAll('.close')) {
  b.onclick = () => b.closest('dialog').close();
}

$('#viewer').addEventListener('close', () => $('#vbody').replaceChildren());

// Sidebar & Banner Admin Actions
$('#admin').onclick = () => openAdminPanel('list');
$('#adminMode').onclick = () => {
  if (!ready) {
    alert('Chưa tải được danh mục JSON.');
    return;
  }
  adminMode = !adminMode;
  $('#sidebar').classList.remove('open');
  render();
};

$('#bannerAdd').onclick = () => openAdminPanel('add');
$('#bannerManage').onclick = () => openAdminPanel('list');
$('#bannerExport').onclick = exportDocumentsJson;
$('#bannerDiscard').onclick = discardAllChanges;
$('#bannerExitMode').onclick = () => {
  adminMode = false;
  render();
};

// Admin Tabs & Toolbar
document.querySelectorAll('.tabbtn').forEach(btn => {
  btn.onclick = () => {
    const tab = btn.dataset.tab;
    if (tab === 'form' && !editingId) openAddForm();
    else switchTab(tab);
  };
});

$('#quickAdd').onclick = openAddForm;
$('#switchToAddBtn').onclick = openAddForm;
$('#backToListBtn').onclick = () => switchTab('list');
$('#replaceBackBtn').onclick = () => switchTab('list');
$('#replaceCancelBtn').onclick = () => switchTab('list');

$('#export').onclick = exportDocumentsJson;
$('#syncExportBtn').onclick = exportDocumentsJson;
$('#github').onclick = openGithubRepo;
$('#syncGithubBtn').onclick = openGithubRepo;
$('#discardDraftBtn').onclick = discardAllChanges;

// Admin List Filters
$('#adminSearch').addEventListener('input', renderAdminList);
$('#adminCatFilter').addEventListener('change', renderAdminList);
$('#adminStatusFilter').addEventListener('change', renderAdminList);

// Edit Form Live Helpers
$('#editform').elements.file.addEventListener('change', e => {
  const file = e.target.files?.[0];
  if (!file) return;
  const meta = buildFileMeta(file, editingId || 'new');
  if (!meta) {
    $('#fileHint').textContent = 'Định dạng tệp không được hỗ trợ. Hỗ trợ: PDF, DOC, DOCX, PPT, PPTX, XLS, XLSX, MD.';
    return;
  }
  $('#editform').elements.format.value = meta.format;
  $('#editform').elements.clearAttachment.checked = false;
  $('#fileHint').textContent = `Đã nhận diện định dạng ${meta.format}. Khi lưu, tệp sẽ được gán đường dẫn ${meta.ext === 'md' ? 'articles/' : 'documents/'}…`;
});

$('#openReplaceFromEdit').onclick = () => {
  if (editingId) openReplaceForm(editingId);
};

$('#cancelEditBtn').onclick = () => {
  if (editingId) {
    editingId = null;
    $('#tabFormBtn').textContent = 'Thêm / Chỉnh sửa';
    switchTab('list');
  } else {
    openAddForm();
  }
};

// Add / Edit Submit
$('#editform').onsubmit = e => {
  e.preventDefault();
  const form = e.target;
  const f = new FormData(form);
  const v = k => String(f.get(k) || '').trim();
  const file = f.get('file');
  const hasFile = Boolean(file && file.size > 0);
  const clearAttachment = f.has('clearAttachment');
  const isEdit = Boolean(editingId);
  const existing = isEdit ? docs.find(x => x.id === editingId) : null;

  if (isEdit && !existing) {
    showStatus('Không tìm thấy tài liệu cần chỉnh sửa.', true);
    return;
  }

  const title = v('title');
  if (!title) {
    showStatus('Vui lòng nhập tiêu đề tài liệu.', true);
    return;
  }

  const yearRaw = v('year');
  let year = null;
  if (yearRaw) {
    const n = Number(yearRaw);
    if (!Number.isInteger(n) || n < 1800 || n > 2100) {
      showStatus('Năm xuất bản phải nằm trong khoảng 1800–2100.', true);
      return;
    }
    year = n;
  }

  const id = isEdit ? existing.id : genId();
  let format = v('format');
  let url = v('url');

  if (hasFile) {
    const meta = buildFileMeta(file, id);
    if (!meta) {
      showStatus('Định dạng tệp không được hỗ trợ. Vui lòng chọn PDF, Word, PowerPoint, Excel hoặc Markdown.', true);
      return;
    }
    format = meta.format;
    url = meta.repoPath;
    revokeTemp(id);
    temporary.set(id, {
      url: URL.createObjectURL(file),
      file,
      name: meta.name,
      repoPath: meta.repoPath
    });
    saveBlob(file, meta.name);
  } else if (isEdit && clearAttachment) {
    url = '';
    revokeTemp(id);
  } else {
    const check = validateUrlInput(url);
    if (!check.ok) {
      showStatus(check.error, true);
      return;
    }
    url = check.value;
    if (isEdit && existing.url !== url) {
      revokeTemp(id);
    }
  }

  const updatedDoc = canonicalDoc({
    id,
    title,
    author: v('author'),
    category: VALID_CATEGORIES.includes(v('category')) ? v('category') : 'other',
    specialty: v('specialty'),
    year,
    updated: v('updated') || todayStr(),
    format: VALID_FORMATS.includes(format) ? format : 'PDF',
    keywords: v('keywords').split(',').map(x => x.trim()).filter(Boolean),
    summary: v('summary'),
    source: v('source'),
    url,
    demo: f.has('demo')
  });

  if (isEdit) {
    const idx = docs.findIndex(x => x.id === id);
    docs[idx] = updatedDoc;
    editingId = null;
    $('#tabFormBtn').textContent = 'Thêm / Chỉnh sửa';
    saveDraft();
    filters();
    render();
    switchTab('list');
    showStatus(
      `Đã lưu chỉnh sửa cho "${updatedDoc.title}". ` +
      (hasFile ? `Tệp mới đã được tải xuống để đưa vào ${url}. ` : '') +
      'Hãy xuất documents.json khi hoàn tất.'
    );
  } else {
    docs.push(updatedDoc);
    saveDraft();
    filters();
    render();
    switchTab('list');
    showStatus(
      `Đã thêm tài liệu "${updatedDoc.title}". ` +
      (hasFile ? `Tệp đã được tải xuống; đưa vào ${url}. ` : '') +
      'Hãy xuất documents.json để công bố lên GitHub Pages.'
    );
  }
};

// Replace Form Events
$('#replaceTarget').addEventListener('change', updateReplacePreview);
$('#replaceform').querySelectorAll('input[name="replaceMode"]').forEach(r => {
  r.addEventListener('change', toggleReplaceModeUI);
});

$('#replaceFileInput').addEventListener('change', e => {
  const file = e.target.files?.[0];
  const id = $('#replaceTarget').value;
  if (!file) {
    $('#replaceFilePreview').textContent = 'Định dạng và đường dẫn đích sẽ được cập nhật tự động theo tệp đã chọn.';
    return;
  }
  const meta = buildFileMeta(file, id);
  if (!meta) {
    $('#replaceFilePreview').textContent = 'Định dạng tệp không hỗ trợ (chỉ nhận PDF, DOC/DOCX, PPT/PPTX, XLS/XLSX, MD).';
    return;
  }
  $('#replaceFilePreview').textContent = `Sẽ thay thế bằng định dạng ${meta.format} tại đường dẫn ${meta.repoPath}.`;
});

$('#replaceform').onsubmit = e => {
  e.preventDefault();
  const form = e.target;
  const f = new FormData(form);
  const id = String(f.get('id') || '');
  const idx = docs.findIndex(x => x.id === id);
  if (idx === -1) {
    showStatus('Vui lòng chọn tài liệu cần thay thế.', true);
    return;
  }

  const doc = docs[idx];
  const oldUrl = doc.url;
  const mode = String(f.get('replaceMode') || 'file');
  let newUrl = '';
  let newFormat = doc.format;
  let downloadedPath = '';

  if (mode === 'file') {
    const file = f.get('file');
    if (!file || !file.size) {
      showStatus('Vui lòng chọn tệp phiên bản mới từ máy.', true);
      return;
    }
    const meta = buildFileMeta(file, doc.id);
    if (!meta) {
      showStatus('Định dạng tệp không được hỗ trợ.', true);
      return;
    }
    newUrl = meta.repoPath;
    newFormat = meta.format;
    downloadedPath = meta.repoPath;
    revokeTemp(doc.id);
    temporary.set(doc.id, {
      url: URL.createObjectURL(file),
      file,
      name: meta.name,
      repoPath: meta.repoPath
    });
    saveBlob(file, meta.name);
  } else {
    const rawUrl = String(f.get('url') || '').trim();
    if (!rawUrl || !/^https:\/\//i.test(rawUrl)) {
      showStatus('Vui lòng nhập liên kết HTTPS hợp lệ (bắt đầu bằng https://).', true);
      return;
    }
    const check = validateUrlInput(rawUrl);
    if (!check.ok) {
      showStatus(check.error, true);
      return;
    }
    newUrl = check.value;
    newFormat = String(f.get('format') || doc.format);
    revokeTemp(doc.id);
  }

  const nextSource = String(f.get('source') || '').trim();
  const touchDate = f.has('touchDate');

  docs[idx] = canonicalDoc({
    ...doc,
    url: newUrl,
    format: VALID_FORMATS.includes(newFormat) ? newFormat : doc.format,
    source: nextSource,
    updated: touchDate ? todayStr() : doc.updated
  });

  saveDraft();
  filters();
  render();
  switchTab('list');

  const oldNote = oldUrl && !/^https?:\/\//i.test(oldUrl) && oldUrl !== newUrl
    ? ` Tệp cũ (${oldUrl}) đã được ghi nhận trong mục Đồng bộ GitHub.`
    : '';
  const newNote = downloadedPath
    ? ` Tệp mới đã được tải xuống để đưa vào ${downloadedPath}.`
    : '';
  showStatus(`Đã thay thế tài liệu "${doc.title}" thành công.${newNote}${oldNote}`);
};

// Import JSON
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || !Array.isArray(parsed.documents)) {
      throw Error('Tệp JSON phải có mảng "documents".');
    }
    const seen = new Set();
    const imported = [];
    for (const raw of parsed.documents) {
      if (!raw || typeof raw !== 'object') throw Error('Mục tài liệu không hợp lệ.');
      const d = canonicalDoc(raw);
      if (!d.id || seen.has(d.id)) throw Error(`ID không hợp lệ hoặc bị trùng: ${d.id || '(trống)'}`);
      if (!d.title) throw Error(`Tài liệu ${d.id} thiếu tiêu đề.`);
      if (!VALID_CATEGORIES.includes(d.category)) throw Error(`Danh mục không hợp lệ ở ${d.id}: ${d.category}`);
      const urlCheck = validateUrlInput(d.url);
      if (!urlCheck.ok) throw Error(`Đường dẫn không hợp lệ ở ${d.id}: ${d.url}`);
      d.url = urlCheck.value;
      seen.add(d.id);
      imported.push(d);
    }

    for (const id of [...temporary.keys()]) revokeTemp(id);
    deletedStack.length = 0;
    docs = imported;
    if (typeof parsed.repository === 'string') repository = parsed.repository;
    editingId = null;
    saveDraft();
    filters();
    render();
    switchTab('list');
    showStatus(`Đã nhập ${imported.length} tài liệu từ "${file.name}".`);
  } catch (err) {
    showStatus(`Không thể nhập JSON: ${err.message}`, true);
  }
});

// Initial Boot
(async () => {
  try {
    const r = await fetch('data/documents.json');
    if (!r.ok) throw Error(r.status);
    const data = await r.json();
    if (!Array.isArray(data.documents)) throw Error('JSON không hợp lệ');

    originalDocs = data.documents.map(canonicalDoc);
    baseSignature = JSON.stringify(originalDocs);
    docs = clone(originalDocs);
    repository = data.repository || '';
    ready = true;

    // Restore local unsaved draft only if it matches the current server base version
    try {
      const savedRaw = localStorage.getItem(DRAFT_KEY);
      if (savedRaw) {
        const saved = JSON.parse(savedRaw);
        if (saved && saved.baseSignature === baseSignature && Array.isArray(saved.docs)) {
          docs = saved.docs.map(canonicalDoc);
          if (typeof saved.repository === 'string') repository = saved.repository;
        } else {
          localStorage.removeItem(DRAFT_KEY);
        }
      }
    } catch {}

    filters();
    route();
  } catch (e) {
    $('#items').textContent = 'Không tải được danh mục. Hãy chạy qua HTTP hoặc GitHub Pages, kiểm tra data/documents.json. ' + e.message;
    $('#count').textContent = 'Lỗi tải dữ liệu';
  }
})();
