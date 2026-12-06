'use strict';

const cats = [
  ['home', 'Trang chủ', '⌂'],
  ['lectures', 'Bài giảng chuyên môn', '📘'],
  ['trials', 'Landmark Trials', '📕'],
  ['guidelines', 'Clinical Guidelines', '📗'],
  ['protocols', 'Radiotherapy', '📙'],
  ['calculators', 'Calculators', '📓'],
  ['other', 'Khác', '📒']
];

const CATEGORY_BOOK_META = {
  lectures: { icon: '📘', cls: 'book-lectures', label: 'Bài giảng' },
  trials: { icon: '📕', cls: 'book-trials', label: 'Landmark Trial' },
  guidelines: { icon: '📗', cls: 'book-guidelines', label: 'Guideline' },
  protocols: { icon: '📙', cls: 'book-protocols', label: 'Radiotherapy' },
  calculators: { icon: '📓', cls: 'book-calculators', label: 'Calculator' },
  other: { icon: '📒', cls: 'book-other', label: 'Ghi chú' }
};

function bookMeta(catId) {
  return CATEGORY_BOOK_META[catId] || CATEGORY_BOOK_META.other;
}

const VALID_CATEGORIES = cats.filter(c => c[0] !== 'home').map(c => c[0]);
const VALID_FORMATS = ['PDF', 'Word', 'PowerPoint', 'Excel', 'Video', 'Markdown', 'Link'];
const DRIVE_PREFERRED_FORMATS = new Set(['PDF', 'Word', 'PowerPoint', 'Excel', 'Video']);
const EXT_MAP = {
  pdf: 'PDF',
  doc: 'Word',
  docx: 'Word',
  rtf: 'Word',
  odt: 'Word',
  ppt: 'PowerPoint',
  pptx: 'PowerPoint',
  odp: 'PowerPoint',
  key: 'PowerPoint',
  xls: 'Excel',
  xlsx: 'Excel',
  ods: 'Excel',
  csv: 'Excel',
  mp4: 'Video',
  webm: 'Video',
  mov: 'Video',
  m4v: 'Video',
  md: 'Markdown',
  txt: 'Markdown',
  html: 'Link',
  htm: 'Link',
  json: 'Link'
};
const MAX_GITHUB_FILE_BYTES = 20 * 1024 * 1024;
const LEGACY_DRAFT_KEY = 'oncology-admin-draft-v1';
const DEFAULT_DRIVE_ROOT_ID = '1PdTVl1ufcYcoF4-DLAXz8YQL1C9UJbcV';
const DEFAULT_DRIVE_FOLDER = `https://drive.google.com/drive/folders/${DEFAULT_DRIVE_ROOT_ID}?usp=drive_link`;
const GITHUB_ALLOWED_EXTS = new Set(['md', 'txt', 'html', 'htm', 'json', 'csv']);

const $ = s => document.querySelector(s);
const el = (tag, text, cls) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

let docs = [];
let originalDocs = [];
let folders = [];
let originalFolders = [];
let activeFolderId = null;
let movingDocId = null;
let baseSignature = '';
let ready = false;
let page = 'home';
let lastListPage = 'home';
let repository = '';
let driveFolder = DEFAULT_DRIVE_FOLDER;
let driveRootFolderId = DEFAULT_DRIVE_ROOT_ID;
let googleClientId = '';
let adminMode = false;
let editingId = null;
let activeTab = 'list';

// Runtime-only GitHub authentication state (never written to source code or localStorage)
let ghAuth = null;
let remoteJsonSha = null;
let localServerAvailable = false;
let idbDraftSavedAt = null;
let selectedFormFile = null;
let lastFailedUploadTask = null;
let migrationItems = [];

const temporary = new Map();
const temporaryArticles = new Map();
const deletedStack = [];
const linkCheckResults = new Map();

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

function parseGoogleDrive(raw) {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();

    if (host === 'drive.google.com') {
      const folderMatch = u.pathname.match(/\/folders\/([\w-]+)/);
      if (folderMatch) {
        return {
          id: folderMatch[1],
          kind: 'folder',
          isFolder: true,
          viewUrl: `https://drive.google.com/drive/folders/${folderMatch[1]}`,
          previewUrl: '',
          downloadUrl: ''
        };
      }
      const id = u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] || u.searchParams.get('id');
      if (id && /^[\w-]{10,}$/.test(id)) {
        return {
          id,
          kind: 'file',
          isFolder: false,
          viewUrl: `https://drive.google.com/file/d/${id}/view`,
          previewUrl: `https://drive.google.com/file/d/${id}/preview`,
          downloadUrl: `https://drive.google.com/uc?export=download&id=${id}`
        };
      }
      return { id: '', kind: 'invalid', isFolder: false, invalid: true };
    }

    if (host === 'docs.google.com') {
      const m = u.pathname.match(/\/(document|presentation|spreadsheets)\/d\/([\w-]+)/);
      if (m && /^[\w-]{10,}$/.test(m[2])) {
        const kind = m[1];
        const id = m[2];
        const downloadMap = {
          document: `https://docs.google.com/document/d/${id}/export?format=pdf`,
          presentation: `https://docs.google.com/presentation/d/${id}/export/pdf`,
          spreadsheets: `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`
        };
        return {
          id,
          kind,
          isFolder: false,
          viewUrl: `https://docs.google.com/${kind}/d/${id}/view`,
          previewUrl: `https://docs.google.com/${kind}/d/${id}/preview`,
          downloadUrl: downloadMap[kind]
        };
      }
      return { id: '', kind: 'invalid', isFolder: false, invalid: true };
    }
  } catch {}
  return null;
}

function detectStorage(docOrUrl) {
  const url = typeof docOrUrl === 'string' ? docOrUrl : String(docOrUrl?.url || '');
  if (!url) return 'none';
  const gd = parseGoogleDrive(url);
  if (gd) return 'gdrive';
  if (!/^https?:\/\//i.test(url)) return 'github';
  if (/^https:\/\/(github\.com|raw\.githubusercontent\.com)\//i.test(url)) return 'github';
  return 'external';
}

function storageInfo(key) {
  if (key === 'gdrive') return { key: 'gdrive', label: 'Google Drive', chip: '☁ Google Drive', cls: 'chip chip-gdrive' };
  if (key === 'github') return { key: 'github', label: 'GitHub', chip: '⛁ GitHub', cls: 'chip chip-github' };
  if (key === 'external') return { key: 'external', label: 'Liên kết ngoài', chip: '↗ Liên kết ngoài', cls: 'chip chip-external' };
  return { key: 'none', label: 'Chưa gắn nguồn', chip: '○ Chưa gắn nguồn', cls: 'chip chip-none' };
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
  return { ok: false, error: 'Chỉ chấp nhận liên kết HTTPS (https://…) hoặc đường dẫn nội bộ GitHub hợp lệ (articles/…, calculators/…, documents/…).' };
}

function parseGithubRepoUrl(raw) {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'github.com') return null;
    const parts = u.pathname.replace(/\.git$/i, '').split('/').filter(Boolean);
    if (parts.length < 2) return null;
    return { owner: parts[0], repo: parts[1], url: `https://github.com/${parts[0]}/${parts[1]}` };
  } catch {
    return null;
  }
}

function defaultRepoUrl() {
  if (repository && parseGithubRepoUrl(repository)) return repository;
  if (location.hostname.endsWith('.github.io')) {
    const user = location.hostname.replace(/\.github\.io$/i, '');
    const repoName = location.pathname.split('/').filter(Boolean)[0];
    if (user && repoName) return `https://github.com/${user}/${repoName}`;
  }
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
  const ascii = String(name || 'file')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
  return ascii.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'file';
}

function buildFileMeta(file, docId, category = '') {
  const parts = file.name.split('.');
  const ext = parts.length > 1 ? parts.pop().toLowerCase() : '';
  const format = EXT_MAP[ext];
  if (!format) return null;
  const shortId = String(docId || genId()).slice(0, 12);
  const name = `${shortId}-${sanitizeFileName(file.name)}`;
  let folder = 'documents/';
  if (ext === 'md' || ext === 'txt') folder = 'articles/';
  else if (category === 'calculators' && ['html', 'htm', 'json', 'csv'].includes(ext)) folder = 'calculators/';
  const repoPath = folder + name;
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

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function extractDriveFolderId(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  const m = val.match(/\/folders\/([\w-]+)/);
  if (m) return m[1];
  if (/^[\w-]{10,}$/.test(val)) return val;
  return '';
}

function canonicalFolder(f) {
  return {
    id: String(f?.id || ''),
    name: String(f?.name || '').trim(),
    category: VALID_CATEGORIES.includes(f?.category) ? f.category : 'other',
    icon: String(f?.icon || '📁').trim() || '📁'
  };
}

function getFolderById(folderId) {
  if (!folderId) return null;
  return folders.find(f => f.id === folderId) || null;
}

function populateEditFolderSelect(category, selectedId = '') {
  const sel = $('#editFolder');
  if (!sel) return;
  sel.replaceChildren();
  option(sel, '', '— Không thuộc thư mục (gốc danh mục) —');
  const catFolders = folders.filter(f => f.category === category);
  for (const fl of catFolders) {
    option(sel, fl.id, `${fl.icon} ${fl.name}`);
  }
  sel.value = catFolders.some(f => f.id === selectedId) ? selectedId : '';
}

function canonicalDoc(d) {
  const obj = {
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
  const folderId = String(d.folderId || '').trim();
  if (folderId) obj.folderId = folderId;
  const cp = String(d.contentPath || '').trim();
  if (cp) obj.contentPath = cp;
  const st = String(d.storage || '').trim();
  if (st) obj.storage = st;
  const driveFileId = String(d.driveFileId || '').trim();
  if (driveFileId) obj.driveFileId = driveFileId;
  const fileName = String(d.fileName || '').trim();
  if (fileName) obj.fileName = fileName;
  const mimeType = String(d.mimeType || '').trim();
  if (mimeType) obj.mimeType = mimeType;
  if (d.fileSize !== null && d.fileSize !== undefined && d.fileSize !== '' && Number(d.fileSize) > 0) {
    obj.fileSize = Number(d.fileSize);
  }
  const driveFolderPath = String(d.driveFolderPath || '').trim();
  if (driveFolderPath) obj.driveFolderPath = driveFolderPath;
  const shareMode = String(d.shareMode || '').trim();
  if (shareMode) obj.shareMode = shareMode;
  return obj;
}

function getDocStatus(doc) {
  const orig = originalDocs.find(x => x.id === doc.id);
  if (!orig) return 'added';
  const temp = temporary.get(doc.id);
  const tempArt = temporaryArticles.get(doc.id);
  if ((temp && temp.repoPath === doc.url) || (tempArt && tempArt.repoPath === doc.contentPath) || orig.url !== doc.url) return 'replaced';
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

  const activeLocalUrls = new Set();
  for (const d of docs) {
    if (d.url && !/^https?:\/\//i.test(d.url)) activeLocalUrls.add(d.url);
    if (d.contentPath && !/^https?:\/\//i.test(d.contentPath)) activeLocalUrls.add(d.contentPath);
  }
  const origLocalPaths = [];
  for (const d of originalDocs) {
    if (d.url && !/^https?:\/\//i.test(d.url)) origLocalPaths.push(d.url);
    if (d.contentPath && !/^https?:\/\//i.test(d.contentPath)) origLocalPaths.push(d.contentPath);
  }
  const obsoleteFiles = [...new Set(origLocalPaths.filter(u => !activeLocalUrls.has(u)))];

  const uploadFiles = [];
  for (const d of docs) {
    const temp = temporary.get(d.id);
    if (temp && temp.repoPath === d.url) {
      uploadFiles.push({ doc: d, ...temp });
    }
    const art = temporaryArticles.get(d.id);
    if (art && art.repoPath === d.contentPath && (!temp || temp.repoPath !== art.repoPath)) {
      uploadFiles.push({ doc: d, ...art });
    }
  }

  const foldersChanged = JSON.stringify(folders.map(canonicalFolder)) !== JSON.stringify(originalFolders.map(canonicalFolder));
  const total = added.length + edited.length + replaced.length + deleted.length + (foldersChanged ? 1 : 0);
  return { added, edited, replaced, deleted, obsoleteFiles, uploadFiles, foldersChanged, total };
}

function updateIdbDraftUI() {
  const box = $('#idbDraftBox');
  const info = $('#idbDraftInfo');
  if (!box || !info) return;
  const c = computeChanges();
  if (c.total > 0 && idbDraftSavedAt) {
    box.hidden = false;
    const when = new Date(idbDraftSavedAt).toLocaleString('vi-VN');
    info.textContent = `Đã tự động sao lưu ${c.total} thay đổi chưa đồng bộ vào IndexedDB lúc ${when}. Bản nháp sẽ vẫn còn khi tải lại trang và sẽ tự xóa sau khi đồng bộ thành công lên GitHub.`;
  } else {
    box.hidden = true;
    info.textContent = '';
  }
}

async function saveDraft() {
  if (!ready) return;
  const changes = computeChanges();
  try { localStorage.removeItem(LEGACY_DRAFT_KEY); } catch {}
  try {
    if (changes.total > 0 && window.OncologyDraftDB) {
      idbDraftSavedAt = new Date().toISOString();
      await window.OncologyDraftDB.saveDraft({
        baseSignature,
        repository,
        driveRootFolderId,
        googleClientId,
        folders: folders.map(canonicalFolder),
        docs: docs.map(canonicalDoc)
      });
    } else if (window.OncologyDraftDB) {
      idbDraftSavedAt = null;
      await window.OncologyDraftDB.clearAll();
    }
  } catch {}
  updateIdbDraftUI();
}

async function clearDraftStorage() {
  idbDraftSavedAt = null;
  try { localStorage.removeItem(LEGACY_DRAFT_KEY); } catch {}
  try {
    if (window.OncologyDraftDB) await window.OncologyDraftDB.clearAll();
  } catch {}
  updateIdbDraftUI();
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

function setFieldCheck(selector, state, text) {
  const box = $(selector);
  if (!text) {
    box.hidden = true;
    box.textContent = '';
    box.className = 'field-check';
    return;
  }
  box.hidden = false;
  box.textContent = text;
  box.className = `field-check ${state || ''}`.trim();
}

function confirmAction({ title, message, note = '', okText = 'Xác nhận', danger = true, extraCheckboxLabel = '' }) {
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

    const extraWrap = $('#confirmDeleteDriveWrap');
    const extraCheck = $('#confirmDeleteDriveCheck');
    if (extraWrap && extraCheck) {
      extraCheck.checked = false;
      if (extraCheckboxLabel) {
        const span = extraWrap.querySelector('span');
        if (span) span.textContent = extraCheckboxLabel;
        extraWrap.hidden = false;
      } else {
        extraWrap.hidden = true;
      }
    }

    const okBtn = $('#confirmOk');
    const cancelBtn = $('#confirmCancel');
    okBtn.textContent = okText;
    okBtn.className = danger ? 'danger' : 'primary';

    let settled = false;
    const finish = confirmed => {
      if (settled) return;
      settled = true;
      const extraChecked = Boolean(extraCheckboxLabel && extraCheck && extraCheck.checked);
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(extraCheckboxLabel ? { confirmed, extraChecked } : confirmed);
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

// --- Link Checker ---

async function probeUrl(url, mode = 'no-cors', method = 'HEAD', timeoutMs = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method, mode, cache: 'no-store', signal: ctrl.signal });
    return { ok: true, status: res.status, opaque: res.type === 'opaque', res };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Hết thời gian chờ' : 'Không thể kết nối' };
  } finally {
    clearTimeout(timer);
  }
}

async function checkDocumentLink(doc) {
  const url = String(doc.url || '').trim();
  if (!url) {
    return { state: 'empty', message: 'Chưa gắn tệp hoặc liên kết' };
  }

  const temp = temporary.get(doc.id);
  if (temp && temp.repoPath === url) {
    return { state: 'warn', message: `GitHub: Tệp nháp mới (${url}) — chưa đẩy lên repository` };
  }

  const storage = detectStorage(url);
  if (storage === 'gdrive') {
    const gd = parseGoogleDrive(url);
    if (!gd || gd.invalid) {
      return { state: 'error', message: 'Google Drive: Đường dẫn không chứa File ID hợp lệ' };
    }
    if (gd.isFolder) {
      return { state: 'warn', message: 'Google Drive: Đây là liên kết thư mục (mở tab mới, không xem trước tệp đơn lẻ)' };
    }
    const probe = await probeUrl(gd.viewUrl, 'no-cors', 'GET', 5000);
    if (probe.ok) {
      return { state: 'ok', message: `Google Drive: Hợp lệ (ID: ${gd.id.slice(0, 10)}…) · Hỗ trợ xem trước & tải xuống` };
    }
    return { state: 'warn', message: `Google Drive: Cấu trúc hợp lệ (ID: ${gd.id.slice(0, 10)}…), chưa kiểm tra được mạng từ trình duyệt` };
  }

  if (storage === 'github' && !/^https?:\/\//i.test(url)) {
    if (!isSafeLocalPath(url)) {
      return { state: 'error', message: `GitHub: Đường dẫn nội bộ không an toàn (${url})` };
    }
    let probe = await probeUrl(url, 'same-origin', 'HEAD', 5000);
    if (probe.ok && probe.status === 405) {
      probe = await probeUrl(url, 'same-origin', 'GET', 5000);
    }
    if (probe.ok && probe.status >= 200 && probe.status < 400) {
      return { state: 'ok', message: `GitHub: Tệp tồn tại (HTTP ${probe.status})` };
    }
    if (probe.ok) {
      return { state: 'error', message: `GitHub: Không tìm thấy tệp trên máy chủ (HTTP ${probe.status})` };
    }
    return { state: 'error', message: `GitHub: Lỗi kiểm tra tệp (${probe.error})` };
  }

  const valid = validateUrlInput(url);
  if (!valid.ok) {
    return { state: 'error', message: valid.error };
  }
  const probe = await probeUrl(url, 'no-cors', 'GET', 5000);
  if (probe.ok) {
    return { state: 'ok', message: 'HTTPS: Cấu trúc hợp lệ và có phản hồi mạng' };
  }
  return { state: 'warn', message: 'HTTPS: Cấu trúc hợp lệ, không thể xác minh mạng trực tiếp từ trình duyệt' };
}

async function checkAllLinks() {
  const btn = $('#checkAllLinksBtn');
  btn.disabled = true;
  btn.textContent = 'Đang kiểm tra…';
  linkCheckResults.clear();

  const summary = { ok: 0, warn: 0, error: 0, empty: 0 };
  await Promise.all(docs.map(async d => {
    const res = await checkDocumentLink(d);
    linkCheckResults.set(d.id, res);
    summary[res.state] = (summary[res.state] || 0) + 1;
  }));

  btn.disabled = false;
  btn.textContent = '🔍 Kiểm tra liên kết';

  const box = $('#linkCheckSummary');
  box.replaceChildren(
    el('strong', `Kết quả kiểm tra ${docs.length} tài liệu:`),
    el('span', `✓ ${summary.ok} hợp lệ`, 'link-pill ok'),
    el('span', `⚠ ${summary.warn} cảnh báo`, 'link-pill warn'),
    el('span', `✕ ${summary.error} lỗi`, 'link-pill error'),
    el('span', `○ ${summary.empty} chưa gắn nguồn`, 'link-pill empty')
  );
  box.hidden = false;

  renderAdminList();
  showStatus(`Đã kiểm tra liên kết cho ${docs.length} tài liệu (${summary.ok} hợp lệ, ${summary.error} lỗi, ${summary.warn} cảnh báo, ${summary.empty} chưa gắn nguồn).`, summary.error > 0);
}

// --- Secure GitHub REST API (Runtime-only PAT) ---

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const idx = dataUrl.indexOf(',');
      resolve(idx >= 0 ? dataUrl.slice(idx + 1) : '');
    };
    reader.onerror = () => reject(Error('Không đọc được nội dung tệp.'));
    reader.readAsDataURL(file);
  });
}

function encodeRepoPath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function ghRequest(endpoint, token, options = {}) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { ok: res.ok, status: res.status, data: json };
}

// --- Local Server Direct Save Helpers (when running via python3 server.py) ---

async function detectLocalServer() {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname)) return false;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1500);
    const r = await fetch('/api/local-status', { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    if (!r.ok) return false;
    const data = await r.json();
    return Boolean(data && data.ok);
  } catch {
    return false;
  }
}

