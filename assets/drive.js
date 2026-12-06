'use strict';

(() => {
  const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
  const DRIVE_API = 'https://www.googleapis.com/drive/v3';
  const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
  const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB chunks (multiple of 256 KB required by Google Drive resumable upload)

  const CATEGORY_FOLDERS = {
    lectures: '01. Lectures',
    trials: '02. Landmark Trials',
    guidelines: '03. Clinical Guidelines',
    protocols: '04. Clinical Protocols',
    calculators: '05. Calculators',
    other: '06. Others',
    backup: '99. Backup'
  };

  // Strictly runtime-only OAuth state (NEVER persisted to localStorage or source code)
  let session = null; // { accessToken, expiresAt, scope, clientId, userEmail, userName }
  let gisLoadedPromise = null;

  function loadGisScript() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    if (gisLoadedPromise) return gisLoadedPromise;
    gisLoadedPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(Error('Không tải được Google Identity Services.')));
        return;
      }
      const s = document.createElement('script');
      s.src = GIS_SCRIPT_URL;
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => {
        gisLoadedPromise = null;
        reject(Error('Không tải được thư viện Google OAuth 2.0 (kiểm tra kết nối mạng).'));
      };
      document.head.append(s);
    });
    return gisLoadedPromise;
  }

  function isConnected() {
    return Boolean(session && session.accessToken && Date.now() < session.expiresAt - 30000);
  }

  function getSession() {
    return isConnected()
      ? {
          userEmail: session.userEmail,
          userName: session.userName,
          scope: session.scope,
          expiresAt: session.expiresAt
        }
      : null;
  }

  async function driveFetch(url, options = {}) {
    if (!isConnected()) {
      throw Error('Phiên Google Drive chưa kết nối hoặc đã hết hạn. Vui lòng kết nối lại.');
    }
    const headers = new Headers(options.headers || {});
    headers.set('Authorization', `Bearer ${session.accessToken}`);
    const res = await fetch(url, { ...options, headers });
    return res;
  }

  async function connect({ clientId, scope = 'https://www.googleapis.com/auth/drive.file' }) {
    const cleanId = String(clientId || '').trim();
    if (!cleanId || !cleanId.endsWith('.apps.googleusercontent.com')) {
      throw Error('OAuth Client ID không hợp lệ (phải có dạng …apps.googleusercontent.com).');
    }
    await loadGisScript();

    const tokenResp = await new Promise((resolve, reject) => {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: cleanId,
        scope,
        callback: resp => {
          if (resp.error) {
            reject(Error(resp.error_description || resp.error));
          } else {
            resolve(resp);
          }
        },
        error_callback: err => {
          reject(Error(err?.message || 'Cửa sổ đăng nhập Google bị đóng hoặc bị chặn bởi trình duyệt.'));
        }
      });
      client.requestAccessToken({ prompt: 'consent' });
    });

    const expiresInSec = Number(tokenResp.expires_in) || 3500;
    session = {
      accessToken: tokenResp.access_token,
      expiresAt: Date.now() + expiresInSec * 1000,
      scope,
      clientId: cleanId,
      userEmail: '',
      userName: ''
    };

    // Fetch minimal user info via Drive about endpoint (works with drive.file and drive scopes)
    try {
      const aboutRes = await driveFetch(`${DRIVE_API}/about?fields=user(displayName,emailAddress)`);
      if (aboutRes.ok) {
        const about = await aboutRes.json();
        session.userEmail = about?.user?.emailAddress || '';
        session.userName = about?.user?.displayName || '';
      }
    } catch {}

    return getSession();
  }

  function disconnect() {
    const token = session?.accessToken;
    session = null;
    if (token && window.google?.accounts?.oauth2?.revoke) {
      try {
        window.google.accounts.oauth2.revoke(token, () => {});
      } catch {}
    }
  }

  function escapeQueryValue(val) {
    return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  async function findOrCreateFolder(name, parentId = '') {
    const safeName = String(name || '').trim().replace(/[\\/]+/g, '-');
    if (!safeName) throw Error('Tên thư mục Google Drive không hợp lệ.');

    const qParts = [
      `name = '${escapeQueryValue(safeName)}'`,
      `mimeType = 'application/vnd.google-apps.folder'`,
      'trashed = false'
    ];
    if (parentId) {
      qParts.push(`'${escapeQueryValue(parentId)}' in parents`);
    }

    const searchUrl = `${DRIVE_API}/files?q=${encodeURIComponent(qParts.join(' and '))}&fields=files(id,name)&pageSize=5&supportsAllDrives=true&includeItemsFromAllDrives=true`;
    const searchRes = await driveFetch(searchUrl);
    if (!searchRes.ok) {
      const err = await searchRes.json().catch(() => ({}));
      throw Error(err?.error?.message || `Không thể tìm thư mục "${safeName}" (HTTP ${searchRes.status}).`);
    }
    const found = await searchRes.json();
    if (Array.isArray(found.files) && found.files.length > 0) {
      return found.files[0];
    }

    const meta = {
      name: safeName,
      mimeType: 'application/vnd.google-apps.folder'
    };
    if (parentId) meta.parents = [parentId];

    const createRes = await driveFetch(`${DRIVE_API}/files?fields=id,name&supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(meta)
    });
    if (!createRes.ok) {
      const err = await createRes.json().catch(() => ({}));
      throw Error(err?.error?.message || `Không thể tạo thư mục "${safeName}" (HTTP ${createRes.status}).`);
    }
    return createRes.json();
  }

  async function ensureCategoryFolder({ rootFolderId = '', category = 'other', specialty = '' }) {
    let rootId = String(rootFolderId || '').trim();
    const pathParts = [];

    if (!rootId) {
      const rootFolder = await findOrCreateFolder('Oncology-Library', '');
      rootId = rootFolder.id;
      pathParts.push('Oncology-Library');
    } else {
      pathParts.push('Oncology-Library');
    }

    const catFolderName = CATEGORY_FOLDERS[category] || CATEGORY_FOLDERS.other;
    const catFolder = await findOrCreateFolder(catFolderName, rootId);
    pathParts.push(catFolderName);

    let targetFolder = catFolder;
    const cleanSpecialty = String(specialty || '').trim();
    if (cleanSpecialty) {
      targetFolder = await findOrCreateFolder(cleanSpecialty, catFolder.id);
      pathParts.push(cleanSpecialty);
    }

    return {
      rootId,
      folderId: targetFolder.id,
      folderPath: pathParts.join(' / ')
    };
  }

  async function listFolders(parentId = '') {
    const qParts = [
      `mimeType = 'application/vnd.google-apps.folder'`,
      'trashed = false'
    ];
    if (parentId) qParts.push(`'${escapeQueryValue(parentId)}' in parents`);
    const url = `${DRIVE_API}/files?q=${encodeURIComponent(qParts.join(' and '))}&fields=files(id,name)&orderBy=name&pageSize=30&supportsAllDrives=true&includeItemsFromAllDrives=true`;
    const res = await driveFetch(url);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw Error(err?.error?.message || `Không thể đọc danh sách thư mục Drive (HTTP ${res.status}).`);
    }
    const data = await res.json();
    return data.files || [];
  }

  async function applySharePermission(fileId, shareMode) {
    if (shareMode !== 'anyone_reader') return;
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw Error(err?.error?.message || `Tệp đã tải lên nhưng chưa thiết lập được quyền chia sẻ (HTTP ${res.status}).`);
    }
  }

  async function resumableUpload({ file, folderId = '', replaceFileId = '', shareMode = 'private', onProgress = null, signal = null }) {
    if (!file || !file.size) throw Error('Tệp rỗng hoặc không hợp lệ.');

    const mimeType = file.type || 'application/octet-stream';
    const metadata = { name: file.name, mimeType };
    if (!replaceFileId && folderId) metadata.parents = [folderId];

    const initUrl = replaceFileId
      ? `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(replaceFileId)}?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,webContentLink&supportsAllDrives=true`
      : `${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,webContentLink&supportsAllDrives=true`;

    const initRes = await driveFetch(initUrl, {
      method: replaceFileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size)
      },
      body: JSON.stringify(metadata),
      signal
    });

    if (!initRes.ok) {
      const err = await initRes.json().catch(() => ({}));
      throw Error(err?.error?.message || `Không thể khởi tạo phiên tải lên Google Drive (HTTP ${initRes.status}).`);
    }

    const uploadUrl = initRes.headers.get('Location');
    if (!uploadUrl) {
      throw Error('Google Drive không trả về địa chỉ Resumable Upload (kiểm tra CORS / OAuth scope).');
    }

    let offset = 0;
    let uploadedData = null;

    while (offset < file.size) {
      if (signal?.aborted) throw Error('Đã hủy tải lên.');
      const end = Math.min(offset + CHUNK_SIZE, file.size);
      const chunk = file.slice(offset, end);

      const putRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': mimeType,
          'Content-Range': `bytes ${offset}-${end - 1}/${file.size}`
        },
        body: chunk,
        signal
      });

      if (putRes.status === 308) {
        const range = putRes.headers.get('Range');
        if (range) {
          const m = range.match(/bytes=0-(\d+)/);
          offset = m ? Number(m[1]) + 1 : end;
        } else {
          offset = end;
        }
        if (onProgress) onProgress({ loaded: offset, total: file.size, percent: Math.round((offset / file.size) * 100) });
      } else if (putRes.ok) {
        uploadedData = await putRes.json();
        offset = file.size;
        if (onProgress) onProgress({ loaded: file.size, total: file.size, percent: 100 });
      } else {
        const errText = await putRes.text().catch(() => '');
        throw Error(`Lỗi trong quá trình tải lên (HTTP ${putRes.status}): ${errText.slice(0, 160)}`);
      }
    }

    if (!uploadedData?.id) {
      throw Error('Không nhận được Google Drive File ID sau khi tải lên.');
    }

    if (shareMode === 'anyone_reader') {
      await applySharePermission(uploadedData.id, shareMode);
    }

    return {
      driveFileId: uploadedData.id,
      fileName: uploadedData.name || file.name,
      mimeType: uploadedData.mimeType || mimeType,
      fileSize: Number(uploadedData.size || file.size),
      url: `https://drive.google.com/file/d/${uploadedData.id}/view`,
      previewUrl: `https://drive.google.com/file/d/${uploadedData.id}/preview`,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${uploadedData.id}`
    };
  }

  async function trashFile(fileId) {
    if (!fileId) return null;
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw Error(err?.error?.message || `Không thể xóa tệp trên Google Drive (HTTP ${res.status}).`);
    }
    return res.json();
  }

  async function verifyFile(fileId) {
    if (!fileId) return { ok: false, error: 'Thiếu File ID.' };
    const res = await driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,trashed&supportsAllDrives=true`);
    if (!res.ok) {
      return { ok: false, status: res.status };
    }
    const data = await res.json();
    return { ok: !data.trashed, data };
  }

  window.OncologyDrive = {
    CATEGORY_FOLDERS,
    connect,
    disconnect,
    isConnected,
    getSession,
    findOrCreateFolder,
    ensureCategoryFolder,
    listFolders,
    resumableUpload,
    trashFile,
    verifyFile
  };
})();