async function localUploadFile(repoPath, file) {
  const contentBase64 = await fileToBase64(file);
  const r = await fetch('/api/local-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: repoPath, contentBase64 })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) {
    throw Error(data.error || `Lỗi lưu tệp cục bộ (HTTP ${r.status})`);
  }
  return data;
}

async function localExtractArticle(articlePath, file) {
  const contentBase64 = await fileToBase64(file);
  const r = await fetch('/api/local-extract-article', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ articlePath, filename: file.name, contentBase64 })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) {
    throw Error(data.error || `Lỗi trích xuất nguyên văn (HTTP ${r.status})`);
  }
  return data;
}

function buildDocumentsPayload(repoOverride = '') {
  const rootId = extractDriveFolderId($('#driveRootInput')?.value || driveRootFolderId) || DEFAULT_DRIVE_ROOT_ID;
  const clientId = String($('#driveClientIdInput')?.value || googleClientId || '').trim();
  driveRootFolderId = rootId;
  googleClientId = clientId;
  driveFolder = `https://drive.google.com/drive/folders/${rootId}?usp=drive_link`;
  return {
    repository: repoOverride || repository || defaultRepoUrl(),
    driveFolder,
    driveRootFolderId: rootId,
    googleClientId: clientId,
    folders: folders.map(canonicalFolder),
    documents: docs.map(canonicalDoc)
  };
}

async function localSaveDocumentsJson() {
  const payload = buildDocumentsPayload();
  const r = await fetch('/api/local-save-json', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) {
    throw Error(data.error || `Lỗi lưu data/documents.json (HTTP ${r.status})`);
  }
  originalDocs = clone(payload.documents);
  originalFolders = clone(payload.folders);
  baseSignature = JSON.stringify({ docs: originalDocs, folders: originalFolders });
  await clearDraftStorage();
  return data;
}

function syncDriveFolderLinks() {
  const rootId = extractDriveFolderId(driveRootFolderId) || DEFAULT_DRIVE_ROOT_ID;
  const href = safeURL(driveFolder || `https://drive.google.com/drive/folders/${rootId}?usp=drive_link`) || DEFAULT_DRIVE_FOLDER;
  for (const sel of ['#openDriveFolder', '#adminDriveLink']) {
    const link = $(sel);
    if (link) link.href = href;
  }
}

function updateDriveStatusUI() {
  const connected = Boolean(window.OncologyDrive?.isConnected());
  const sess = window.OncologyDrive?.getSession();
  const discBtn = $('#driveDisconnectBtn');
  if (discBtn) discBtn.hidden = !connected;

  const badge = $('#driveAuthBadge');
  if (badge) {
    badge.hidden = !connected;
    if (connected) {
      badge.textContent = sess?.userEmail ? `✓ Drive (${sess.userEmail})` : '✓ Google Drive';
    }
  }
  updateUploadTargetUI();
}

async function connectGoogleDrive() {
  if (!window.OncologyDrive) {
    setFieldCheck('#driveAuthStatus', 'error', 'Không tải được mô-đun Google Drive (assets/drive.js).');
    return;
  }
  const clientId = String($('#driveClientIdInput')?.value || '').trim();
  const scope = String($('#driveScopeSelect')?.value || 'https://www.googleapis.com/auth/drive.file');
  const rootRaw = String($('#driveRootInput')?.value || '').trim();
  const rootId = extractDriveFolderId(rootRaw) || DEFAULT_DRIVE_ROOT_ID;

  if (!clientId) {
    setFieldCheck('#driveAuthStatus', 'error', 'Vui lòng nhập Google OAuth 2.0 Client ID (xem docs/GOOGLE_DRIVE_SETUP.md).');
    $('#driveClientIdInput')?.focus();
    return;
  }

  const btn = $('#driveConnectBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang mở đăng nhập Google…';
  }
  setFieldCheck('#driveAuthStatus', '', 'Đang xác thực Google OAuth 2.0 (token chỉ lưu tạm trong RAM)…');

  try {
    const sess = await window.OncologyDrive.connect({ clientId, scope });
    googleClientId = clientId;
    driveRootFolderId = rootId;
    driveFolder = `https://drive.google.com/drive/folders/${rootId}?usp=drive_link`;
    syncDriveFolderLinks();
    const who = sess?.userEmail ? `${sess.userName ? sess.userName + ' · ' : ''}${sess.userEmail}` : 'Tài khoản Google';
    const scopeShort = scope.endsWith('/drive.file') ? 'drive.file (tối thiểu)' : 'drive';
    setFieldCheck('#driveAuthStatus', 'ok', `✓ Đã kết nối Google Drive (${who}) · Scope: ${scopeShort} · Thư mục gốc: ${rootId}.`);
    updateDriveStatusUI();
    updateBadgesAndBanner();
  } catch (err) {
    setFieldCheck('#driveAuthStatus', 'error', `Kết nối Google Drive thất bại: ${err.message}`);
    updateDriveStatusUI();
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '☁ Kết nối Google Drive';
    }
  }
}

function disconnectGoogleDrive() {
  window.OncologyDrive?.disconnect();
  setFieldCheck('#driveAuthStatus', '', 'Đã ngắt kết nối Google Drive và thu hồi access token khỏi bộ nhớ phiên.');
  updateDriveStatusUI();
  updateBadgesAndBanner();
}

function updateUploadTargetUI() {
  const textEl = $('#uploadTargetText');
  const driveBtn = $('#inlineConnectDriveBtn');
  const ghBtn = $('#inlineConnectGithubBtn');
  if (!textEl) return;

  const driveOk = Boolean(window.OncologyDrive?.isConnected());
  const ghOk = Boolean(ghAuth?.canPush);

  if (driveBtn) driveBtn.hidden = driveOk;
  if (ghBtn) ghBtn.hidden = localServerAvailable || ghOk;

  const parts = [];
  if (driveOk) {
    const sess = window.OncologyDrive.getSession();
    parts.push(`✓ Google Drive đã kết nối${sess?.userEmail ? ` (${sess.userEmail})` : ''}`);
  } else {
    parts.push('○ Google Drive chưa kết nối');
  }
  if (localServerAvailable) {
    parts.push('✓ Máy chủ cục bộ (server.py) sẵn sàng ghi data/documents.json');
  } else if (ghOk) {
    parts.push(`✓ GitHub đã xác thực (@${ghAuth.login})`);
  } else {
    parts.push('○ GitHub chưa xác thực (bản nháp lưu an toàn bằng IndexedDB)');
  }
  textEl.textContent = parts.join(' · ');
}

async function connectGithub() {
  const repoRaw = $('#ghRepoInput').value.trim();
  const branch = $('#ghBranchInput').value.trim() || 'main';
  const token = $('#ghTokenInput').value.trim();

  const parsed = parseGithubRepoUrl(repoRaw);
  if (!parsed) {
    setFieldCheck('#ghAuthStatus', 'error', 'URL repository GitHub không hợp lệ (ví dụ: https://github.com/DrTun-ng/Oncology-library).');
    return;
  }
  if (!/^[a-zA-Z0-9._/-]+$/.test(branch)) {
    setFieldCheck('#ghAuthStatus', 'error', 'Tên nhánh không hợp lệ.');
    return;
  }
  if (!token) {
    setFieldCheck('#ghAuthStatus', 'error', 'Vui lòng nhập Fine-grained Personal Access Token để xác thực.');
    return;
  }

  const btn = $('#ghConnectBtn');
  btn.disabled = true;
  btn.textContent = 'Đang xác thực…';
  setFieldCheck('#ghAuthStatus', '', 'Đang kiểm tra token và quyền truy cập repository với GitHub API…');

  try {
    const repoRes = await ghRequest(`/repos/${parsed.owner}/${parsed.repo}`, token);
    if (!repoRes.ok) {
      if (repoRes.status === 401) {
        throw Error('Token không hợp lệ hoặc đã hết hạn (HTTP 401).');
      }
      if (repoRes.status === 404 || repoRes.status === 403) {
        throw Error(`Token không có quyền truy cập ${parsed.owner}/${parsed.repo} (HTTP ${repoRes.status}). Hãy chọn đúng repository này trong mục Repository access của Fine-grained PAT.`);
      }
      throw Error(repoRes.data?.message || `Không truy cập được repository (HTTP ${repoRes.status})`);
    }

    const contentsRes = await ghRequest(`/repos/${parsed.owner}/${parsed.repo}/contents/data/documents.json?ref=${encodeURIComponent(branch)}`, token);
    if (!contentsRes.ok && contentsRes.status !== 404) {
      throw Error(`Token chưa có quyền đọc/ghi Contents trên nhánh ${branch} (HTTP ${contentsRes.status}). Hãy bật quyền Contents: Read and write.`);
    }

    // Optional /user call (repo-scoped Fine-grained PATs may legitimately receive 403 here)
    let login = parsed.owner;
    const userRes = await ghRequest('/user', token);
    if (userRes.ok && userRes.data?.login) {
      login = userRes.data.login;
    }

    const perms = repoRes.data?.permissions;
    const canPush = perms
      ? Boolean(perms.push || perms.admin || perms.maintain)
      : true;

    ghAuth = {
      token,
      login,
      owner: parsed.owner,
      repo: parsed.repo,
      branch,
      canPush
    };
    remoteJsonSha = contentsRes.ok ? (contentsRes.data?.sha || null) : null;
    repository = parsed.url;
    // Clear token from DOM input immediately; keep only in runtime memory
    $('#ghTokenInput').value = '';

    if (canPush) {
      setFieldCheck('#ghAuthStatus', 'ok', `✓ Đã xác thực @${ghAuth.login} trên ${ghAuth.owner}/${ghAuth.repo} (nhánh ${ghAuth.branch}) · Sẵn sàng tải tệp và cập nhật trực tiếp lên GitHub.`);
    } else {
      setFieldCheck('#ghAuthStatus', 'warn', `Đã xác thực @${ghAuth.login}, nhưng token chỉ có quyền đọc trên ${ghAuth.owner}/${ghAuth.repo}. Hãy cấp quyền Contents: Read and write.`);
    }
    renderSyncPanel();
    updateBadgesAndBanner();
    updateUploadTargetUI();
  } catch (err) {
    ghAuth = null;
    setFieldCheck('#ghAuthStatus', 'error', `Xác thực thất bại: ${err.message}`);
    renderSyncPanel();
    updateBadgesAndBanner();
    updateUploadTargetUI();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Xác thực GitHub';
  }
}

function disconnectGithub() {
  ghAuth = null;
  remoteJsonSha = null;
  $('#ghTokenInput').value = '';
  setFieldCheck('#ghAuthStatus', '', 'Đã đăng xuất và xóa token khỏi bộ nhớ phiên.');
  setFieldCheck('#ghPublishLog', '', '');
  renderSyncPanel();
  updateBadgesAndBanner();
  updateUploadTargetUI();
}

async function ghGetSha(owner, repo, path, branch, token) {
  const r = await ghRequest(`/repos/${owner}/${repo}/contents/${encodeRepoPath(path)}?ref=${encodeURIComponent(branch)}`, token);
  if (r.ok) return r.data?.sha || null;
  if (r.status === 404) return null;
  throw Error(`Lỗi đọc ${path}: ${r.data?.message || r.status}`);
}

async function ghPutFile(owner, repo, path, branch, token, contentBase64, message) {
  const sha = await ghGetSha(owner, repo, path, branch, token);
  const body = { message, content: contentBase64, branch };
  if (sha) body.sha = sha;
  const r = await ghRequest(`/repos/${owner}/${repo}/contents/${encodeRepoPath(path)}`, token, {
    method: 'PUT',
    body: JSON.stringify(body)
  });
  if (!r.ok) {
    throw Error(`Lỗi ghi ${path}: ${r.data?.message || r.status}`);
  }
  return r.data;
}

async function ghDeleteFile(owner, repo, path, branch, token, message) {
  const sha = await ghGetSha(owner, repo, path, branch, token);
  if (!sha) return null;
  const r = await ghRequest(`/repos/${owner}/${repo}/contents/${encodeRepoPath(path)}`, token, {
    method: 'DELETE',
    body: JSON.stringify({ message, sha, branch })
  });
  if (!r.ok) {
    throw Error(`Lỗi xóa ${path}: ${r.data?.message || r.status}`);
  }
  return r.data;
}

async function ghPutDocumentsJsonWithConflictCheck(payloadStr, commitMsg) {
  if (!ghAuth?.canPush) {
    throw Error('Chưa xác thực GitHub với quyền ghi (Contents: Read and write).');
  }
  const latestSha = await ghGetSha(ghAuth.owner, ghAuth.repo, 'data/documents.json', ghAuth.branch, ghAuth.token);
  if (remoteJsonSha && latestSha && latestSha !== remoteJsonSha) {
    const overwrite = await confirmAction({
      title: 'Phát hiện xung đột data/documents.json trên GitHub',
      message: 'Tệp data/documents.json trên GitHub đã thay đổi từ một phiên hoặc thiết bị khác kể từ lúc bạn kết nối.',
      note: 'Chọn "Hủy" để tải lại trang và tránh ghi đè dữ liệu của phiên khác, hoặc chọn "Ghi đè bằng bản hiện tại" nếu bạn chắc chắn muốn áp dụng danh mục đang mở.',
      okText: 'Ghi đè bằng bản hiện tại',
      danger: true
    });
    if (!overwrite) {
      throw Error('Đã hủy ghi do phát hiện xung đột phiên bản trên GitHub. Hãy tải lại trang để đồng bộ bản mới nhất.');
    }
  }
  const body = {
    message: commitMsg,
    content: utf8ToBase64(payloadStr),
    branch: ghAuth.branch
  };
  if (latestSha) body.sha = latestSha;
  const r = await ghRequest(`/repos/${ghAuth.owner}/${ghAuth.repo}/contents/data/documents.json`, ghAuth.token, {
    method: 'PUT',
    body: JSON.stringify(body)
  });
  if (!r.ok) {
    throw Error(`Lỗi ghi data/documents.json: ${r.data?.message || r.status}`);
  }
  remoteJsonSha = r.data?.content?.sha || latestSha || null;
  return r.data;
}

async function publishToGithub() {
  if (!ghAuth || !ghAuth.canPush) {
    setFieldCheck('#ghPublishLog', 'error', 'Cần xác thực GitHub với token có quyền ghi (Contents: Read and write) trước khi đẩy thay đổi.');
    return;
  }
  const c = computeChanges();
  if (!c.total) {
    setFieldCheck('#ghPublishLog', 'warn', 'Hiện không có thay đổi nào cần đẩy lên GitHub.');
    return;
  }

  // Enforce architecture rule: never push duplicate binary files to GitHub
  const forbiddenBinary = c.uploadFiles.find(item => {
    const ext = (item.name.split('.').pop() || '').toLowerCase();
    return !GITHUB_ALLOWED_EXTS.has(ext);
  });
  if (forbiddenBinary) {
    setFieldCheck('#ghPublishLog', 'error', `Không đẩy tệp nhị phân "${forbiddenBinary.name}" lên GitHub. Hãy lưu tệp PDF/Word/PPT/Excel/Video lên Google Drive.`);
    return;
  }

  const deleteObs = $('#ghDeleteObsoleteCheck').checked;
  const commitMsg = $('#ghCommitMsg').value.trim() || 'Update Oncology-Library documents.json';
  const confirmed = await confirmAction({
    title: 'Xác nhận đồng bộ lên GitHub',
    message: `Đồng bộ ${c.total} thay đổi (${c.uploadFiles.length} tệp Markdown/công cụ và data/documents.json${deleteObs && c.obsoleteFiles.length ? `, xóa ${c.obsoleteFiles.length} tệp cũ` : ''}) lên ${ghAuth.owner}/${ghAuth.repo} (${ghAuth.branch})?`,
    note: 'Hệ thống sẽ tự kiểm tra xung đột (sha) trước khi ghi data/documents.json. GitHub Pages sẽ cập nhật sau ít phút.',
    okText: 'Đồng bộ lên GitHub',
    danger: false
  });
  if (!confirmed) return;

  const btn = $('#ghPublishBtn');
  btn.disabled = true;
  btn.textContent = 'Đang đồng bộ…';

  try {
    for (const item of c.uploadFiles) {
      setFieldCheck('#ghPublishLog', '', `Đang tải lên ${item.repoPath}…`);
      const b64 = await fileToBase64(item.file);
      await ghPutFile(ghAuth.owner, ghAuth.repo, item.repoPath, ghAuth.branch, ghAuth.token, b64, `${commitMsg} (${item.repoPath})`);
    }

    if (deleteObs) {
      for (const oldPath of c.obsoleteFiles) {
        setFieldCheck('#ghPublishLog', '', `Đang xóa tệp cũ ${oldPath}…`);
        await ghDeleteFile(ghAuth.owner, ghAuth.repo, oldPath, ghAuth.branch, ghAuth.token, `${commitMsg} (remove ${oldPath})`);
      }
    }

    setFieldCheck('#ghPublishLog', '', 'Đang kiểm tra xung đột và cập nhật data/documents.json…');
    const payload = JSON.stringify(buildDocumentsPayload(`https://github.com/${ghAuth.owner}/${ghAuth.repo}`), null, 2) + '\n';
    const jsonRes = await ghPutDocumentsJsonWithConflictCheck(payload, commitMsg);

    for (const id of [...temporary.keys()]) revokeTemp(id);
    temporaryArticles.clear();
    deletedStack.length = 0;
    originalDocs = clone(docs.map(canonicalDoc));
    originalFolders = clone(folders.map(canonicalFolder));
    baseSignature = JSON.stringify({ docs: originalDocs, folders: originalFolders });
    await clearDraftStorage();

    filters();
    render();
    const shortSha = jsonRes?.commit?.sha ? jsonRes.commit.sha.slice(0, 7) : '';
    setFieldCheck('#ghPublishLog', 'ok', `✓ Đã đồng bộ thành công lên ${ghAuth.owner}/${ghAuth.repo} (${ghAuth.branch})${shortSha ? ` · commit ${shortSha}` : ''}.`);
    showStatus('Đã đồng bộ data/documents.json lên GitHub thành công! Tài liệu sẽ bền vững sau khi tải lại trang hoặc mở từ thiết bị khác.');
  } catch (err) {
    await saveDraft();
    setFieldCheck('#ghPublishLog', 'error', `Đồng bộ GitHub thất bại (bản nháp đã được giữ an toàn trong IndexedDB): ${err.message}`);
    showStatus(`Đồng bộ GitHub thất bại: ${err.message}`, true);
  } finally {
    btn.textContent = '↑ Đồng bộ lên GitHub';
    renderSyncPanel();
  }
}

// --- Navigation & Filters Setup ---

option($('#adminCatFilter'), '', 'Tất cả danh mục');
for (const [id, label, icon] of cats) {
  const a = el('a', `${icon}   ${label}`, 'navbtn');
  if (id === 'calculators') {
    a.href = 'calculators.html#/hyponatremia';
  } else {
    a.href = '#' + id;
    a.dataset.page = id;
  }
  $('#nav').append(a);
  if (id !== 'home') {
    option($('#editcat'), id, label);
    option($('#adminCatFilter'), id, label);
    if ($('#folderCatSelect')) option($('#folderCatSelect'), id, label);
  }
}

function populateStorageFilter() {
  const s = $('#storage');
  const old = s.value;
  s.replaceChildren();
  option(s, '', 'Tất cả vị trí');
  option(s, 'github', 'GitHub');
  option(s, 'gdrive', 'Google Drive');
  option(s, 'external', 'Liên kết ngoài');
  option(s, 'none', 'Chưa gắn nguồn');
  if (['', 'github', 'gdrive', 'external', 'none'].includes(old)) s.value = old;
}

function filters() {
  populateStorageFilter();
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

  const localBadge = $('#localModeBadge');
  if (localBadge) localBadge.hidden = !localServerAvailable;

  const driveBadge = $('#driveAuthBadge');
  if (driveBadge) {
    const driveOk = Boolean(window.OncologyDrive?.isConnected());
    const sess = window.OncologyDrive?.getSession();
    driveBadge.hidden = !driveOk;
    if (driveOk) {
      driveBadge.textContent = sess?.userEmail ? `✓ Drive (${sess.userEmail})` : '✓ Google Drive';
    }
  }

  const authBadge = $('#authBadge');
  authBadge.hidden = !ghAuth;
  if (ghAuth) {
    authBadge.textContent = ghAuth.canPush ? `✓ GitHub @${ghAuth.login}` : `GitHub @${ghAuth.login} (chỉ đọc)`;
  }

  // Top-right header status icons & quick sync button
  const hDrive = $('#headerDriveBtn');
  if (hDrive) {
    const driveOk = Boolean(window.OncologyDrive?.isConnected());
    const sess = window.OncologyDrive?.getSession();
    hDrive.classList.toggle('connected', driveOk);
    hDrive.title = driveOk
      ? `Google Drive: Đã kết nối${sess?.userEmail ? ` (${sess.userEmail})` : ''} — bấm để quản lý`
      : 'Google Drive: Chưa kết nối — bấm để kết nối OAuth 2.0';
  }

  const hGh = $('#headerGhBtn');
  if (hGh) {
    const ghConnected = Boolean(ghAuth);
    const ghWrite = Boolean(ghAuth?.canPush);
    hGh.classList.toggle('connected', ghConnected && ghWrite);
    hGh.classList.toggle('readonly', ghConnected && !ghWrite);
    hGh.title = ghConnected
      ? `GitHub: Đã kết nối @${ghAuth.login} (${ghWrite ? 'có quyền ghi' : 'chỉ đọc'}) — bấm để quản lý`
      : 'GitHub: Chưa kết nối — bấm để nhập Fine-grained PAT';
  }

  const hSync = $('#headerQuickSyncBtn');
  const hSyncTxt = $('#headerQuickSyncText');
  if (hSync && hSyncTxt) {
    hSync.classList.toggle('has-pending', c.total > 0);
    hSyncTxt.textContent = c.total > 0 ? `Đồng bộ (${c.total})` : 'Đồng bộ';
    hSync.title = c.total > 0
      ? (ghAuth?.canPush
        ? `Đồng bộ ngay ${c.total} thay đổi lên GitHub`
        : `Có ${c.total} thay đổi chưa đồng bộ — bấm để kết nối GitHub và đẩy lên`)
      : 'Đồng bộ nhanh lên GitHub (hiện đã khớp bản gốc)';
  }

  const banner = $('#draftBanner');
  const showBanner = adminMode || c.total > 0;
  banner.hidden = !showBanner;
  if (showBanner) {
    $('#draftTitle').textContent = adminMode
      ? 'Chế độ quản trị nhanh đang bật'
      : 'Đang xem bản nháp quản trị cục bộ';
    $('#draftSummary').textContent = c.total
      ? `Có ${c.total} thay đổi chưa công bố (${parts.join(' · ')}). Đẩy trực tiếp lên GitHub hoặc xuất documents.json.`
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

const HOME_TILES = [
  { id: 'lectures', title: 'Bài giảng chuyên môn', icon: '📘', href: '#lectures', cover: 'assets/covers/lectures.jpg' },
  { id: 'trials', title: 'Landmark Trials', icon: '📕', href: '#trials', cover: 'assets/covers/trials.jpg' },
  { id: 'guidelines', title: 'Clinical Guidelines', icon: '📗', href: '#guidelines', cover: 'assets/covers/guidelines.jpg' },
  { id: 'protocols', title: 'Radiotherapy', icon: '📙', href: '#protocols', cover: 'assets/covers/protocols.jpg' },
  { id: 'calculators', title: 'Calculators', icon: '📓', href: 'calculators.html#/hyponatremia', cover: 'assets/covers/calculators.jpg', badge: '4 chuyên đề' },
  { id: 'other', title: 'Khác', icon: '📒', href: '#other', cover: 'assets/covers/other.jpg' }
];

let featuredExpanded = false;
let viewMode = 'icon';
let filtersOpen = false;

try {
  const savedView = localStorage.getItem('oncology-view-mode');
  if (savedView === 'list' || savedView === 'icon') viewMode = savedView;
  if (localStorage.getItem('oncology-filters-open') === '1') filtersOpen = true;
} catch {}

function countActiveFilters() {
  let n = 0;
  for (const id of ['search', 'type', 'storage', 'specialty', 'year']) {
    if ($('#' + id)?.value?.trim()) n++;
  }
  return n;
}

function updateCatalogToolbarUI() {
  const listBtn = $('#viewListBtn');
  const iconBtn = $('#viewIconBtn');
  const itemsEl = $('#items');
  if (listBtn && iconBtn) {
    listBtn.classList.toggle('active', viewMode === 'list');
    listBtn.setAttribute('aria-pressed', String(viewMode === 'list'));
    iconBtn.classList.toggle('active', viewMode === 'icon');
    iconBtn.setAttribute('aria-pressed', String(viewMode === 'icon'));
  }
  if (itemsEl) {
    itemsEl.classList.toggle('view-list', viewMode === 'list');
    itemsEl.classList.toggle('view-icon', viewMode === 'icon');
  }

  const panel = $('#filtersPanel');
  const toggleBtn = $('#filterToggleBtn');
  const activeCount = countActiveFilters();
  if (panel) panel.hidden = !filtersOpen;
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', String(filtersOpen));
    toggleBtn.classList.toggle('active', filtersOpen || activeCount > 0);
    const badge = activeCount > 0 ? ` (${activeCount})` : '';
    toggleBtn.textContent = filtersOpen ? `🔍 Ẩn tìm kiếm${badge} ▴` : `🔍 Tìm kiếm & lọc${badge} ▾`;
  }
}

function renderHomeGrid() {
  const grid = $('#homeGrid');
  if (grid) {
    grid.replaceChildren();
    for (const t of HOME_TILES) {
      const a = el('a', undefined, 'notion-card');
      a.href = t.href;

      const coverWrap = el('div', undefined, 'notion-card-cover');
      const img = el('img');
      img.src = t.cover;
      img.alt = t.title;
      img.loading = 'lazy';
      coverWrap.append(img);

      const foot = el('div', undefined, 'notion-card-foot');
      const label = el('span', undefined, 'notion-card-label');
      label.append(el('span', t.icon, 'notion-card-ico'), el('span', t.title));
      const count = docs.filter(d => d.category === t.id).length;
      const countText = t.badge || (count > 0 ? `${count} bài` : '');
      foot.append(label);
      if (countText) foot.append(el('span', countText, 'notion-card-count'));

      a.append(coverWrap, foot);
      grid.append(a);
    }
  }

  const fBox = $('#featuredBox');
  if (fBox) {
    fBox.replaceChildren();
    const h = el('h3', undefined, 'featured-title');
    h.append(el('span', '📒'), document.createTextNode('Bài viết nổi bật'));
    fBox.append(h);

    const recent = [...docs].sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
    if (!recent.length) {
      fBox.append(el('p', 'Chưa có bài viết nào — các tài liệu bạn thêm trong mục Quản lý sẽ tự động hiển thị tại đây.', 'meta'));
      return;
    }

    const limit = featuredExpanded ? recent.length : 10;
    const list = el('div', undefined, 'featured-list');
    for (const d of recent.slice(0, limit)) {
      const row = el('a', undefined, 'featured-row');
      row.href = `#doc/${encodeURIComponent(d.id)}`;
      const left = el('span', undefined, 'featured-row-main');
      const ico = bookMeta(d.category).icon;
      left.append(el('span', ico), el('span', d.title, 'featured-row-title'));
      row.append(left, el('span', catLabel(d.category), 'meta'));
      list.append(row);
    }
    fBox.append(list);

    if (recent.length > 10) {
      const more = el('button', featuredExpanded ? '▾ Thu gọn' : `▸ Xem thêm (${recent.length - 10} bài)…`, 'featured-more');
      more.type = 'button';
      more.onclick = () => {
        featuredExpanded = !featuredExpanded;
        renderHomeGrid();
      };
      fBox.append(more);
    }
  }
}

function render() {
  renderHomeGrid();

  const currentFolder = activeFolderId ? getFolderById(activeFolderId) : null;
  if (activeFolderId && (!currentFolder || currentFolder.category !== page)) {
    activeFolderId = null;
  }

  const folderBar = $('#folderBar');
  if (folderBar) {
    if (page !== 'home' && activeFolderId && currentFolder) {
      folderBar.hidden = false;
      $('#folderBarTitle').textContent = `${currentFolder.icon} ${currentFolder.name}`;
    } else {
      folderBar.hidden = true;
    }
  }

  const newFolderBtn = $('#newFolderBtn');
  if (newFolderBtn) newFolderBtn.hidden = page === 'home' || Boolean(activeFolderId);

  const catFolders = page !== 'home' ? folders.filter(f => f.category === page) : [];
  const hasAnyFilter = countActiveFilters() > 0;

  const q = normalize($('#search').value).trim().split(/\s+/).filter(Boolean);
  const storageFilter = $('#storage').value;
  const filtered = docs
    .filter(d => {
      if (page !== 'home' && d.category !== page) return false;
      if (activeFolderId) {
        if (d.folderId !== activeFolderId) return false;
      } else if (!hasAnyFilter && d.folderId && catFolders.some(f => f.id === d.folderId)) {
        return false;
      }
      return (
        q.every(w => normalize([d.title, d.author, d.specialty, d.summary, storageInfo(detectStorage(d)).label, ...(d.keywords || [])].join(' ')).includes(w)) &&
        (!$('#type').value || d.format === $('#type').value) &&
        (!storageFilter || detectStorage(d) === storageFilter) &&
        (!$('#specialty').value || d.specialty === $('#specialty').value) &&
        (!$('#year').value || String(d.year) === $('#year').value)
      );
    })
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));

  const visibleFolders = (!activeFolderId && page !== 'home')
    ? catFolders.filter(fl => q.every(w => normalize(fl.name).includes(w)))
    : [];

  const folderCountNote = visibleFolders.length ? `${visibleFolders.length} thư mục · ` : '';
  $('#count').textContent = `${folderCountNote}${filtered.length} tài liệu phù hợp`;
  updateCatalogToolbarUI();

  const area = $('#items');
  area.replaceChildren();

  for (const fl of visibleFolders) {
    const flCount = docs.filter(d => d.category === page && d.folderId === fl.id).length;
    const enterFolder = () => {
      activeFolderId = fl.id;
      render();
    };
    if (viewMode === 'list') {
      const row = el('article', undefined, 'folder-list-row');
      row.onclick = enterFolder;
      const left = el('div', undefined, 'doc-list-left');
      left.append(el('div', fl.icon || '📁', 'folder-list-glyph'));
      const info = el('div', undefined, 'doc-list-info');
      info.append(
        el('h3', fl.name, 'doc-list-title'),
        el('div', `${flCount} tài liệu trong thư mục`, 'meta')
      );
      left.append(info);

      const fActions = el('div', undefined, 'doc-list-actions');
      const openBtn = el('button', 'Mở thư mục →', 'primary');
      openBtn.type = 'button';
      openBtn.onclick = e => { e.stopPropagation(); enterFolder(); };
      const renBtn = el('button', '✎');
      renBtn.type = 'button';
      renBtn.title = 'Đổi tên thư mục';
      renBtn.onclick = e => { e.stopPropagation(); openFolderDialog(fl); };
      const delBtn = el('button', '✕', 'danger-ghost');
      delBtn.type = 'button';
      delBtn.title = 'Xóa thư mục';
      delBtn.onclick = e => { e.stopPropagation(); requestDeleteFolder(fl.id); };
      fActions.append(openBtn, renBtn, delBtn);

      row.append(left, fActions);
      area.append(row);
    } else {
      const card = el('article', undefined, 'folder-icon-card');
      card.onclick = enterFolder;
      const tile = el('div', undefined, 'folder-tile');
      tile.append(
        el('span', fl.icon || '📁', 'folder-tile-glyph'),
        el('span', `${flCount} tài liệu`, 'folder-tile-count')
      );
      const body = el('div', undefined, 'folder-icon-body');
      body.append(el('h3', fl.name, 'folder-icon-title'));
      const fActions = el('div', undefined, 'actions');
      const openBtn = el('button', 'Mở thư mục', 'primary');
      openBtn.type = 'button';
      openBtn.onclick = e => { e.stopPropagation(); enterFolder(); };
      const renBtn = el('button', '✎');
      renBtn.type = 'button';
      renBtn.title = 'Đổi tên thư mục';
      renBtn.onclick = e => { e.stopPropagation(); openFolderDialog(fl); };
      const delBtn = el('button', '✕', 'danger-ghost');
      delBtn.type = 'button';
      delBtn.title = 'Xóa thư mục';
      delBtn.onclick = e => { e.stopPropagation(); requestDeleteFolder(fl.id); };
      fActions.append(openBtn, renBtn, delBtn);
      body.append(fActions);
      card.append(tile, body);
      area.append(card);
    }
  }

  if (!filtered.length && !visibleFolders.length) {
    area.append(el('div', activeFolderId ? 'Thư mục này chưa có tài liệu nào. Bấm "＋ Thêm tài liệu vào đây" hoặc chuyển tài liệu vào thư mục này.' : 'Chưa có tài liệu trong mục này. Mở mục Quản lý để bổ sung tài liệu hoặc bấm "📁 ＋ Tạo thư mục".', 'empty'));
  }

  for (const d of filtered) {
    const stKey = detectStorage(d);
    const sInfo = storageInfo(stKey);
    const bMeta = bookMeta(d.category);
    const temp = temporary.get(d.id);
    const resolvedUrl = safeURL((temp && temp.repoPath === d.url ? temp.url : '') || d.url);
    const hasReadable = Boolean(resolvedUrl || d.contentPath || temporaryArticles.has(d.id));
    const gd = parseGoogleDrive(d.url);
    const openDoc = () => {
      if (hasReadable) location.hash = `#doc/${encodeURIComponent(d.id)}`;
    };

    const actions = el('div', undefined, viewMode === 'list' ? 'doc-list-actions' : 'actions');
    if (hasReadable) {
      const b = el('button', d.contentPath || d.format === 'Markdown' ? 'Đọc toàn văn' : 'Mở tài liệu', 'primary');
      b.type = 'button';
      b.onclick = openDoc;
      actions.append(b);

      if (gd && !gd.isFolder && gd.downloadUrl) {
        const dl = el('a', '⬇ Tải');
        dl.href = gd.downloadUrl;
        dl.target = '_blank';
        dl.rel = 'noopener noreferrer';
        dl.title = 'Tải tệp gốc từ Google Drive';
        actions.append(dl);
      } else if (resolvedUrl) {
        const isExternal = /^https?:\/\//i.test(d.url || '');
        const a = el('a', isExternal ? 'Nguồn ↗' : '⬇ Tải');
        a.href = resolvedUrl;
        if (!isExternal) {
          a.download = (temp && temp.repoPath === d.url ? temp.name : d.url.split('/').pop()) || '';
        } else {
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        actions.append(a);
      }
    } else {
      actions.append(el('span', 'Chưa đính kèm', 'meta'));
    }

    if (catFolders.length > 0) {
      const moveBtn = el('button', '📁');
      moveBtn.type = 'button';
      moveBtn.title = 'Chuyển tài liệu vào thư mục';
      moveBtn.onclick = () => openMoveDocDialog(d.id);
      actions.append(moveBtn);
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

    const st = getDocStatus(d);
    const stInfo = statusChipInfo(st);

    if (viewMode === 'list') {
      const row = el('article', undefined, `doc-list-row ${bMeta.cls}`);
      const left = el('div', undefined, 'doc-list-left');
      const bookBadge = el('div', bMeta.icon, 'doc-list-book');
      bookBadge.title = `${catLabel(d.category)} · ${d.format}`;
      bookBadge.onclick = openDoc;

      const info = el('div', undefined, 'doc-list-info');
      const titleEl = el('h3', d.title, 'doc-list-title');
      titleEl.onclick = openDoc;

      const chips = el('div', undefined, 'chips');
      chips.append(el('span', d.format || '—', 'chip'));
      if (d.specialty) chips.append(el('span', d.specialty, 'chip'));
      chips.append(el('span', sInfo.chip, sInfo.cls));
      if (d.contentPath || d.format === 'Markdown') chips.append(el('span', '📄 Toàn văn', 'chip chip-added'));
      if (d.demo) chips.append(el('span', 'MINH HỌA', 'chip demo'));
      if (stInfo) chips.append(el('span', stInfo[0], stInfo[1]));

      const metaLine = el('div', [
        d.author || 'Chưa rõ tác giả',
        d.year || '',
        `Cập nhật ${d.updated || '—'}`
      ].filter(Boolean).join(' · '), 'meta');

      info.append(titleEl, chips, metaLine);
      left.append(bookBadge, info);
      row.append(left, actions);
      area.append(row);
    } else {
      const card = el('article', undefined, `doc-icon-card ${bMeta.cls}`);

      const tile = el('div', undefined, 'doc-book-tile');
      tile.onclick = openDoc;
      tile.append(
        el('span', d.format || '—', 'doc-book-fmt'),
        el('span', bMeta.icon, 'doc-book-glyph'),
        el('span', d.specialty || bMeta.label, 'doc-book-cat')
      );

      const body = el('div', undefined, 'doc-icon-body');
      const titleEl = el('h3', d.title, 'doc-icon-title');
      titleEl.onclick = openDoc;

      const chips = el('div', undefined, 'chips');
      chips.append(el('span', sInfo.chip, sInfo.cls));
      if (d.contentPath || d.format === 'Markdown') chips.append(el('span', '📄 Toàn văn', 'chip chip-added'));
      if (d.demo) chips.append(el('span', 'MINH HỌA', 'chip demo'));
      if (stInfo) chips.append(el('span', stInfo[0], stInfo[1]));

      const metaLine = el('div', [
        d.author || 'Chưa cung cấp tác giả',
        d.year || '',
        `Cập nhật ${d.updated || '—'}`
      ].filter(Boolean).join(' · '), 'meta');

      body.append(titleEl, chips, metaLine);
      if (d.summary) body.append(el('p', d.summary, 'doc-icon-summary'));
      body.append(actions);

      card.append(tile, body);
      area.append(card);
    }
  }

  updateBadgesAndBanner();
  if ($('#editor').open) {
    renderAdminList();
    renderReplaceSelect();
    renderSyncPanel();
  }
}

function route() {
  const hash = location.hash.slice(1);
  if (hash === 'calculators') {
    location.replace('calculators.html#/hyponatremia');
    return;
  }

  const hero = document.querySelector('.hero');
  const homeView = $('#homeView');
  const homeNavBtn = $('#homeNavBtn');
  const catalog = document.querySelector('.catalog');
  const reader = $('#readerView');

  if (hash.startsWith('doc/')) {
    const docId = decodeURIComponent(hash.slice(4));
    const doc = docs.find(d => d.id === docId);
    if (doc) {
      if (hero) hero.hidden = true;
      if (homeView) homeView.hidden = true;
      if (homeNavBtn) homeNavBtn.hidden = false;
      if (catalog) catalog.hidden = true;
      if (reader) reader.hidden = false;
      $('#crumb').textContent = `${catLabel(doc.category)} / ${doc.title}`;
      document.querySelectorAll('[data-page]').forEach(a => {
        const match = a.dataset.page === doc.category;
        a.classList.toggle('active', match);
        if (match) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      $('#sidebar').classList.remove('open');
      openReader(doc);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
  }

  const nextPage = cats.some(x => x[0] === hash) ? hash : 'home';
  if (nextPage !== page) activeFolderId = null;
  page = nextPage;
  lastListPage = page;
  const isHome = page === 'home';

  if (homeView) homeView.hidden = !isHome;
  if (homeNavBtn) homeNavBtn.hidden = isHome;
  if (hero) hero.hidden = isHome;
  if (catalog) catalog.hidden = isHome;
  if (reader) reader.hidden = true;

  const label = catLabel(page);
  $('#crumb').textContent = label;
  $('#heading').textContent = isHome ? 'Thư viện ung thư học' : label;
  $('#listtitle').textContent = 'Danh sách tài liệu';
  document.querySelectorAll('[data-page]').forEach(a => {
    a.classList.toggle('active', a.dataset.page === page);
    if (a.dataset.page === page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $('#sidebar').classList.remove('open');
  render();
}

// Safe Markdown renderer: headings, paragraphs, lists, pipe tables, blockquotes, hr, fenced code, inline formatting. Raw HTML is always text.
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

function splitTableRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').trim());
}

function markdown(text) {
  const root = el('div', undefined, 'markdown');
  const lines = text.split(/\r?\n/);
  let list = null;
  let code = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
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

    // Markdown pipe table
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:-]+(?:\|[\s:-]+)*\|\s*$/.test(lines[i + 1])) {
      list = null;
      const tbl = el('table');
      const thead = el('thead');
      const hr = el('tr');
      for (const cell of splitTableRow(line)) {
        const th = el('th');
        inline(th, cell);
        hr.append(th);
      }
      thead.append(hr);
      tbl.append(thead);
      i += 1; // skip separator line
      const tbody = el('tbody');
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) {
        i += 1;
        const tr = el('tr');
        for (const cell of splitTableRow(lines[i])) {
          const td = el('td');
          inline(td, cell);
          tr.append(td);
        }
        tbody.append(tr);
      }
      tbl.append(tbody);
      root.append(tbl);
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      list = null;
      root.append(el('hr'));
      continue;
    }

    if (/^>\s?(.*)$/.test(line)) {
      list = null;
      const bq = el('blockquote');
      inline(bq, line.replace(/^>\s?/, ''));
      root.append(bq);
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

    m = line.match(/^([-*+•]|\d+\.)\s+(.*)$/);
    if (m) {
      const tag = /^\d+\./.test(m[1]) ? 'ol' : 'ul';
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

async function openReader(d) {
  const sInfo = storageInfo(detectStorage(d));
  const chips = $('#readerChips');
  chips.replaceChildren();
  for (const t of [d.format, catLabel(d.category), d.specialty].filter(Boolean)) {
    chips.append(el('span', t, 'chip'));
  }
  chips.append(el('span', sInfo.chip, sInfo.cls));
  if (d.contentPath || d.format === 'Markdown') {
    chips.append(el('span', '📄 Toàn văn nguyên bản', 'chip chip-added'));
  }
  if (d.demo) chips.append(el('span', 'MINH HỌA', 'chip demo'));

  $('#readerTitle').textContent = d.title;
  const readerMetaParts = [
    d.author || 'Chưa cung cấp tác giả',
    d.year || 'Chưa rõ năm',
    `Cập nhật ${d.updated || '—'}`,
    `Nguồn: ${d.source || 'Chưa cung cấp'}`
  ];
  if (d.fileName) readerMetaParts.push(`Tệp: ${d.fileName}`);
  if (d.fileSize) readerMetaParts.push(formatBytes(d.fileSize));
  if (d.driveFolderPath) readerMetaParts.push(`Thư mục Drive: ${d.driveFolderPath}`);
  $('#readerMeta').textContent = readerMetaParts.join(' · ');

  const sumBox = $('#readerSummaryBox');
  if (d.summary || (d.keywords && d.keywords.length)) {
    sumBox.replaceChildren();
    if (d.summary) {
      const p = el('p');
      p.style.margin = '0';
      p.append(el('strong', 'Tóm tắt: '), document.createTextNode(d.summary));
      sumBox.append(p);
    }
    if (d.keywords && d.keywords.length) {
      const kw = el('div', `Từ khóa: ${d.keywords.join(' · ')}`, 'meta');
      kw.style.marginTop = d.summary ? '6px' : '0';
      sumBox.append(kw);
    }
    sumBox.hidden = false;
  } else {
    sumBox.hidden = true;
  }

  const actions = $('#readerActions');
  actions.replaceChildren();
  const temp = temporary.get(d.id);
  const resolvedUrl = safeURL((temp && temp.repoPath === d.url ? temp.url : '') || d.url);
  const gd = parseGoogleDrive(d.url);

  if (gd && !gd.isFolder && gd.downloadUrl) {
    const dl = el('a', '⬇ Tải tệp gốc từ Drive', 'primary');
    dl.href = gd.downloadUrl;
    dl.target = '_blank';
    dl.rel = 'noopener noreferrer';
    const open = el('a', '☁ Mở trên Drive ↗');
    open.href = gd.viewUrl;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    actions.append(dl, open);
  } else if (resolvedUrl) {
    const isExternal = /^https?:\/\//i.test(d.url || '');
    if (!isExternal) {
      const dl = el('a', '⬇ Tải tệp', 'primary');
      dl.href = resolvedUrl;
      dl.download = (temp && temp.repoPath === d.url ? temp.name : d.url.split('/').pop()) || '';
      actions.append(dl);
    } else {
      const open = el('a', 'Mở nguồn ↗', 'primary');
      open.href = resolvedUrl;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      actions.append(open);
    }
  }

  const printBtn = el('button', '🖨 In');
  printBtn.type = 'button';
  printBtn.onclick = () => window.print();
  actions.append(printBtn);

  if (adminMode) {
    const editBtn = el('button', '✎ Chỉnh sửa');
    editBtn.type = 'button';
    editBtn.onclick = () => openAdminAndEdit(d.id);
    actions.append(editBtn);
  }

  const body = $('#readerBody');
  body.replaceChildren();

  // Priority 1: Full verbatim article content (contentPath or Markdown document)
  const tempArt = temporaryArticles.get(d.id);
  const mdSourcePath = d.contentPath || (d.format === 'Markdown' ? d.url : '');
  if (tempArt?.markdown) {
    body.append(markdown(tempArt.markdown));
  } else if (mdSourcePath) {
    const mdUrl = safeURL((temp && temp.repoPath === mdSourcePath ? temp.url : '') || mdSourcePath);
    if (mdUrl) {
      body.append(el('p', 'Đang tải toàn văn tài liệu…', 'meta'));
      try {
        const r = await fetch(mdUrl, { cache: 'no-store' });
        if (!r.ok) throw Error(r.status);
        const text = await r.text();
        body.replaceChildren(markdown(text));
      } catch {
        body.replaceChildren(el('p', `Không tải được nội dung toàn văn (${mdSourcePath}). Kiểm tra tệp đã có trong thư mục articles/ chưa.`, 'meta'));
      }
    }
  }

  // Optional embedded Drive preview below verbatim text (or primary inline view if no verbatim text yet)
  if (gd && !gd.isFolder && gd.previewUrl) {
    if (mdSourcePath || tempArt?.markdown) {
      const details = el('details', undefined, 'reader-embed-wrap');
      const sum = el('summary', 'Xem thêm bản gốc nhúng trực tiếp từ Google Drive');
      const frame = el('iframe');
      frame.title = d.title;
      frame.src = gd.previewUrl;
      frame.allow = 'autoplay; fullscreen';
      frame.allowFullscreen = true;
      frame.style.marginTop = '12px';
      details.append(sum, frame);
      body.append(details);
    } else {
      const frame = el('iframe');
      frame.title = d.title;
      frame.src = gd.previewUrl;
      frame.allow = 'autoplay; fullscreen';
      frame.allowFullscreen = true;
      body.append(frame, el('p', 'Đang hiển thị bản xem trước trực tiếp từ Google Drive ngay trên trang (không mở popup). Bạn có thể tạo trang toàn văn bằng cách bổ sung tệp nguyên văn ở mục Chỉnh sửa.', 'meta'));
    }
    return;
  }

  if (mdSourcePath || tempArt?.markdown) return;

  // Non-markdown, non-Drive inline views (still inside page, no popup!)
  const isLocalUnsynced = d.url && !/^https?:\/\//i.test(d.url) &&
    !temporary.has(d.id) &&
    !originalDocs.some(orig => orig.url === d.url);

  if (isLocalUnsynced) {
    body.append(el('p', `Tệp "${d.url}" thuộc bản nháp trước khi tải lại trang và chưa có trên máy chủ.`, 'meta'));
    return;
  }

  if (gd && gd.isFolder) {
    body.append(el('p', 'Đây là liên kết thư mục Google Drive. Hãy dùng nút ở thanh trên để mở thư mục.', 'meta'));
    return;
  }

  if (d.format === 'PDF' && resolvedUrl) {
    const frame = el('iframe');
    frame.title = d.title;
    frame.src = resolvedUrl;
    body.append(frame);
  } else if (d.format === 'Video' && resolvedUrl) {
    const vid = el('video', undefined, 'viewer-video');
    vid.controls = true;
    vid.preload = 'metadata';
    vid.src = resolvedUrl;
    body.append(vid);
  } else if (/\.html?$/i.test(d.url || '') && !/^https?:\/\//i.test(d.url || '') && resolvedUrl) {
    const frame = el('iframe');
    frame.title = d.title;
    frame.sandbox = 'allow-scripts';
    frame.src = resolvedUrl;
    body.append(frame);
  } else {
    body.append(el('p', 'Tài liệu này chưa có trang toàn văn; hãy dùng nút tải tệp ở phía trên hoặc tải tệp .docx/.md vào mục Chỉnh sửa để hiển thị đầy đủ nội dung trực tiếp trên trang.', 'meta'));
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
  else if (tabName === 'migrate') renderMigrationList();
}

function renderAdminList() {
  const q = normalize($('#adminSearch').value).trim().split(/\s+/).filter(Boolean);
  const catFilter = $('#adminCatFilter').value;
  const stgFilter = $('#adminStorageFilter').value;
  const stFilter = $('#adminStatusFilter').value;

  const list = docs
    .filter(d => {
      if (catFilter && d.category !== catFilter) return false;
      if (stgFilter && detectStorage(d) !== stgFilter) return false;
      if (stFilter === 'modified' && getDocStatus(d) === 'unchanged') return false;
      if (stFilter === 'demo' && !d.demo) return false;
      if (stFilter === 'real' && d.demo) return false;
      return q.every(w =>
        normalize([d.id, d.title, d.author, d.specialty, d.url, storageInfo(detectStorage(d)).label, ...(d.keywords || [])].join(' ')).includes(w)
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

    const sInfo = storageInfo(detectStorage(d));
    const chips = el('div', undefined, 'chips');
    chips.append(
      el('span', d.format || '—', 'chip'),
      el('span', catLabel(d.category), 'chip'),
      el('span', sInfo.chip, sInfo.cls)
    );
    if (d.specialty) chips.append(el('span', d.specialty, 'chip'));
    if (d.demo) chips.append(el('span', 'MINH HỌA', 'chip demo'));
    const stInfo = statusChipInfo(getDocStatus(d));
    if (stInfo) chips.append(el('span', stInfo[0], stInfo[1]));

    const title = el('div', d.title, 'admin-row-title');
    const metaParts = [
      `ID: ${d.id}`,
      d.author || 'Chưa rõ tác giả',
      d.year || 'Chưa rõ năm',
      `Cập nhật ${d.updated || '—'}`
    ];
    if (d.fileSize) metaParts.push(formatBytes(d.fileSize));
    if (d.driveFolderPath) metaParts.push(`📁 ${d.driveFolderPath}`);
    const meta = el('div', metaParts.join(' · '), 'meta');
    const urlLabel = d.driveFileId
      ? `${sInfo.label} (ID: ${d.driveFileId}${d.fileName ? ` · ${d.fileName}` : ''}): ${d.url}`
      : (d.url ? `${sInfo.label}: ${d.url}` : 'Chưa đính kèm tệp hoặc liên kết');
    const urlText = el('div', urlLabel, 'admin-row-url');

    main.append(chips, title, meta, urlText);

    const checkRes = linkCheckResults.get(d.id);
    if (checkRes) {
      main.append(el('div', checkRes.message, `link-pill ${checkRes.state}`));
    }

    const actions = el('div', undefined, 'admin-row-actions');
    const temp = temporary.get(d.id);
    const resolvedUrl = safeURL((temp && temp.repoPath === d.url ? temp.url : '') || d.url);
    if (resolvedUrl || d.contentPath || temporaryArticles.has(d.id)) {
      const viewBtn = el('button', 'Đọc');
      viewBtn.type = 'button';
      viewBtn.onclick = () => {
        if ($('#editor').open) $('#editor').close();
        location.hash = `#doc/${encodeURIComponent(d.id)}`;
      };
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
  for (const orig of originalDocs) {
    if (!currentIds.has(orig.id) && !restorable.some(e => e.doc.id === orig.id)) {
      restorable.push({ doc: clone(orig), temp: null });
    }
  }

  delList.replaceChildren();
  delBox.hidden = restorable.length === 0;
  for (const entry of restorable) {
    const row = el('div', undefined, 'deleted-row');
    const info = el('span', `${entry.doc.title} (${catLabel(entry.doc.category)} · ${entry.doc.format} · ${storageInfo(detectStorage(entry.doc)).label})`);
    const restoreBtn = el('button', '↶ Khôi phục');
    restoreBtn.type = 'button';
    restoreBtn.onclick = () => restoreDeleted(entry.doc.id);
    row.append(info, restoreBtn);
    delList.append(row);
  }
}

function setUploadProgress(percent, label = '', detail = '', showRetry = false) {
  const box = $('#uploadProgressBox');
  if (!box) return;
  if (percent === null) {
    box.hidden = true;
    $('#retryUploadBtn').hidden = true;
    return;
  }
  box.hidden = false;
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  $('#uploadProgressLabel').textContent = label || 'Đang tải lên…';
  $('#uploadProgressPct').textContent = `${pct}%`;
  $('#uploadProgressFill').style.width = `${pct}%`;
  $('#uploadProgressDetail').textContent = detail || '';
  $('#retryUploadBtn').hidden = !showRetry;
}

function setFormSelectedFile(file) {
  selectedFormFile = file || null;
  const infoEl = $('#dropzoneFileInfo');
  if (!infoEl) return;
  if (!file) {
    infoEl.hidden = true;
    infoEl.textContent = '';
    return;
  }
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const detectedFmt = EXT_MAP[ext];
  if (detectedFmt) {
    $('#editform').elements.format.value = detectedFmt;
    updateStorageRecommendation();
  }
  const clearCheck = $('#editform').elements.clearAttachment;
  if (clearCheck) clearCheck.checked = false;

  const sizeStr = formatBytes(file.size) || `${file.size} B`;
  const mimeStr = file.type || 'application/octet-stream';
  infoEl.hidden = false;
  infoEl.textContent = `✓ Đã chọn: ${file.name} (${sizeStr} · ${mimeStr})`;
}

function toggleFormStorageUI() {
  const form = $('#editform');
  const mode = form.elements.storageMode.value;
  const dropWrap = $('#formDropzoneWrap');
  const shareWrap = $('#driveShareWrap');
  const driveFallback = $('#formGdriveLinkFallback');
  const ghPathWrap = $('#formGithubPathWrap');
  const extWrap = $('#formExternalWrap');
  const destEl = $('#dropzoneDest');
  const fmtsEl = $('#dropzoneFormats');

  if (dropWrap) dropWrap.hidden = mode === 'external';
  if (shareWrap) shareWrap.hidden = mode !== 'gdrive';
  if (driveFallback) driveFallback.hidden = mode !== 'gdrive';
  if (ghPathWrap) ghPathWrap.hidden = mode !== 'github';
  if (extWrap) extWrap.hidden = mode !== 'external';

  if (destEl && fmtsEl) {
    if (mode === 'gdrive') {
      destEl.textContent = 'Nơi lưu: Google Drive (Resumable Upload)';
      fmtsEl.textContent = 'PDF, DOCX, PPTX, XLSX, MP4, MOV, MD';
    } else if (mode === 'github') {
      destEl.textContent = 'Nơi lưu: GitHub (articles/ hoặc calculators/)';
      fmtsEl.textContent = 'Chỉ khuyến nghị Markdown (.md), .txt, .html, .json, .csv';
    }
  }
  setFieldCheck('#formLinkCheckMsg', '', '');
}

function updateStorageRecommendation() {
  const form = $('#editform');
  const fmt = form.elements.format.value;
  const cat = form.elements.category.value;
  if (fmt === 'Markdown' || cat === 'calculators') {
    $('#storageRecommend').textContent = 'Gợi ý: Bài viết Markdown và công cụ tính toán (Calculators) phù hợp lưu trên GitHub.';
  } else if (DRIVE_PREFERRED_FORMATS.has(fmt)) {
    $('#storageRecommend').textContent = `Gợi ý: Tài liệu ${fmt} nên lưu trực tiếp lên Google Drive (mặc định) để xem trực tuyến và giữ GitHub nhẹ.`;
  } else {
    $('#storageRecommend').textContent = 'Mặc định Google Drive cho PDF, Word, PPT, Excel, Video; GitHub cho Markdown, JSON, Calculators.';
  }
}

function openAddForm() {
  editingId = null;
  selectedFormFile = null;
  lastFailedUploadTask = null;
  const form = $('#editform');
  form.reset();
  form.elements.id.value = '';
  form.elements.updated.value = todayStr();
  const initCat = page !== 'home' ? page : 'lectures';
  form.elements.category.value = initCat;
  populateEditFolderSelect(initCat, activeFolderId || '');
  form.elements.clearAttachment.checked = false;
  form.elements.storageMode.value = 'gdrive';
  if (form.elements.shareMode) form.elements.shareMode.value = 'private';
  setFormSelectedFile(null);
  setUploadProgress(null);
  toggleFormStorageUI();
  updateStorageRecommendation();
  updateUploadTargetUI();

  $('#formModeTitle').textContent = 'Thêm tài liệu mới';
  $('#formModeSub').textContent = 'Tải file trực tiếp lên Google Drive (Resumable Upload), lưu Markdown lên GitHub, hoặc dán liên kết có sẵn. Không nhập dữ liệu định danh người bệnh.';
  $('#tabFormBtn').textContent = 'Thêm tài liệu';
  $('#submitBtn').textContent = '💾 Lưu và công bố';
  $('#cancelEditBtn').textContent = 'Làm mới biểu mẫu';
  $('#switchToAddBtn').hidden = true;
  $('#currentAttachment').hidden = true;

  switchTab('form');
  form.elements.title.focus();
}

function openEditForm(id) {
  const d = docs.find(x => x.id === id);
  if (!d) return;
  editingId = d.id;
  selectedFormFile = null;
  lastFailedUploadTask = null;

  const form = $('#editform');
  form.reset();
  form.elements.id.value = d.id;
  form.elements.title.value = d.title || '';
  form.elements.author.value = d.author || '';
  const editCat = VALID_CATEGORIES.includes(d.category) ? d.category : 'other';
  form.elements.category.value = editCat;
  populateEditFolderSelect(editCat, d.folderId || '');
  form.elements.specialty.value = d.specialty || '';
  form.elements.year.value = d.year ?? '';
  form.elements.updated.value = d.updated || todayStr();
  form.elements.format.value = VALID_FORMATS.includes(d.format) ? d.format : 'PDF';
  form.elements.keywords.value = (d.keywords || []).join(', ');
  form.elements.summary.value = d.summary || '';
  form.elements.source.value = d.source || '';
  form.elements.demo.checked = Boolean(d.demo);
  form.elements.clearAttachment.checked = false;
  if (form.elements.shareMode) form.elements.shareMode.value = d.shareMode || 'private';

  const stKey = detectStorage(d);
  if (stKey === 'gdrive') {
    form.elements.storageMode.value = 'gdrive';
    form.elements.gdriveUrl.value = d.url || '';
  } else if (stKey === 'github') {
    form.elements.storageMode.value = 'github';
    form.elements.githubPath.value = d.url || '';
  } else {
    form.elements.storageMode.value = 'external';
    form.elements.externalUrl.value = d.url || '';
  }
  setFormSelectedFile(null);
  setUploadProgress(null);
  toggleFormStorageUI();
  updateStorageRecommendation();
  updateUploadTargetUI();

  $('#formModeTitle').textContent = `Chỉnh sửa: ${d.title}`;
  $('#formModeSub').textContent = `ID: ${d.id} · Vị trí hiện tại: ${storageInfo(stKey).label}`;
  $('#tabFormBtn').textContent = 'Đang chỉnh sửa';
  $('#submitBtn').textContent = '💾 Lưu thay đổi và công bố';
  $('#cancelEditBtn').textContent = 'Hủy chỉnh sửa';
  $('#switchToAddBtn').hidden = false;

  const attBox = $('#currentAttachment');
  attBox.hidden = false;
  const attDetails = [storageInfo(stKey).chip, d.format];
  if (d.fileName) attDetails.push(d.fileName);
  if (d.fileSize) attDetails.push(formatBytes(d.fileSize));
  if (d.driveFolderPath) attDetails.push(d.driveFolderPath);
  if (d.url) attDetails.push(d.url);
  $('#currentAttachmentText').textContent = d.url ? attDetails.join(' · ') : 'Chưa đính kèm tệp hoặc liên kết nào.';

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
    const sLabel = storageInfo(detectStorage(d)).label;
    option(select, d.id, `${d.title} (${catLabel(d.category)} · ${d.format} · ${sLabel})`);
  }
  if (keep && docs.some(d => d.id === keep)) {
    select.value = keep;
  }
  updateReplacePreview();
}

function updateReplacePreview() {
  const id = $('#replaceTarget').value;
  const d = docs.find(x => x.id === id);
  const stBadge = $('#replaceDocStorage');
  if (!d) {
    $('#replaceDocTitle').textContent = 'Chưa chọn tài liệu';
    $('#replaceDocMeta').textContent = 'Hãy thêm tài liệu trước khi thực hiện thay thế.';
    stBadge.hidden = true;
    return;
  }
  const sInfo = storageInfo(detectStorage(d));
  stBadge.textContent = sInfo.chip;
  stBadge.className = sInfo.cls;
  stBadge.hidden = false;

  $('#replaceDocTitle').textContent = d.title;
  $('#replaceDocMeta').textContent = [
    `ID: ${d.id}`,
    `Định dạng: ${d.format}`,
    `Vị trí: ${sInfo.label}`,
    `Đường dẫn hiện tại: ${d.url || 'Chưa có'}`,
    `Cập nhật: ${d.updated || '—'}`
  ].join(' · ');
  if ([...$('#replaceGdriveFormat').options].some(o => o.value === d.format)) {
    $('#replaceGdriveFormat').value = d.format;
  }
  $('#replaceSourceInput').value = d.source || '';
}

function openReplaceForm(id) {
  const form = $('#replaceform');
  form.reset();
  form.elements.replaceMode.value = 'gdrive_upload';
  form.elements.touchDate.checked = true;
  toggleReplaceModeUI();
  setFieldCheck('#replaceLinkCheckMsg', '', '');
  $('#replaceProgressBox').hidden = true;
  $('#replaceDriveFilePreview').textContent = 'Hỗ trợ resumable upload cho file dung lượng lớn.';
  $('#replaceFilePreview').textContent = 'Lưu tại articles/ hoặc calculators/ trên GitHub.';
  renderReplaceSelect(id);
  switchTab('replace');
}

function toggleReplaceModeUI() {
  const mode = $('#replaceform').elements.replaceMode.value;
  $('#replaceDriveUploadWrap').hidden = mode !== 'gdrive_upload';
  $('#replaceGdriveWrap').hidden = mode !== 'gdrive';
  $('#replaceFileWrap').hidden = mode !== 'file';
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

  // Storage distribution counts
  const counts = { github: 0, gdrive: 0, external: 0, none: 0 };
  for (const d of docs) counts[detectStorage(d)]++;
  const stBar = $('#storageStatsBar');
  stBar.replaceChildren();
  for (const [val, lbl] of [
    [counts.github, '⛁ GitHub'],
    [counts.gdrive, '☁ Google Drive'],
    [counts.external, '↗ Liên kết ngoài'],
    [counts.none, '○ Chưa gắn nguồn']
  ]) {
    const box = el('div', undefined, 'sync-metric');
    box.append(el('strong', val), el('span', lbl));
    stBar.append(box);
  }

  const repoField = $('#ghRepoInput');
  if (!repoField.value) repoField.value = defaultRepoUrl();

  const rootField = $('#driveRootInput');
  if (rootField && !rootField.value) rootField.value = driveRootFolderId || DEFAULT_DRIVE_ROOT_ID;
  const cidField = $('#driveClientIdInput');
  if (cidField && !cidField.value && googleClientId) cidField.value = googleClientId;

  updateDriveStatusUI();
  updateIdbDraftUI();

  $('#ghDisconnectBtn').hidden = !ghAuth;
  $('#ghPublishBtn').disabled = !(ghAuth && ghAuth.canPush && c.total > 0);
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
    const dlBtn = el('button', '⬇ Tải tệp về máy');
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
  const driveFileId = d.driveFileId || parseGoogleDrive(d.url)?.id || '';
  const canTrashDrive = Boolean(driveFileId && window.OncologyDrive?.isConnected());

  const res = await confirmAction({
    title: 'Xác nhận xóa tài liệu',
    message: `Bạn có chắc muốn xóa tài liệu "${d.title}" khỏi danh mục?`,
    note: isLocalOrig
      ? `Lưu ý: Tệp trên GitHub "${d.url}" sẽ được liệt kê trong mục Drive & GitHub. Bạn vẫn có thể khôi phục trước khi đồng bộ.`
      : (driveFileId && !canTrashDrive
        ? 'Lưu ý: Thao tác này chỉ xóa tài liệu khỏi danh mục website, KHÔNG xóa file gốc trên Google Drive (kết nối Google Drive nếu muốn tùy chọn đưa file vào Thùng rác).'
        : 'Bạn vẫn có thể khôi phục tài liệu này trong mục Quản trị trước khi đồng bộ lên GitHub.'),
    okText: 'Xóa tài liệu',
    danger: true,
    extraCheckboxLabel: canTrashDrive
      ? `Đồng thời đưa file gốc trên Google Drive vào Thùng rác (File ID: ${driveFileId.slice(0, 12)}…) — mặc định chỉ xóa khỏi danh mục`
      : ''
  });

  const confirmed = typeof res === 'object' ? res.confirmed : res;
  const alsoTrashDrive = typeof res === 'object' ? res.extraChecked : false;
  if (!confirmed) return;

  let driveTrashNote = '';
  if (alsoTrashDrive && driveFileId && window.OncologyDrive?.isConnected()) {
    try {
      await window.OncologyDrive.trashFile(driveFileId);
      driveTrashNote = ' · Đã đưa file gốc trên Google Drive vào Thùng rác.';
    } catch (err) {
      showStatus(`Chưa đưa được file gốc trên Google Drive vào Thùng rác (${err.message}). Đã dừng thao tác xóa để đảm bảo an toàn.`, true);
      return;
    }
  }

  docs.splice(idx, 1);
  linkCheckResults.delete(d.id);
  const existingTemp = temporary.get(d.id) || null;
  deletedStack.unshift({ doc: clone(d), temp: existingTemp });

  if (editingId === d.id) {
    editingId = null;
    if (activeTab === 'form') switchTab('list');
  }

  if (localServerAvailable) {
    try {
      await localSaveDocumentsJson();
      filters();
      render();
      showStatus(`Đã xóa tài liệu "${d.title}" và cập nhật trực tiếp vào data/documents.json${driveTrashNote}`);
      return;
    } catch (err) {
      showStatus(`Đã xóa trong phiên nhưng lỗi ghi tệp cục bộ: ${err.message}`, true);
    }
  }
  await saveDraft();
  filters();
  render();
  showStatus(`Đã xóa tài liệu "${d.title}" khỏi danh mục${driveTrashNote} Hãy đồng bộ lên GitHub ở tab Drive & GitHub để áp dụng vĩnh viễn.`);
}

async function restoreDeleted(id) {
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
  if (localServerAvailable) {
    try {
      await localSaveDocumentsJson();
      filters();
      render();
      showStatus(`Đã khôi phục tài liệu "${docToRestore.title}" và lưu lại vào data/documents.json.`);
      return;
    } catch {}
  }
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
  linkCheckResults.clear();
  $('#linkCheckSummary').hidden = true;
  docs = clone(originalDocs);
  folders = clone(originalFolders);
  activeFolderId = null;
  editingId = null;
  await clearDraftStorage();
  filters();
  render();
  if ($('#editor').open) {
    switchTab('list');
    showStatus('Đã khôi phục toàn bộ danh mục về bản gốc từ data/documents.json.');
  }
}

function exportDocumentsJson() {
  const payload = buildDocumentsPayload();
  saveBlob(
    new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json' }),
    'documents.json'
  );
  if ($('#editor').open) {
    showStatus('Đã xuất tệp documents.json dự phòng (bao gồm đầy đủ metadata Google Drive).');
  }
}

function openGithubRepo() {
  const repoUrl = safeURL(defaultRepoUrl());
  if (repoUrl && new URL(repoUrl).hostname === 'github.com') {
    window.open(repoUrl, '_blank', 'noopener');
  } else {
    alert('Điền trường "repository" trong data/documents.json (ví dụ: https://github.com/DrTun-ng/Oncology-library) theo hướng dẫn README.');
  }
}

// --- Event Listeners ---

for (const id of ['search', 'type', 'storage', 'specialty', 'year']) {
  $('#' + id).addEventListener(id === 'search' ? 'input' : 'change', render);
}

$('#reset').onclick = () => {
  for (const id of ['search', 'type', 'storage', 'specialty', 'year']) $('#' + id).value = '';
  render();
};

const filterToggleBtn = $('#filterToggleBtn');
if (filterToggleBtn) {
  filterToggleBtn.onclick = () => {
    filtersOpen = !filtersOpen;
    try { localStorage.setItem('oncology-filters-open', filtersOpen ? '1' : '0'); } catch {}
    updateCatalogToolbarUI();
    if (filtersOpen) $('#search')?.focus();
  };
}

for (const btn of [$('#viewListBtn'), $('#viewIconBtn')]) {
  if (!btn) continue;
  btn.onclick = () => {
    const next = btn.dataset.view;
    if (next === 'list' || next === 'icon') {
      viewMode = next;
      try { localStorage.setItem('oncology-view-mode', viewMode); } catch {}
      render();
    }
  };
}

window.addEventListener('hashchange', route);

$('#menu').onclick = () => {
  if (window.innerWidth <= 760) {
    $('#sidebar').classList.toggle('open');
  } else {
    const hidden = document.body.classList.toggle('sidebar-hidden');
    try {
      localStorage.setItem('oncology-sidebar-hidden', hidden ? '1' : '0');
    } catch {}
  }
};
try {
  if (localStorage.getItem('oncology-sidebar-hidden') === '1') {
    document.body.classList.add('sidebar-hidden');
  }
} catch {}
document.querySelector('main').addEventListener('click', e => {
  if (!e.target.closest('#menu')) $('#sidebar').classList.remove('open');
});

$('#theme').onclick = () => {
  document.body.classList.toggle('dark');
  try {
    localStorage.setItem('oncology-theme', document.body.classList.contains('dark') ? 'dark' : 'light');
  } catch {}
};

// Top-right Drive/GitHub status icons & Quick Sync button
if ($('#headerDriveBtn')) {
  $('#headerDriveBtn').onclick = () => {
    openAdminPanel('sync');
    $('#driveClientIdInput')?.focus();
  };
}
if ($('#headerGhBtn')) {
  $('#headerGhBtn').onclick = () => {
    openAdminPanel('sync');
    $('#ghTokenInput')?.focus();
  };
}
if ($('#headerQuickSyncBtn')) {
  $('#headerQuickSyncBtn').onclick = async () => {
    if (!ready) return;
    const c = computeChanges();
    if (!ghAuth?.canPush) {
      openAdminPanel('sync');
      showStatus(
        c.total > 0
          ? `Có ${c.total} thay đổi chưa đồng bộ. Hãy xác thực GitHub (Fine-grained PAT) bên dưới rồi nhấn "↑ Đồng bộ lên GitHub".`
          : 'Nhập GitHub Fine-grained PAT bên dưới để kích hoạt đồng bộ nhanh lên GitHub.'
      );
      $('#ghTokenInput')?.focus();
      return;
    }
    if (!c.total) {
      openAdminPanel('sync');
      showStatus('✓ Mọi tài liệu và thư mục hiện đã đồng bộ mới nhất với GitHub.');
      return;
    }
    openAdminPanel('sync');
    await publishToGithub();
  };
}

try {
  document.body.classList.toggle(
    'dark',
    (localStorage.getItem('oncology-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'
  );
} catch {}

for (const b of document.querySelectorAll('.close')) {
  b.onclick = () => b.closest('dialog').close();
}

$('#readerBackBtn').onclick = () => {
  location.hash = '#' + (lastListPage || 'home');
};

// Sidebar & Banner Admin Actions
const manageToggle = $('#manageToggle');
const manageDrawer = $('#manageDrawer');
if (manageToggle && manageDrawer) {
  manageToggle.onclick = () => {
    const opening = manageDrawer.hidden;
    manageDrawer.hidden = !opening;
    manageToggle.setAttribute('aria-expanded', String(opening));
    manageToggle.textContent = opening ? 'Ẩn quản lý ▴' : 'Quản lý ▾';
  };
}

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
$('#checkAllLinksBtn').onclick = checkAllLinks;
$('#switchToAddBtn').onclick = openAddForm;
$('#backToListBtn').onclick = () => switchTab('list');
$('#replaceBackBtn').onclick = () => switchTab('list');
$('#replaceCancelBtn').onclick = () => switchTab('list');

$('#export').onclick = exportDocumentsJson;
$('#syncExportBtn').onclick = exportDocumentsJson;
$('#github').onclick = openGithubRepo;
$('#syncGithubBtn').onclick = openGithubRepo;
$('#discardDraftBtn').onclick = discardAllChanges;

// Google Drive & GitHub Auth & Publish
$('#driveConnectBtn').onclick = connectGoogleDrive;
$('#driveDisconnectBtn').onclick = disconnectGoogleDrive;
$('#ghConnectBtn').onclick = connectGithub;
$('#ghDisconnectBtn').onclick = disconnectGithub;
$('#ghPublishBtn').onclick = publishToGithub;

$('#inlineConnectDriveBtn').onclick = () => {
  switchTab('sync');
  $('#driveClientIdInput').focus();
};

// Admin List Filters
$('#adminSearch').addEventListener('input', renderAdminList);
$('#adminCatFilter').addEventListener('change', renderAdminList);
$('#adminStorageFilter').addEventListener('change', renderAdminList);
$('#adminStatusFilter').addEventListener('change', renderAdminList);

// Edit Form Live Helpers
$('#editform').querySelectorAll('input[name="storageMode"]').forEach(r => {
  r.addEventListener('change', toggleFormStorageUI);
});
$('#editFormat').addEventListener('change', updateStorageRecommendation);
$('#editcat').addEventListener('change', () => {
  updateStorageRecommendation();
  populateEditFolderSelect($('#editcat').value, $('#editFolder')?.value || '');
});

// --- Topic Folders Management ---

async function persistCatalogChange(commitMsg) {
  if (localServerAvailable) {
    await localSaveDocumentsJson();
    return 'local';
  }
  if (ghAuth?.canPush) {
    const payload = JSON.stringify(buildDocumentsPayload(`https://github.com/${ghAuth.owner}/${ghAuth.repo}`), null, 2) + '\n';
    await ghPutDocumentsJsonWithConflictCheck(payload, commitMsg);
    originalDocs = clone(docs.map(canonicalDoc));
    originalFolders = clone(folders.map(canonicalFolder));
    baseSignature = JSON.stringify({ docs: originalDocs, folders: originalFolders });
    await clearDraftStorage();
    return 'github';
  }
  await saveDraft();
  return 'draft';
}

let folderDialogCallback = null;

function openFolderDialog(editFolder = null, presetCategory = '', onCreated = null) {
  const dlg = $('#folderDialog');
  const form = $('#folderForm');
  if (!dlg || !form) return;
  folderDialogCallback = onCreated;
  form.reset();
  if (editFolder) {
    $('#folderDialogTitle').textContent = 'Đổi tên thư mục';
    $('#folderSubmitBtn').textContent = 'Lưu thay đổi';
    form.elements.folderId.value = editFolder.id;
    form.elements.name.value = editFolder.name;
    form.elements.category.value = editFolder.category;
    form.elements.category.disabled = true;
    form.elements.icon.value = editFolder.icon || '📁';
  } else {
    $('#folderDialogTitle').textContent = 'Tạo thư mục chủ đề mới';
    $('#folderSubmitBtn').textContent = 'Tạo thư mục';
    form.elements.folderId.value = '';
    form.elements.category.disabled = false;
    const cat = presetCategory || (page !== 'home' ? page : 'lectures');
    form.elements.category.value = VALID_CATEGORIES.includes(cat) ? cat : 'lectures';
    form.elements.icon.value = '📁';
  }
  dlg.showModal();
  $('#folderNameInput').focus();
}

async function requestDeleteFolder(folderId) {
  const fl = getFolderById(folderId);
  if (!fl) return;
  const inCount = docs.filter(d => d.folderId === fl.id).length;
  const confirmed = await confirmAction({
    title: 'Xác nhận xóa thư mục',
    message: `Xóa thư mục "${fl.name}"?`,
    note: inCount > 0
      ? `Thư mục đang chứa ${inCount} tài liệu. Các tài liệu này sẽ KHÔNG bị xóa mà được đưa ra ngoài thư mục (gốc danh mục ${catLabel(fl.category)}).`
      : 'Thư mục này hiện đang trống.',
    okText: 'Xóa thư mục',
    danger: true
  });
  if (!confirmed) return;

  folders = folders.filter(f => f.id !== fl.id);
  for (const d of docs) {
    if (d.folderId === fl.id) delete d.folderId;
  }
  if (activeFolderId === fl.id) activeFolderId = null;

  try {
    await persistCatalogChange(`Remove folder: ${fl.name}`);
  } catch (err) {
    await saveDraft();
    showStatus(`Đã xóa thư mục cục bộ nhưng lỗi đồng bộ: ${err.message}`, true);
  }
  populateEditFolderSelect($('#editcat')?.value || page, '');
  render();
}

function openMoveDocDialog(docId) {
  const d = docs.find(x => x.id === docId);
  if (!d) return;
  movingDocId = d.id;
  const dlg = $('#moveDocDialog');
  const sel = $('#moveDocSelect');
  $('#moveDocTitle').textContent = `Tài liệu: "${d.title}" (${catLabel(d.category)})`;
  sel.replaceChildren();
  option(sel, '', '— Ngoài thư mục (gốc danh mục) —');
  const catFolders = folders.filter(f => f.category === d.category);
  for (const fl of catFolders) {
    option(sel, fl.id, `${fl.icon} ${fl.name}`);
  }
  sel.value = d.folderId && catFolders.some(f => f.id === d.folderId) ? d.folderId : '';
  dlg.showModal();
}

if ($('#newFolderBtn')) {
  $('#newFolderBtn').onclick = () => openFolderDialog(null, page);
}
if ($('#formNewFolderBtn')) {
  $('#formNewFolderBtn').onclick = () => {
    const cat = $('#editcat').value;
    openFolderDialog(null, cat, created => {
      populateEditFolderSelect(cat, created.id);
    });
  };
}
if ($('#folderBackBtn')) {
  $('#folderBackBtn').onclick = () => {
    activeFolderId = null;
    render();
  };
}
if ($('#folderAddDocBtn')) {
  $('#folderAddDocBtn').onclick = () => openAdminPanel('add');
}
if ($('#folderRenameBtn')) {
  $('#folderRenameBtn').onclick = () => {
    const fl = getFolderById(activeFolderId);
    if (fl) openFolderDialog(fl);
  };
}
if ($('#folderDeleteBtn')) {
  $('#folderDeleteBtn').onclick = () => {
    if (activeFolderId) requestDeleteFolder(activeFolderId);
  };
}
if ($('#folderCancelBtn')) {
  $('#folderCancelBtn').onclick = () => $('#folderDialog').close();
}
if ($('#moveDocCancelBtn')) {
  $('#moveDocCancelBtn').onclick = () => $('#moveDocDialog').close();
}

if ($('#folderForm')) {
  $('#folderForm').onsubmit = async e => {
    e.preventDefault();
    const form = e.target;
    const name = String(form.elements.name.value || '').trim();
    if (!name) {
      form.elements.name.focus();
      return;
    }
    const existingId = String(form.elements.folderId.value || '').trim();
    const cat = form.elements.category.value || (page !== 'home' ? page : 'lectures');
    const icon = form.elements.icon.value || '📁';

    let savedFolder = null;
    if (existingId) {
      const fl = getFolderById(existingId);
      if (fl) {
        fl.name = name;
        fl.icon = icon;
        savedFolder = fl;
      }
    } else {
      savedFolder = canonicalFolder({
        id: 'fld-' + genId().slice(0, 12),
        name,
        category: cat,
        icon
      });
      folders.push(savedFolder);
    }

    $('#folderDialog').close();
    try {
      await persistCatalogChange(`${existingId ? 'Rename' : 'Create'} folder: ${name}`);
    } catch (err) {
      await saveDraft();
      showStatus(`Đã lưu thư mục vào bản nháp IndexedDB (${err.message}).`, true);
    }
    if (savedFolder && folderDialogCallback) {
      const cb = folderDialogCallback;
      folderDialogCallback = null;
      cb(savedFolder);
    }
    render();
  };
}

if ($('#moveDocForm')) {
  $('#moveDocForm').onsubmit = async e => {
    e.preventDefault();
    const d = docs.find(x => x.id === movingDocId);
    if (!d) return;
    const nextFolderId = String($('#moveDocSelect').value || '').trim();
    if (nextFolderId) d.folderId = nextFolderId;
    else delete d.folderId;
    $('#moveDocDialog').close();
    try {
      await persistCatalogChange(`Move document "${d.title}" to folder`);
    } catch (err) {
      await saveDraft();
      showStatus(`Đã chuyển thư mục trong bản nháp IndexedDB (${err.message}).`, true);
    }
    render();
  };
}

// Drag & Drop + File Picker for Add/Edit Form
const formDropzone = $('#formDropzone');
const formFileInput = $('#formFileInput');

if (formDropzone && formFileInput) {
  formDropzone.addEventListener('click', () => formFileInput.click());
  formDropzone.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      formFileInput.click();
    }
  });
  formDropzone.addEventListener('dragover', e => {
    e.preventDefault();
    formDropzone.classList.add('dragover');
  });
  formDropzone.addEventListener('dragleave', () => {
    formDropzone.classList.remove('dragover');
  });
  formDropzone.addEventListener('drop', e => {
    e.preventDefault();
    formDropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) setFormSelectedFile(file);
  });
  formFileInput.addEventListener('change', e => {
    const file = e.target.files?.[0] || null;
    if (file) setFormSelectedFile(file);
  });
}

$('#retryUploadBtn').onclick = () => {
  if (lastFailedUploadTask) {
    handleEditFormSubmit(false);
  }
};

// Inline Link Check Buttons (Add/Edit & Replace)
async function checkSingleInputLink(url, mode, targetSelector) {
  const val = String(url || '').trim();
  if (!val) {
    setFieldCheck(targetSelector, 'warn', 'Chưa nhập đường dẫn để kiểm tra.');
    return;
  }
  if (mode === 'gdrive') {
    const gd = parseGoogleDrive(val);
    if (!gd || gd.invalid) {
      setFieldCheck(targetSelector, 'error', 'Không nhận diện được File ID từ liên kết Google Drive này. Hãy dùng link dạng https://drive.google.com/file/d/FILE_ID/view.');
      return;
    }
    if (gd.isFolder) {
      setFieldCheck(targetSelector, 'warn', 'Đây là liên kết thư mục Google Drive (chỉ mở trong tab mới, không xem trước tệp đơn lẻ).');
      return;
    }
    setFieldCheck(targetSelector, '', 'Đang kiểm tra liên kết Google Drive…');
    const res = await checkDocumentLink({ id: '__check__', url: val });
    setFieldCheck(targetSelector, res.state, `${res.message} · Preview: /preview · Tải: uc?export=download`);
    return;
  }
  setFieldCheck(targetSelector, '', 'Đang kiểm tra liên kết…');
  const res = await checkDocumentLink({ id: '__check__', url: val });
  setFieldCheck(targetSelector, res.state, res.message);
}

$('#checkFormDriveBtn').onclick = () => checkSingleInputLink($('#formGdriveUrl').value, 'gdrive', '#formLinkCheckMsg');
$('#checkFormGithubBtn').onclick = () => checkSingleInputLink($('#formGithubPath').value, 'github', '#formLinkCheckMsg');
$('#checkFormExtBtn').onclick = () => checkSingleInputLink($('#formExternalUrl').value, 'external', '#formLinkCheckMsg');
$('#checkReplaceDriveBtn').onclick = () => checkSingleInputLink($('#replaceGdriveInput').value, 'gdrive', '#replaceLinkCheckMsg');

$('#inlineConnectGithubBtn').onclick = () => {
  switchTab('sync');
  $('#ghTokenInput').focus();
};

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

// Add / Edit Submit (Google Drive Resumable Upload + GitHub conflict-checked sync + IndexedDB draft fallback)
async function handleEditFormSubmit(draftOnly = false) {
  const form = $('#editform');
  const f = new FormData(form);
  const v = k => String(f.get(k) || '').trim();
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
    form.elements.title.focus();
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
  const category = VALID_CATEGORIES.includes(v('category')) ? v('category') : 'other';
  const specialty = v('specialty');
  const storageMode = v('storageMode') || 'gdrive';
  const shareMode = v('shareMode') || 'private';
  let format = v('format');
  let url = '';
  let contentPath = isEdit ? String(existing.contentPath || '') : '';
  let driveMeta = isEdit && !clearAttachment
    ? {
        driveFileId: existing.driveFileId || '',
        fileName: existing.fileName || '',
        mimeType: existing.mimeType || '',
        fileSize: existing.fileSize || null,
        driveFolderPath: existing.driveFolderPath || '',
        shareMode: existing.shareMode || ''
      }
    : {};

  let uploadedFilePath = '';
  let selectedGhFile = null;
  let selectedGhMeta = null;

  const pickedFile = selectedFormFile || form.elements.file?.files?.[0] || null;

  // Verbatim full-content article extraction (.docx, .md, .txt or pasted full text)
  const articleFile = form.elements.articleFile?.files?.[0] || null;
  const pastedFullContent = String(f.get('fullContent') || '').trim();
  let pendingArticleMarkdown = '';
  let pendingArticlePath = '';
  let pendingArticleFile = null;

  if (articleFile) {
    if (articleFile.size === 0) {
      showStatus('Tệp tạo trang đọc toàn văn bị rỗng (0 byte).', true);
      return;
    }
    const baseStem = sanitizeFileName(articleFile.name.replace(/\.[^.]+$/, '') || title);
    const shortId = String(id).slice(0, 12);
    pendingArticlePath = `articles/${shortId}-${baseStem}.md`;
    const ext = (articleFile.name.split('.').pop() || '').toLowerCase();
    if (ext === 'docx') {
      if (!localServerAvailable) {
        showStatus('Để trích xuất tự động tệp .docx thành trang đọc nguyên văn, hãy chạy bằng "python3 server.py" trên máy hoặc dán toàn văn vào ô "Nội dung toàn văn".', true);
        return;
      }
      pendingArticleFile = articleFile;
    } else if (ext === 'md' || ext === 'txt') {
      pendingArticleMarkdown = await articleFile.text();
      if (!pendingArticleMarkdown.endsWith('\n')) pendingArticleMarkdown += '\n';
    } else {
      showStatus('Mục tạo trang đọc toàn văn hỗ trợ .docx, .md hoặc .txt.', true);
      return;
    }
    contentPath = pendingArticlePath;
  } else if (pastedFullContent) {
    const baseStem = sanitizeFileName(title).slice(0, 48) || 'bai-viet';
    const shortId = String(id).slice(0, 12);
    pendingArticlePath = contentPath && contentPath.startsWith('articles/') && contentPath.endsWith('.md')
      ? contentPath
      : `articles/${shortId}-${baseStem}.md`;
    pendingArticleMarkdown = pastedFullContent.endsWith('\n') ? pastedFullContent : pastedFullContent + '\n';
    contentPath = pendingArticlePath;
  }

  const submitBtn = $('#submitBtn');
  const draftBtn = $('#saveDraftOnlyBtn');
  submitBtn.disabled = true;
  if (draftBtn) draftBtn.disabled = true;

  try {
    if (isEdit && clearAttachment) {
      url = '';
      contentPath = '';
      driveMeta = {};
      revokeTemp(id);
      temporaryArticles.delete(id);
    } else if (storageMode === 'gdrive') {
      if (pickedFile) {
        if (pickedFile.size === 0) {
          showStatus('Tệp bạn chọn bị rỗng (0 byte), không thể tải lên.', true);
          return;
        }
        const ext = (pickedFile.name.split('.').pop() || '').toLowerCase();
        if (EXT_MAP[ext]) format = EXT_MAP[ext];

        if (draftOnly) {
          // Save file blob to IndexedDB for later upload
          if (window.OncologyDraftDB) {
            await window.OncologyDraftDB.saveBlob(id, {
              kind: 'pending-drive-upload',
              file: pickedFile,
              name: pickedFile.name,
              size: pickedFile.size,
              type: pickedFile.type,
              shareMode
            });
          }
          driveMeta = {
            fileName: pickedFile.name,
            mimeType: pickedFile.type || 'application/octet-stream',
            fileSize: pickedFile.size,
            shareMode
          };
          url = isEdit ? existing.url : '';
        } else {
          if (!window.OncologyDrive?.isConnected()) {
            showStatus('Chưa kết nối Google Drive. Hãy bấm "☁ Kết nối Drive" (tab Drive & GitHub) để tải tệp trực tiếp lên Drive, hoặc dán liên kết Google Drive có sẵn.', true);
            return;
          }
          lastFailedUploadTask = { id, file: pickedFile };
          setUploadProgress(5, 'Đang tạo / kiểm tra thư mục trên Google Drive…', `${catLabel(category)}${specialty ? ' / ' + specialty : ''}`, false);

          const rootId = extractDriveFolderId($('#driveRootInput')?.value || driveRootFolderId) || DEFAULT_DRIVE_ROOT_ID;
          const folderInfo = await window.OncologyDrive.ensureCategoryFolder({
            rootFolderId: rootId,
            category,
            specialty
          });

          setUploadProgress(12, `Đang tải "${pickedFile.name}" lên Google Drive…`, `Đích: ${folderInfo.folderPath}`, false);
          const upRes = await window.OncologyDrive.resumableUpload({
            file: pickedFile,
            folderId: folderInfo.folderId,
            shareMode,
            onProgress: ({ loaded, total, percent }) => {
              const uiPct = Math.max(12, Math.min(98, percent));
              setUploadProgress(uiPct, `Đang tải lên Google Drive (${percent}%)…`, `${formatBytes(loaded)} / ${formatBytes(total)} · ${folderInfo.folderPath}`, false);
            }
          });

          lastFailedUploadTask = null;
          setUploadProgress(100, '✓ Đã tải tệp lên Google Drive thành công', `File ID: ${upRes.driveFileId} · ${folderInfo.folderPath}`, false);

          url = upRes.url;
          driveMeta = {
            driveFileId: upRes.driveFileId,
            fileName: upRes.fileName,
            mimeType: upRes.mimeType,
            fileSize: upRes.fileSize,
            driveFolderPath: folderInfo.folderPath,
            shareMode
          };
          if (window.OncologyDraftDB) {
            await window.OncologyDraftDB.deleteBlob(id).catch(() => {});
          }
        }
      } else {
        const gUrl = v('gdriveUrl');
        if (gUrl) {
          const gd = parseGoogleDrive(gUrl);
          if (!gd || gd.invalid) {
            showStatus('Liên kết Google Drive không hợp lệ. Vui lòng dán link chia sẻ dạng https://drive.google.com/file/d/FILE_ID/view hoặc chọn file để tải lên.', true);
            return;
          }
          url = gUrl;
          driveMeta = { ...driveMeta, driveFileId: gd.id || driveMeta.driveFileId || '' };
        } else if (isEdit && detectStorage(existing) === 'gdrive') {
          url = existing.url;
        } else if (contentPath) {
          url = contentPath;
        } else {
          url = '';
        }
      }
      if (isEdit && existing.url !== url) revokeTemp(id);
    } else if (storageMode === 'github') {
      if (pickedFile) {
        if (pickedFile.size === 0) {
          showStatus('Tệp bạn chọn bị rỗng (0 byte), không thể tải lên.', true);
          return;
        }
        const meta = buildFileMeta(pickedFile, id, category);
        if (!meta) {
          showStatus('Định dạng tệp không được hỗ trợ.', true);
          return;
        }
        if (!GITHUB_ALLOWED_EXTS.has(meta.ext)) {
          showStatus(`Tệp "${pickedFile.name}" là tệp nhị phân (${meta.format}). Theo kiến trúc mới, không lưu bản sao nhị phân trên GitHub — hãy chọn nơi lưu trữ "Google Drive".`, true);
          return;
        }
        if (pickedFile.size > MAX_GITHUB_FILE_BYTES) {
          showStatus('Tệp vượt quá 20 MB. Hãy chuyển sang lưu trên Google Drive.', true);
          return;
        }
        format = meta.format;
        url = meta.repoPath;
        uploadedFilePath = meta.repoPath;
        selectedGhFile = pickedFile;
        selectedGhMeta = meta;
        driveMeta = { fileName: pickedFile.name, mimeType: pickedFile.type || 'text/markdown', fileSize: pickedFile.size };
      } else {
        const ghPath = v('githubPath');
        if (ghPath) {
          const check = validateUrlInput(ghPath);
          if (!check.ok) {
            showStatus(check.error, true);
            return;
          }
          url = check.value;
        } else if (contentPath) {
          url = contentPath;
        } else {
          url = '';
        }
        if (isEdit && existing.url !== url) revokeTemp(id);
      }
    } else {
      const extUrl = v('externalUrl');
      if (extUrl) {
        if (!/^https:\/\//i.test(extUrl)) {
          showStatus('Liên kết ngoài phải bắt đầu bằng https://.', true);
          return;
        }
        const check = validateUrlInput(extUrl);
        if (!check.ok) {
          showStatus(check.error, true);
          return;
        }
        url = check.value;
        const gd = parseGoogleDrive(url);
        if (gd?.id) driveMeta = { ...driveMeta, driveFileId: gd.id };
      } else if (contentPath) {
        url = contentPath;
      } else {
        url = '';
      }
      if (isEdit && existing.url !== url) revokeTemp(id);
    }

    const updatedDoc = canonicalDoc({
      id,
      title,
      author: v('author'),
      category,
      specialty,
      year,
      updated: v('updated') || todayStr(),
      format: VALID_FORMATS.includes(format) ? format : 'PDF',
      keywords: v('keywords').split(',').map(x => x.trim()).filter(Boolean),
      summary: v('summary'),
      source: v('source'),
      url,
      contentPath,
      folderId: v('folderId'),
      storage: detectStorage(url) !== 'none' ? detectStorage(url) : storageMode,
      ...driveMeta,
      demo: f.has('demo')
    });

    // Apply to in-memory catalog
    if (isEdit) {
      const idx = docs.findIndex(x => x.id === id);
      docs[idx] = updatedDoc;
      editingId = null;
      $('#tabFormBtn').textContent = 'Thêm / Chỉnh sửa';
    } else {
      docs.push(updatedDoc);
    }
    linkCheckResults.delete(id);

    // Path A: Local development server (server.py)
    if (!draftOnly && localServerAvailable) {
      if (pendingArticleFile && pendingArticlePath) {
        showStatus(`Đang trích xuất nguyên văn "${pendingArticleFile.name}" → ${pendingArticlePath}…`);
        await localExtractArticle(pendingArticlePath, pendingArticleFile);
        temporaryArticles.delete(id);
      } else if (pendingArticleMarkdown && pendingArticlePath) {
        const mdFile = new File([pendingArticleMarkdown], pendingArticlePath.split('/').pop(), { type: 'text/markdown' });
        await localUploadFile(pendingArticlePath, mdFile);
        temporaryArticles.delete(id);
      }
      if (selectedGhFile && selectedGhMeta) {
        await localUploadFile(selectedGhMeta.repoPath, selectedGhFile);
        revokeTemp(id);
      }
      await localSaveDocumentsJson();
      selectedFormFile = null;
      setFormSelectedFile(null);
      filters();
      render();
      switchTab('list');
      showStatus(
        `✓ Đã ${isEdit ? 'cập nhật' : 'lưu và công bố'} "${updatedDoc.title}" vào data/documents.json` +
        (updatedDoc.driveFileId ? ` · Google Drive ID: ${updatedDoc.driveFileId}` : '') +
        (uploadedFilePath ? ` · GitHub: ${uploadedFilePath}` : '') + '.'
      );
      return;
    }

    // Stage local Markdown/article previews if not yet pushed
    if (pendingArticleMarkdown && pendingArticlePath) {
      const mdName = pendingArticlePath.split('/').pop();
      const mdFile = new File([pendingArticleMarkdown], mdName, { type: 'text/markdown' });
      temporaryArticles.set(id, {
        repoPath: pendingArticlePath,
        name: mdName,
        file: mdFile,
        markdown: pendingArticleMarkdown
      });
    }
    if (selectedGhFile && selectedGhMeta) {
      revokeTemp(id);
      temporary.set(id, {
        url: URL.createObjectURL(selectedGhFile),
        file: selectedGhFile,
        name: selectedGhMeta.name,
        repoPath: selectedGhMeta.repoPath
      });
    }

    // Path B: Direct GitHub API Publish (only report published when BOTH file & JSON succeed!)
    if (!draftOnly && ghAuth?.canPush) {
      showStatus(`Đang đồng bộ metadata "${updatedDoc.title}" lên data/documents.json trên GitHub…`);
      try {
        if (pendingArticleMarkdown && pendingArticlePath) {
          await ghPutFile(ghAuth.owner, ghAuth.repo, pendingArticlePath, ghAuth.branch, ghAuth.token, utf8ToBase64(pendingArticleMarkdown), `Add verbatim article ${pendingArticlePath}`);
          temporaryArticles.delete(id);
        }
        if (selectedGhFile && selectedGhMeta) {
          const b64 = await fileToBase64(selectedGhFile);
          await ghPutFile(ghAuth.owner, ghAuth.repo, selectedGhMeta.repoPath, ghAuth.branch, ghAuth.token, b64, `Upload ${selectedGhMeta.repoPath}`);
          revokeTemp(id);
        }
        const payload = JSON.stringify(buildDocumentsPayload(`https://github.com/${ghAuth.owner}/${ghAuth.repo}`), null, 2) + '\n';
        await ghPutDocumentsJsonWithConflictCheck(payload, `${isEdit ? 'Update' : 'Add'} document: ${updatedDoc.title}`);

        originalDocs = clone(docs.map(canonicalDoc));
        originalFolders = clone(folders.map(canonicalFolder));
        baseSignature = JSON.stringify({ docs: originalDocs, folders: originalFolders });
        await clearDraftStorage();
        selectedFormFile = null;
        setFormSelectedFile(null);
        filters();
        render();
        switchTab('list');
        showStatus(
          `✓ Đã công bố "${updatedDoc.title}" thành công! ` +
          (updatedDoc.driveFileId ? `File đã lưu trên Google Drive (${updatedDoc.driveFolderPath || 'Drive'}) và ` : '') +
          'metadata đã được ghi vào data/documents.json trên GitHub (không bị mất khi tải lại trang).'
        );
        return;
      } catch (syncErr) {
        await saveDraft();
        filters();
        render();
        showStatus(
          `⚠ ${updatedDoc.driveFileId ? 'File đã tải lên Google Drive thành công, nhưng ' : ''}chưa đồng bộ được data/documents.json lên GitHub (${syncErr.message}). Bản nháp đã được lưu an toàn trong IndexedDB để đồng bộ lại ở tab Drive & GitHub.`,
          true
        );
        return;
      }
    }

    // Path C: Draft-only or GitHub not yet connected -> save safely to IndexedDB
    await saveDraft();
    selectedFormFile = null;
    setFormSelectedFile(null);
    filters();
    render();
    switchTab('list');
    showStatus(
      draftOnly
        ? `Đã lưu bản nháp "${updatedDoc.title}" vào IndexedDB (không mất khi tải lại trang). Vào tab "Drive & GitHub" để công bố lên GitHub.`
        : `⚠ Chưa kết nối GitHub để công bố: "${updatedDoc.title}"${updatedDoc.driveFileId ? ' (file đã lên Google Drive)' : ''} đã được lưu bản nháp an toàn trong IndexedDB. Hãy xác thực GitHub ở tab "Drive & GitHub" để đồng bộ vĩnh viễn vào data/documents.json.`
    );
  } catch (err) {
    if (lastFailedUploadTask) {
      setUploadProgress(0, 'Tải lên Google Drive thất bại', err.message, true);
    }
    await saveDraft();
    showStatus(`Lỗi xử lý tài liệu: ${err.message}`, true);
  } finally {
    submitBtn.disabled = false;
    if (draftBtn) draftBtn.disabled = false;
  }
}

$('#editform').onsubmit = e => {
  e.preventDefault();
  handleEditFormSubmit(false);
};

$('#saveDraftOnlyBtn').onclick = () => handleEditFormSubmit(true);

// Replace Form Events
$('#replaceTarget').addEventListener('change', updateReplacePreview);
$('#replaceform').querySelectorAll('input[name="replaceMode"]').forEach(r => {
  r.addEventListener('change', toggleReplaceModeUI);
});

$('#replaceDriveFileInput').addEventListener('change', e => {
  const file = e.target.files?.[0];
  $('#replaceDriveFilePreview').textContent = file
    ? `Đã chọn: ${file.name} (${formatBytes(file.size) || file.size + ' B'}) · Sẽ tải lên Google Drive bằng Resumable Upload.`
    : 'Hỗ trợ resumable upload cho file dung lượng lớn.';
});

$('#replaceFileInput').addEventListener('change', e => {
  const file = e.target.files?.[0];
  const id = $('#replaceTarget').value;
  const doc = docs.find(x => x.id === id);
  if (!file) {
    $('#replaceFilePreview').textContent = 'Lưu tại articles/ hoặc calculators/ trên GitHub.';
    return;
  }
  const meta = buildFileMeta(file, id, doc?.category || '');
  if (!meta || !GITHUB_ALLOWED_EXTS.has(meta.ext)) {
    $('#replaceFilePreview').textContent = 'Chỉ hỗ trợ Markdown/công cụ nhỏ trên GitHub. Với PDF/Word/PPT/Excel/Video hãy chọn tab Google Drive.';
    return;
  }
  $('#replaceFilePreview').textContent = `Sẽ lưu trên GitHub với định dạng ${meta.format} tại đường dẫn ${meta.repoPath}.`;
});

$('#replaceform').onsubmit = async e => {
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
  const mode = String(f.get('replaceMode') || 'gdrive_upload');
  let newUrl = '';
  let newFormat = doc.format;
  let newDriveMeta = {};
  let uploadedPath = '';
  let selectedFileObj = null;
  let selectedFileMeta = null;

  const repBtn = $('#replaceSubmitBtn');
  repBtn.disabled = true;

  try {
    if (mode === 'gdrive_upload') {
      const file = $('#replaceDriveFileInput').files?.[0] || null;
      if (!file) {
        showStatus('Vui lòng chọn tệp phiên bản mới để tải lên Google Drive.', true);
        return;
      }
      if (file.size === 0) {
        showStatus('Tệp bạn chọn bị rỗng (0 byte).', true);
        return;
      }
      if (!window.OncologyDrive?.isConnected()) {
        showStatus('Chưa kết nối Google Drive. Hãy vào tab "Drive & GitHub" để kết nối trước khi tải phiên bản mới.', true);
        return;
      }
      const shareMode = String(f.get('replaceShareMode') || doc.shareMode || 'private');
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (EXT_MAP[ext]) newFormat = EXT_MAP[ext];

      const pBox = $('#replaceProgressBox');
      pBox.hidden = false;
      $('#replaceProgressLabel').textContent = 'Đang chuẩn bị thư mục Google Drive…';
      $('#replaceProgressPct').textContent = '5%';
      $('#replaceProgressFill').style.width = '5%';

      const rootId = extractDriveFolderId($('#driveRootInput')?.value || driveRootFolderId) || DEFAULT_DRIVE_ROOT_ID;
      const folderInfo = await window.OncologyDrive.ensureCategoryFolder({
        rootFolderId: rootId,
        category: doc.category,
        specialty: doc.specialty
      });

      const upRes = await window.OncologyDrive.resumableUpload({
        file,
        folderId: folderInfo.folderId,
        shareMode,
        onProgress: ({ percent }) => {
          $('#replaceProgressLabel').textContent = `Đang tải phiên bản mới lên Drive (${percent}%)…`;
          $('#replaceProgressPct').textContent = `${percent}%`;
          $('#replaceProgressFill').style.width = `${percent}%`;
        }
      });

      newUrl = upRes.url;
      newDriveMeta = {
        storage: 'gdrive',
        driveFileId: upRes.driveFileId,
        fileName: upRes.fileName,
        mimeType: upRes.mimeType,
        fileSize: upRes.fileSize,
        driveFolderPath: folderInfo.folderPath,
        shareMode
      };
      revokeTemp(doc.id);
    } else if (mode === 'gdrive') {
      const gUrl = String(f.get('gdriveUrl') || '').trim();
      const gd = parseGoogleDrive(gUrl);
      if (!gUrl || !gd || gd.invalid) {
        showStatus('Vui lòng nhập liên kết chia sẻ Google Drive hợp lệ (dạng https://drive.google.com/file/d/FILE_ID/view).', true);
        return;
      }
      newUrl = gUrl;
      newFormat = String(f.get('gdriveFormat') || doc.format);
      newDriveMeta = { storage: 'gdrive', driveFileId: gd.id || '' };
      revokeTemp(doc.id);
    } else {
      const file = $('#replaceFileInput').files?.[0] || null;
      if (!file) {
        showStatus('Vui lòng chọn tệp Markdown / công cụ mới từ máy.', true);
        return;
      }
      if (file.size === 0) {
        showStatus('Tệp bạn chọn bị rỗng (0 byte), không thể tải lên.', true);
        return;
      }
      const meta = buildFileMeta(file, doc.id, doc.category);
      if (!meta || !GITHUB_ALLOWED_EXTS.has(meta.ext)) {
        showStatus('Chỉ lưu tệp Markdown (.md), .txt, .html, .json, .csv trên GitHub. Hãy chọn "Tải tệp mới lên Google Drive" cho PDF/Word/PPT/Excel/Video.', true);
        return;
      }
      newUrl = meta.repoPath;
      newFormat = meta.format;
      uploadedPath = meta.repoPath;
      selectedFileObj = file;
      selectedFileMeta = meta;
      newDriveMeta = { storage: 'github', fileName: file.name, mimeType: file.type || 'text/markdown', fileSize: file.size };
    }

    const nextSource = String(f.get('source') || '').trim();
    const touchDate = f.has('touchDate');
    const nextDoc = canonicalDoc({
      ...doc,
      ...newDriveMeta,
      url: newUrl,
      format: VALID_FORMATS.includes(newFormat) ? newFormat : doc.format,
      source: nextSource,
      updated: touchDate ? todayStr() : doc.updated
    });

    docs[idx] = nextDoc;
    linkCheckResults.delete(doc.id);

    if (localServerAvailable) {
      if (selectedFileObj && selectedFileMeta) {
        await localUploadFile(selectedFileMeta.repoPath, selectedFileObj);
        revokeTemp(doc.id);
      }
      await localSaveDocumentsJson();
      filters();
      render();
      switchTab('list');
      showStatus(`✓ Đã thay thế tài liệu "${doc.title}" và lưu trực tiếp vào data/documents.json.`);
      return;
    }

    if (selectedFileObj && selectedFileMeta) {
      revokeTemp(doc.id);
      temporary.set(doc.id, {
        url: URL.createObjectURL(selectedFileObj),
        file: selectedFileObj,
        name: selectedFileMeta.name,
        repoPath: selectedFileMeta.repoPath
      });
    }

    if (ghAuth?.canPush) {
      if (selectedFileObj && selectedFileMeta) {
        const b64 = await fileToBase64(selectedFileObj);
        await ghPutFile(ghAuth.owner, ghAuth.repo, selectedFileMeta.repoPath, ghAuth.branch, ghAuth.token, b64, `Replace ${selectedFileMeta.repoPath}`);
        revokeTemp(doc.id);
      }
      const payload = JSON.stringify(buildDocumentsPayload(`https://github.com/${ghAuth.owner}/${ghAuth.repo}`), null, 2) + '\n';
      await ghPutDocumentsJsonWithConflictCheck(payload, `Replace document: ${doc.title}`);
      originalDocs = clone(docs.map(canonicalDoc));
      baseSignature = JSON.stringify(originalDocs);
      await clearDraftStorage();
      filters();
      render();
      switchTab('list');
      showStatus(`✓ Đã thay thế "${doc.title}" và đồng bộ data/documents.json lên GitHub thành công!`);
      return;
    }

    await saveDraft();
    filters();
    render();
    switchTab('list');
    showStatus(`Đã thay thế "${doc.title}" và lưu bản nháp vào IndexedDB.${uploadedPath ? ` Tệp mới: ${uploadedPath}.` : ''} Đồng bộ lên GitHub ở tab Drive & GitHub để công bố.`);
  } catch (err) {
    await saveDraft();
    showStatus(`Không thể thay thế tài liệu: ${err.message}`, true);
  } finally {
    repBtn.disabled = false;
  }
};

// --- Migration Tool (GitHub documents/ -> Google Drive) ---

async function listGithubDirRecursive(owner, repo, dirPath, branch, token = '') {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${encodeRepoPath(dirPath)}?ref=${encodeURIComponent(branch)}`, { headers });
  if (!res.ok) return [];
  const items = await res.json();
  if (!Array.isArray(items)) return [];
  const files = [];
  for (const it of items) {
    if (it.type === 'dir') {
      const sub = await listGithubDirRecursive(owner, repo, it.path, branch, token);
      files.push(...sub);
    } else if (it.type === 'file') {
      const ext = (it.name.split('.').pop() || '').toLowerCase();
      if (!it.name.startsWith('.') && !GITHUB_ALLOWED_EXTS.has(ext)) {
        files.push({
          path: it.path,
          name: it.name,
          size: it.size || 0,
          sha: it.sha || '',
          downloadUrl: it.download_url || it.path,
          ext,
          format: EXT_MAP[ext] || 'PDF',
          migrated: false,
          verified: false,
          driveFileId: '',
          driveUrl: '',
          driveFolderPath: '',
          deletedFromGithub: false
        });
      }
    }
  }
  return files;
}

async function scanGithubBinaryFiles() {
  const btn = $('#scanMigrationBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang kiểm kê…';
  }
  setFieldCheck('#migrationStatus', '', 'Đang kiểm kê các tệp nhị phân trong documents/ trên GitHub và data/documents.json…');

  try {
    const found = new Map();
    const parsedRepo = parseGithubRepoUrl(repository || defaultRepoUrl());
    const owner = ghAuth?.owner || parsedRepo?.owner || 'DrTun-ng';
    const repo = ghAuth?.repo || parsedRepo?.repo || 'Oncology-library';
    const branch = ghAuth?.branch || $('#ghBranchInput')?.value.trim() || 'main';

    // 1. Check via local server if available
    if (localServerAvailable) {
      try {
        const lr = await fetch('/api/local-list-documents', { cache: 'no-store' });
        if (lr.ok) {
          const ldata = await lr.json();
          for (const it of (ldata.files || [])) {
            if (it.name.startsWith('.')) continue;
            const normKey = it.path.normalize('NFC');
            found.set(normKey, {
              path: it.path,
              name: it.name,
              size: it.size || 0,
              sha: '',
              downloadUrl: it.path,
              ext: (it.name.split('.').pop() || '').toLowerCase(),
              format: EXT_MAP[(it.name.split('.').pop() || '').toLowerCase()] || 'PDF',
              migrated: false,
              verified: false,
              driveFileId: '',
              driveUrl: '',
              driveFolderPath: '',
              deletedFromGithub: false
            });
          }
        }
      } catch {}
    }

    // 2. Query GitHub Contents API for documents/
    try {
      const ghFiles = await listGithubDirRecursive(owner, repo, 'documents', branch, ghAuth?.token || '');
      for (const f of ghFiles) {
        const normKey = f.path.normalize('NFC');
        if (!found.has(normKey)) found.set(normKey, f);
        else {
          found.get(normKey).sha = f.sha;
          found.get(normKey).path = f.path;
        }
      }
    } catch {}

    // 3. Also include any binary local URLs currently referenced in docs
    for (const d of docs) {
      if (d.url && !/^https?:\/\//i.test(d.url)) {
        const ext = (d.url.split('.').pop() || '').toLowerCase();
        const normKey = d.url.normalize('NFC');
        if (!GITHUB_ALLOWED_EXTS.has(ext) && !found.has(normKey)) {
          const name = d.url.split('/').pop();
          found.set(normKey, {
            path: d.url,
            name,
            size: d.fileSize || 0,
            sha: '',
            downloadUrl: d.url,
            ext,
            format: d.format || EXT_MAP[ext] || 'PDF',
            linkedDocId: d.id,
            migrated: false,
            verified: false,
            driveFileId: '',
            driveUrl: '',
            driveFolderPath: '',
            deletedFromGithub: false
          });
        }
      }
    }

    migrationItems = [...found.values()];
    if (migrationItems.length === 0) {
      setFieldCheck('#migrationStatus', 'ok', '✓ Không phát hiện tệp nhị phân nào còn lưu trong documents/ trên GitHub.');
    } else {
      setFieldCheck('#migrationStatus', 'warn', `Phát hiện ${migrationItems.length} tệp nhị phân hiện đang nằm trong documents/ trên GitHub. Hãy kết nối Google Drive rồi chuyển từng tệp; bản gốc trên GitHub sẽ KHÔNG bị xóa cho đến khi bạn xác nhận sau khi kiểm tra thành công.`);
    }
    renderMigrationList();
  } catch (err) {
    setFieldCheck('#migrationStatus', 'error', `Lỗi kiểm kê: ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔍 Kiểm kê tệp trên GitHub';
    }
  }
}

function renderMigrationList() {
  const list = $('#migrationList');
  if (!list) return;
  list.replaceChildren();

  if (!migrationItems.length) {
    list.append(el('div', 'Nhấn "🔍 Kiểm kê tệp trên GitHub" để quét các tệp nhị phân trong thư mục documents/.', 'empty'));
    return;
  }

  for (const item of migrationItems) {
    const row = el('div', undefined, 'admin-row');
    const main = el('div', undefined, 'admin-row-main');

    const chips = el('div', undefined, 'chips');
    chips.append(
      el('span', item.format, 'chip'),
      el('span', item.size ? formatBytes(item.size) : 'Không rõ dung lượng', 'chip')
    );
    if (item.deletedFromGithub) {
      chips.append(el('span', '✓ Đã xóa bản gốc GitHub', 'chip chip-edited'));
    } else if (item.verified) {
      chips.append(el('span', '✓ Đã chuyển & xác minh trên Drive', 'chip chip-added'));
    } else {
      chips.append(el('span', 'Chưa chuyển', 'chip chip-github'));
    }

    const title = el('div', item.name, 'admin-row-title');
    const pathInfo = el('div', `Đường dẫn GitHub: ${item.path}${item.driveFileId ? ` · Drive ID: ${item.driveFileId} (${item.driveFolderPath})` : ''}`, 'admin-row-url');

    const controls = el('div', undefined, 'chips');
    const catSel = el('select');
    catSel.style.maxWidth = '190px';
    for (const [cid, clbl] of cats.filter(c => c[0] !== 'home')) {
      option(catSel, cid, clbl);
    }
    catSel.value = item.targetCategory || 'protocols';
    catSel.onchange = () => { item.targetCategory = catSel.value; };

    const shareSel = el('select');
    shareSel.style.maxWidth = '190px';
    option(shareSel, 'private', 'Riêng tư trên Drive');
    option(shareSel, 'anyone_reader', 'Ai có link được xem');
    shareSel.value = item.shareMode || 'private';
    shareSel.onchange = () => { item.shareMode = shareSel.value; };

    controls.append(catSel, shareSel);
    main.append(chips, title, pathInfo, controls);

    const actions = el('div', undefined, 'admin-row-actions');
    const migrateBtn = el('button', item.verified ? '↻ Tải lại sang Drive' : '☁ Chuyển sang Drive', 'primary');
    migrateBtn.type = 'button';
    migrateBtn.onclick = () => migrateSingleItem(item);

    const delOrigBtn = el('button', '✕ Xóa bản gốc GitHub', 'danger-ghost');
    delOrigBtn.type = 'button';
    delOrigBtn.disabled = !item.verified || item.deletedFromGithub;
    delOrigBtn.onclick = () => deleteMigratedGithubOriginal(item);

    actions.append(migrateBtn, delOrigBtn);
    row.append(main, actions);
    list.append(row);
  }
}

async function migrateSingleItem(item) {
  if (!window.OncologyDrive?.isConnected()) {
    setFieldCheck('#migrationStatus', 'error', 'Hãy kết nối Google Drive ở tab "Drive & GitHub" trước khi di chuyển tệp.');
    return;
  }
  setFieldCheck('#migrationStatus', '', `Đang tải "${item.name}" từ GitHub để chuyển sang Google Drive…`);
  try {
    const fetchUrl = safeURL(item.downloadUrl) || item.path;
    const res = await fetch(fetchUrl, { cache: 'no-store' });
    if (!res.ok) throw Error(`Không đọc được tệp nguồn (HTTP ${res.status})`);
    const blob = await res.blob();
    const file = new File([blob], item.name, { type: blob.type || 'application/octet-stream' });

    const rootId = extractDriveFolderId($('#driveRootInput')?.value || driveRootFolderId) || DEFAULT_DRIVE_ROOT_ID;
    const category = item.targetCategory || 'protocols';
    const parts = item.path.split('/');
    const specialty = parts.length >= 3 ? parts[1] : '';

    const folderInfo = await window.OncologyDrive.ensureCategoryFolder({ rootFolderId: rootId, category, specialty });
    const upRes = await window.OncologyDrive.resumableUpload({
      file,
      folderId: folderInfo.folderId,
      shareMode: item.shareMode || 'private',
      onProgress: ({ percent }) => {
        setFieldCheck('#migrationStatus', '', `Đang chuyển "${item.name}" sang Google Drive (${percent}%)…`);
      }
    });

    // Verify file exists and is not trashed on Drive
    const verifiedMeta = await window.OncologyDrive.verifyFile(upRes.driveFileId);
    if (!verifiedMeta || verifiedMeta.trashed) {
      throw Error('Không xác minh được tệp sau khi tải lên Google Drive.');
    }

    item.migrated = true;
    item.verified = true;
    item.driveFileId = upRes.driveFileId;
    item.driveUrl = upRes.url;
    item.driveFolderPath = folderInfo.folderPath;

    // Update existing document or create metadata entry in catalog
    const existingDoc = docs.find(d => d.url === item.path || d.id === item.linkedDocId);
    const stemTitle = item.name.replace(/\.[^.]+$/, '');
    if (existingDoc) {
      existingDoc.url = upRes.url;
      existingDoc.storage = 'gdrive';
      existingDoc.driveFileId = upRes.driveFileId;
      existingDoc.fileName = upRes.fileName;
      existingDoc.mimeType = upRes.mimeType;
      existingDoc.fileSize = upRes.fileSize;
      existingDoc.driveFolderPath = folderInfo.folderPath;
      existingDoc.shareMode = item.shareMode || 'private';
      existingDoc.updated = todayStr();
    } else {
      docs.push(canonicalDoc({
        id: genId(),
        title: stemTitle,
        author: '',
        category,
        specialty,
        year: new Date().getFullYear(),
        updated: todayStr(),
        format: item.format,
        keywords: specialty ? [specialty] : [],
        summary: '',
        source: `Di chuyển từ ${item.path}`,
        url: upRes.url,
        storage: 'gdrive',
        driveFileId: upRes.driveFileId,
        fileName: upRes.fileName,
        mimeType: upRes.mimeType,
        fileSize: upRes.fileSize,
        driveFolderPath: folderInfo.folderPath,
        shareMode: item.shareMode || 'private',
        demo: false
      }));
    }

    if (localServerAvailable) {
      await localSaveDocumentsJson();
    } else if (ghAuth?.canPush) {
      const payload = JSON.stringify(buildDocumentsPayload(`https://github.com/${ghAuth.owner}/${ghAuth.repo}`), null, 2) + '\n';
      await ghPutDocumentsJsonWithConflictCheck(payload, `Migrate ${item.name} to Google Drive`);
      originalDocs = clone(docs.map(canonicalDoc));
      baseSignature = JSON.stringify(originalDocs);
      await clearDraftStorage();
    } else {
      await saveDraft();
    }

    filters();
    render();
    renderMigrationList();
    setFieldCheck('#migrationStatus', 'ok', `✓ Đã chuyển & xác minh "${item.name}" trên Google Drive (ID: ${upRes.driveFileId}). Kiểm tra lại trên website rồi mới bấm "Xóa bản gốc GitHub" nếu muốn dọn repo.`);
  } catch (err) {
    setFieldCheck('#migrationStatus', 'error', `Di chuyển "${item.name}" thất bại: ${err.message}`);
  }
}

async function deleteMigratedGithubOriginal(item) {
  if (!item.verified || !item.driveFileId) {
    setFieldCheck('#migrationStatus', 'error', 'Không thể xóa bản gốc khi chưa xác minh tệp mới trên Google Drive.');
    return;
  }
  if (!ghAuth?.canPush) {
    setFieldCheck('#migrationStatus', 'error', 'Cần xác thực GitHub (Fine-grained PAT có quyền Contents: Read and write) ở tab "Drive & GitHub" để xóa bản gốc trên GitHub (không viết lại lịch sử Git).');
    return;
  }
  const ok = await confirmAction({
    title: 'Xác nhận xóa bản gốc trên GitHub',
    message: `Xóa tệp gốc "${item.path}" khỏi nhánh ${ghAuth.branch} trên GitHub?`,
    note: `Bản sao mới đã được xác minh trên Google Drive (ID: ${item.driveFileId}). Thao tác này tạo commit xóa bình thường và KHÔNG viết lại lịch sử Git.`,
    okText: 'Xóa bản gốc trên GitHub',
    danger: true
  });
  if (!ok) return;

  try {
    await ghDeleteFile(ghAuth.owner, ghAuth.repo, item.path, ghAuth.branch, ghAuth.token, `Remove migrated binary ${item.path} (now on Google Drive ${item.driveFileId})`);
    item.deletedFromGithub = true;
    renderMigrationList();
    setFieldCheck('#migrationStatus', 'ok', `✓ Đã xóa bản gốc "${item.path}" trên GitHub bằng commit mới (giữ nguyên lịch sử Git).`);
  } catch (err) {
    setFieldCheck('#migrationStatus', 'error', `Không thể xóa bản gốc trên GitHub: ${err.message}`);
  }
}

$('#scanMigrationBtn').onclick = scanGithubBinaryFiles;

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
    linkCheckResults.clear();
    docs = imported;
    if (Array.isArray(parsed.folders)) folders = parsed.folders.map(canonicalFolder);
    if (typeof parsed.repository === 'string') repository = parsed.repository;
    if (typeof parsed.driveRootFolderId === 'string') driveRootFolderId = parsed.driveRootFolderId;
    if (typeof parsed.googleClientId === 'string') googleClientId = parsed.googleClientId;
    editingId = null;
    await saveDraft();
    filters();
    render();
    switchTab('list');
    showStatus(`Đã nhập ${imported.length} tài liệu từ "${file.name}" và lưu bản nháp vào IndexedDB.`);
  } catch (err) {
    showStatus(`Không thể nhập JSON: ${err.message}`, true);
  }
});

// Initial Boot
(async () => {
  try {
    const r = await fetch('data/documents.json', { cache: 'no-store' });
    if (!r.ok) throw Error(r.status);
    const data = await r.json();
    if (!Array.isArray(data.documents)) throw Error('JSON không hợp lệ');

    originalDocs = data.documents.map(canonicalDoc);
    originalFolders = Array.isArray(data.folders) ? data.folders.map(canonicalFolder) : [];
    baseSignature = JSON.stringify({ docs: originalDocs, folders: originalFolders });
    docs = clone(originalDocs);
    folders = clone(originalFolders);
    repository = data.repository || '';
    driveFolder = data.driveFolder || DEFAULT_DRIVE_FOLDER;
    driveRootFolderId = extractDriveFolderId(data.driveRootFolderId || driveFolder) || DEFAULT_DRIVE_ROOT_ID;
    googleClientId = String(data.googleClientId || '').trim();
    ready = true;
    localServerAvailable = await detectLocalServer();
    syncDriveFolderLinks();

    // Remove legacy localStorage draft key (drafts now live in IndexedDB)
    try { localStorage.removeItem(LEGACY_DRAFT_KEY); } catch {}

    // Restore unsynced draft from IndexedDB if matching current baseSignature
    try {
      if (window.OncologyDraftDB) {
        const saved = await window.OncologyDraftDB.loadDraft();
        if (saved && saved.baseSignature === baseSignature && Array.isArray(saved.docs)) {
          docs = saved.docs.map(canonicalDoc);
          if (Array.isArray(saved.folders)) folders = saved.folders.map(canonicalFolder);
          if (typeof saved.repository === 'string' && saved.repository) repository = saved.repository;
          if (typeof saved.driveRootFolderId === 'string' && saved.driveRootFolderId) driveRootFolderId = saved.driveRootFolderId;
          if (typeof saved.googleClientId === 'string' && saved.googleClientId) googleClientId = saved.googleClientId;
          idbDraftSavedAt = saved.savedAt || null;
        } else if (saved) {
          await window.OncologyDraftDB.clearAll();
        }
      }
    } catch {}

    if ($('#driveRootInput')) $('#driveRootInput').value = driveRootFolderId;
    if ($('#driveClientIdInput') && googleClientId) $('#driveClientIdInput').value = googleClientId;

    updateDriveStatusUI();
    updateIdbDraftUI();
    updateUploadTargetUI();
    filters();
    route();
  } catch (e) {
    $('#items').textContent = 'Không tải được danh mục. Hãy chạy qua HTTP hoặc GitHub Pages, kiểm tra data/documents.json. ' + e.message;
    $('#count').textContent = 'Lỗi tải dữ liệu';
  }
})();
