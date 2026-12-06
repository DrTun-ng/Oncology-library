'use strict';

(() => {
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined && text !== null) e.textContent = String(text);
    if (cls) e.className = cls;
    return e;
  };

  const normalize = s => String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

  // Accept both Vietnamese comma (,) and dot (.) decimal separators
  function parseNum(raw) {
    const s = String(raw ?? '').trim().replace(',', '.');
    if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function fmt(n, digits = 1) {
    if (!Number.isFinite(n)) return '—';
    return Number(n.toFixed(digits)).toLocaleString('vi-VN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits
    });
  }

  const TOPICS = [
    {
      id: 'hyponatremia',
      icon: '💧',
      title: 'Hạ Natri máu',
      subtitle: 'Hyponatremia · Điện giải',
      badge: 'Điện giải · Hồi sức tích cực',
      source: 'Phác đồ HSTC – HẠ NATRI MÁU.docx',
      keywords: 'ha natri mau hyponatremia siadh nacl 3% adrogue madias myelin ods phu nao',
      tabs: [
        { id: 'calc', label: 'Tính Bù Dịch & Tốc Độ Truyền' },
        { id: 'emerg', label: 'Cấp Cứu & Pha NaCl 3%' },
        { id: 'volume', label: 'Xử Trí Theo Thể Tích & SIADH' },
        { id: 'diag', label: 'Chẩn Đoán & Nguyên Nhân' }
      ]
    },
    {
      id: 'hypernatremia',
      icon: '🧪',
      title: 'Tăng Natri máu',
      subtitle: 'Hypernatremia · Điện giải',
      badge: 'Điện giải · Hồi sức tích cực',
      source: 'Phác đồ HSTC – TĂNG NATRI MÁU.docx',
      keywords: 'tang natri mau hypernatremia thieu nuoc glucose 5% nacl 0.45% dai thao nhat',
      tabs: [
        { id: 'calc', label: 'Tính Thiếu Nước & Tốc Độ Bù' },
        { id: 'fluids', label: 'Chọn Dịch Theo Thể Tích' },
        { id: 'diag', label: 'Chẩn Đoán & Nguyên Nhân' }
      ]
    },
    {
      id: 'hypokalemia',
      icon: '⚡',
      title: 'Hạ Kali máu',
      subtitle: 'Hypokalemia · Điện giải',
      badge: 'Điện giải · Hồi sức tích cực',
      source: 'Phác đồ HSTC – HẠ KALI MÁU.docx',
      keywords: 'ha kali mau hypokalemia kcl song u xoan dinh digoxin westphal tmtt',
      tabs: [
        { id: 'calc', label: 'Phác Đồ & Tốc Độ Bù KCl' },
        { id: 'safety', label: 'Nguyên Tắc An Toàn & Pha Truyền' },
        { id: 'diag', label: 'Chẩn Đoán, ECG & Nguyên Nhân' }
      ]
    },
    {
      id: 'hyperkalemia',
      icon: '❤',
      title: 'Tăng Kali máu',
      subtitle: 'Hyperkalemia · Điện giải',
      badge: 'Điện giải · Hồi sức tích cực',
      source: 'Phác đồ HSTC – TĂNG KALI MÁU.docx',
      keywords: 'tang kali mau hyperkalemia calci clorua insulin glucose albuterol kayexalate loc mau tls ly giai khoi u',
      tabs: [
        { id: 'calc', label: 'Đánh Giá & Phác Đồ Xử Trí' },
        { id: 'drugs', label: 'Bảng Thuốc & Cơ Chế Tác Dụng' },
        { id: 'diag', label: 'ECG, Nguyên Nhân & Giả Tăng Kali' }
      ]
    }
  ];

  const UPCOMING_TOPICS = ['Tăng Calci máu', 'Hạ Albumin máu', 'Huyết khối TM Ung thư (CAT)', 'Hội chứng ly giải khối u (TLS)'];

  // Empty default states (safety-first: never pre-fill patient parameters!)
  function defaultState() {
    return {
      hyponatremia: {
        severe: false,
        sex: '',
        weight: '',
        naCurrent: '',
        naTarget: '',
        fluid: '',
        hours: '',
        ecv: '',
        addedK: '0',
        glucose: '',
        deltaProtLip: ''
      },
      hypernatremia: {
        acute: false,
        sex: '',
        weight: '',
        naCurrent: '',
        naTarget: '',
        fluid: '',
        hours: '',
        ecv: '',
        includeInsensible: true,
        uv: '',
        uNa: '',
        uK: '',
        glucose: ''
      },
      hypokalemia: {
        severe: false,
        digoxin: false,
        kCurrent: '',
        route: '',
        kclGrams: '',
        volumeMl: '',
        hours: '',
        ph: ''
      },
      hyperkalemia: {
        kCurrent: '',
        ecg: '',
        urine: '',
        phGroup: '',
        phExact: '',
        pseudoCheck: false
      }
    };
  }

  let state = defaultState();
  let activeTopicId = TOPICS[0].id;
  let activeSubTab = TOPICS[0].tabs[0].id;
  let topicSearch = '';
  let rootEl = null;

  // --- Shared UI Building Blocks ---

  function makeInfoCard(title, items, tone = '') {
    const card = el('div', undefined, `calc-proto-card ${tone}`.trim());
    card.append(el('h4', title));
    if (Array.isArray(items)) {
      const ul = el('ul');
      for (const it of items) {
        const li = el('li');
        if (typeof it === 'string') li.textContent = it;
        else {
          li.append(el('strong', it.label + ': '), document.createTextNode(it.text));
        }
        ul.append(li);
      }
      card.append(ul);
    } else if (typeof items === 'string') {
      card.append(el('p', items));
    }
    return card;
  }

  function makeToggleGroup(options, currentVal, onChange) {
    const wrap = el('div', undefined, 'calc-seg');
    for (const opt of options) {
      const btn = el('button', opt.label, currentVal === opt.value ? 'active' : '');
      btn.type = 'button';
      btn.onclick = () => onChange(opt.value);
      wrap.append(btn);
    }
    return wrap;
  }

  function makeInputBox({ id, label, required = false, value, placeholder, unit, hint, quickChips, onChange }) {
    const box = el('div', undefined, 'calc-field');
    const head = el('div', undefined, 'calc-field-head');
    const lbl = el('label');
    lbl.setAttribute('for', id);
    lbl.textContent = label + (required ? ' *' : '');
    head.append(lbl);
    if (quickChips && quickChips.length) {
      const chips = el('div', undefined, 'calc-quick-chips');
      for (const ch of quickChips) {
        const b = el('button', ch.label, String(value) === String(ch.value) ? 'active' : '');
        b.type = 'button';
        b.onclick = () => onChange(String(ch.value));
        chips.append(b);
      }
      head.append(chips);
    }
    box.append(head);

    const row = el('div', undefined, 'calc-input-wrap');
    const inp = el('input');
    inp.type = 'text';
    inp.inputMode = 'decimal';
    inp.id = id;
    inp.value = value ?? '';
    inp.placeholder = placeholder || '';
    inp.autocomplete = 'off';
    inp.addEventListener('input', e => onChange(e.target.value, true));
    row.append(inp);
    if (unit) row.append(el('span', unit, 'calc-unit'));
    box.append(row);

    if (hint) box.append(el('div', hint, 'calc-hint'));
    return box;
  }

  function makeSelectableCards(options, currentVal, onChange, cols = 2) {
    const grid = el('div', undefined, `calc-choice-grid cols-${cols}`);
    for (const opt of options) {
      const btn = el('button', undefined, `calc-choice-card${currentVal === opt.value ? ' active' : ''}`);
      btn.type = 'button';
      btn.append(
        el('strong', opt.title),
        el('span', opt.line1, 'calc-choice-meta'),
        opt.line2 ? el('small', opt.line2) : el('small', '')
      );
      btn.onclick = () => onChange(opt.value);
      grid.append(btn);
    }
    return grid;
  }

  function makeRedFlagSwitch({ title, desc, checked, onChange }) {
    const label = el('label', undefined, `calc-flag-box${checked ? ' active' : ''}`);
    const info = el('div');
    info.append(el('strong', title), el('small', desc));
    const chk = el('input');
    chk.type = 'checkbox';
    chk.checked = Boolean(checked);
    chk.addEventListener('change', e => onChange(e.target.checked));
    label.append(info, chk);
    return label;
  }

  function renderLockedPanel({ missingItems, totalReq, safetyTitle, safetyBullets }) {
    const done = totalReq - missingItems.length;
    const panel = el('div', undefined, 'calc-result-card calc-locked');

    const head = el('div', undefined, 'calc-lock-head');
    head.append(
      el('span', '🔒', 'calc-lock-icon'),
      (() => {
        const d = el('div');
        d.append(
          el('h3', 'Nhập đầy đủ thông số bệnh nhân để tính phác đồ'),
          el('p', 'Khu vực kết quả đang khóa an toàn. Ứng dụng không điền sẵn số liệu bệnh nhân mặc định để tránh nhầm lẫn y lệnh tại giường bệnh.', 'meta')
        );
        return d;
      })()
    );
    panel.append(head);

    const progBox = el('div', undefined, 'calc-missing-box');
    const progHead = el('div', undefined, 'calc-prog-head');
    progHead.append(
      el('strong', `Còn thiếu ${missingItems.length} thông số bắt buộc:`),
      el('span', `${done}/${totalReq}`, 'calc-prog-num')
    );
    const track = el('div', undefined, 'calc-prog-track');
    const fill = el('div', undefined, 'calc-prog-fill');
    fill.style.width = `${Math.round((done / totalReq) * 100)}%`;
    track.append(fill);
    progBox.append(progHead, track);

    const list = el('div', undefined, 'calc-missing-list');
    for (const item of missingItems) {
      const btn = el('button', undefined, 'calc-missing-item');
      btn.type = 'button';
      btn.append(el('span', `• ${item.label}`), el('span', '→'));
      btn.onclick = () => {
        const target = item.focusId && document.getElementById(item.focusId);
        if (target) {
          target.focus();
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      };
      list.append(btn);
    }
    progBox.append(list);
    panel.append(progBox);

    const safeBox = el('div', undefined, 'calc-safety-box');
    safeBox.append(el('strong', safetyTitle));
    const ul = el('ul');
    for (const b of safetyBullets) ul.append(el('li', b));
    safeBox.append(ul);
    panel.append(safeBox);

    return panel;
  }

  function makeMetricGrid(items) {
    const grid = el('div', undefined, 'calc-metric-grid');
    for (const it of items) {
      const box = el('div', undefined, `calc-metric${it.tone ? ' ' + it.tone : ''}`);
      box.append(
        el('span', it.label, 'calc-metric-label'),
        el('strong', it.value, 'calc-metric-val'),
        it.sub ? el('small', it.sub) : el('small', '')
      );
      grid.append(box);
    }
    return grid;
  }

  function makeAlert(tone, title, text) {
    const box = el('div', undefined, `calc-alert ${tone}`);
    box.append(el('strong', title), el('p', text));
    return box;
  }

  // =========================================================================
  // 1. HẠ NATRI MÁU (HYPONATREMIA)
  // =========================================================================

  const HYPO_FLUIDS = [
    { value: 'nacl3', title: 'NaCl 3%', na: 513, k: 0, line1: 'Na⁺: 513 mmol/L', line2: 'Ưu trương (hạ Na nặng)' },
    { value: 'nacl09', title: 'NaCl 0,9%', na: 154, k: 0, line1: 'Na⁺: 154 mmol/L', line2: 'Đẳng trương (bù cả nước & Na)' },
    { value: 'rl', title: 'Ringer Lactate', na: 130, k: 4, line1: 'Na⁺: 130 mmol/L · +K⁺: 4', line2: 'Cân bằng (130 Na⁺)' },
    { value: 'nacl10', title: 'NaCl 10%', na: 1710, k: 0, line1: '1 ống 10 mL = 1 g = 17 mmol', line2: 'Ưu trương đậm đặc (pha truyền)' }
  ];

  function renderHyponatremiaCalc(leftCol, rightCol) {
    const s = state.hyponatremia;
    const reqChecks = [
      { ok: s.sex === 'male' || s.sex === 'female', label: 'Giới tính (Nam / Nữ)', focusId: 'hypo-sex' },
      { ok: (parseNum(s.weight) || 0) > 0, label: 'Cân nặng (kg)', focusId: 'hypo-weight' },
      { ok: parseNum(s.naCurrent) !== null && parseNum(s.naCurrent) > 60 && parseNum(s.naCurrent) < 200, label: 'Na⁺ máu hiện tại (mmol/L)', focusId: 'hypo-na' },
      { ok: parseNum(s.naTarget) !== null && parseNum(s.naTarget) > 60 && parseNum(s.naTarget) < 200, label: 'Na⁺ mục tiêu (mmol/L)', focusId: 'hypo-target' },
      { ok: Boolean(s.fluid), label: 'Loại dịch truyền lựa chọn', focusId: 'hypo-fluid' },
      { ok: (parseNum(s.hours) || 0) > 0, label: 'Thời gian truyền (giờ)', focusId: 'hypo-hours' }
    ];
    const missing = reqChecks.filter(x => !x.ok);

    // Header
    const head = el('div', undefined, 'calc-card-head');
    const titleWrap = el('div');
    titleWrap.append(
      el('h3', 'Thông số bệnh nhân'),
      el('div', `Đã nhập ${reqChecks.length - missing.length}/${reqChecks.length} thông số bắt buộc`, 'meta')
    );
    const resetBtn = el('button', '↺ Ca mới / Xóa trắng', 'danger-ghost calc-sm-btn');
    resetBtn.type = 'button';
    resetBtn.onclick = () => {
      state.hyponatremia = defaultState().hyponatremia;
      renderBody();
    };
    head.append(titleWrap, resetBtn);
    leftCol.append(head);

    leftCol.append(makeRedFlagSwitch({
      title: 'Hạ Na⁺ cấp (< 48 giờ) hoặc có triệu chứng thần kinh nặng?',
      desc: 'Buồn nôn, nôn, đau đầu, lẫn lộn, mê sảng, co giật, hôn mê – Áp dụng mục tiêu cấp cứu 2–3 mmol/L trong 2 giờ đầu.',
      checked: s.severe,
      onChange: v => { s.severe = v; renderRightOnly(); }
    }));

    const sec1 = el('div', undefined, 'calc-sec-label');
    sec1.append(el('span', '1. THÔNG SỐ BẮT BUỘC'), el('span', 'Hỗ trợ nhập dấu phẩy (,) hoặc chấm (.)'));
    leftCol.append(sec1);

    // Sex + Weight
    const row1 = el('div', undefined, 'calc-grid-2');
    const sexBox = el('div', undefined, 'calc-field');
    sexBox.id = 'hypo-sex';
    sexBox.tabIndex = -1;
    const sexHead = el('div', undefined, 'calc-field-head');
    sexHead.append(el('label', 'Giới tính *'), el('span', s.sex ? (s.sex === 'male' ? 'Hệ số TBW: 0,6' : 'Hệ số TBW: 0,5') : 'Chưa chọn', 'calc-badge-mini'));
    sexBox.append(sexHead, makeToggleGroup(
      [{ value: 'male', label: 'Nam (× 0,6)' }, { value: 'female', label: 'Nữ (× 0,5)' }],
      s.sex,
      v => { s.sex = v; renderBody(); }
    ));
    row1.append(sexBox, makeInputBox({
      id: 'hypo-weight',
      label: 'Cân nặng',
      required: true,
      value: s.weight,
      placeholder: 'Ví dụ: 60',
      unit: 'kg',
      onChange: (v, live) => { s.weight = v; live ? renderRightOnly() : renderBody(); }
    }));
    leftCol.append(row1);

    // Na current + Na target
    const row2 = el('div', undefined, 'calc-grid-2');
    row2.append(
      makeInputBox({
        id: 'hypo-na',
        label: 'Na⁺ máu hiện tại',
        required: true,
        value: s.naCurrent,
        placeholder: 'Ví dụ: 118',
        unit: 'mmol/L',
        onChange: (v, live) => { s.naCurrent = v; live ? renderRightOnly() : renderBody(); }
      }),
      makeInputBox({
        id: 'hypo-target',
        label: 'Na⁺ mục tiêu',
        required: true,
        value: s.naTarget,
        placeholder: 'Ví dụ: 124',
        unit: 'mmol/L',
        onChange: (v, live) => { s.naTarget = v; live ? renderRightOnly() : renderBody(); }
      })
    );
    leftCol.append(row2);

    // Fluid selection
    const fluidBox = el('div', undefined, 'calc-field');
    fluidBox.id = 'hypo-fluid';
    fluidBox.tabIndex = -1;
    const fHead = el('div', undefined, 'calc-field-head');
    fHead.append(el('label', 'Loại dịch truyền lựa chọn *'), el('span', s.fluid ? HYPO_FLUIDS.find(x => x.value === s.fluid)?.title : 'Chưa chọn dịch', 'calc-badge-mini'));
    fluidBox.append(fHead, makeSelectableCards(HYPO_FLUIDS, s.fluid, v => { s.fluid = v; renderBody(); }, 2));
    leftCol.append(fluidBox);

    // Hours
    leftCol.append(makeInputBox({
      id: 'hypo-hours',
      label: 'Thời gian truyền',
      required: true,
      value: s.hours,
      placeholder: 'Ví dụ: 24',
      unit: 'giờ',
      quickChips: [
        { label: '2h', value: '2' },
        { label: '6h', value: '6' },
        { label: '12h', value: '12' },
        { label: '24h', value: '24' }
      ],
      onChange: (v, live) => { s.hours = v; live ? renderRightOnly() : renderBody(); }
    }));

    // Optional Section 2
    const sec2 = el('div', undefined, 'calc-sec-label');
    sec2.append(el('span', '2. TÙY CHỌN LÂM SÀNG NHANH (BỔ SUNG)'));
    leftCol.append(sec2);

    const ecvBox = el('div', undefined, 'calc-field');
    ecvBox.append(
      el('label', 'Trạng thái thể tích dịch ngoài tế bào (ECV) – Gợi ý xử trí'),
      makeToggleGroup(
        [
          { value: 'hypo', label: 'Giảm thể tích' },
          { value: 'eu', label: 'Đẳng thể tích (SIADH)' },
          { value: 'hyper', label: 'Tăng thể tích (Phù)' }
        ],
        s.ecv,
        v => { s.ecv = s.ecv === v ? '' : v; renderBody(); }
      )
    );
    leftCol.append(ecvBox);

    const optRow = el('div', undefined, 'calc-grid-2');
    optRow.append(
      makeInputBox({
        id: 'hypo-addedk',
        label: 'K⁺ pha thêm vào 1 lít dịch',
        value: s.addedK,
        placeholder: '0',
        unit: 'mmol/L',
        hint: 'Tính gộp trong công thức Adrogué-Madias',
        onChange: (v, live) => { s.addedK = v; live ? renderRightOnly() : renderBody(); }
      }),
      makeInputBox({
        id: 'hypo-glucose',
        label: 'Đường máu (hiệu chỉnh Na⁺)',
        value: s.glucose,
        placeholder: 'VD: 22,4',
        unit: 'mmol/L',
        hint: 'Na hiệu chỉnh = Na + [(Glu - 5,6)/5,6] × 1,6',
        onChange: (v, live) => { s.glucose = v; live ? renderRightOnly() : renderBody(); }
      })
    );
    leftCol.append(optRow);

    leftCol.append(makeInputBox({
      id: 'hypo-protlip',
      label: 'Chênh lệch Protit + Lipit tăng – ∆(protit + lipit)',
      value: s.deltaProtLip,
      placeholder: 'VD: 20 (tùy chọn)',
      unit: 'g/L',
      hint: 'Na hiệu chỉnh = Na đo + 0,16 × ∆(protit + lipit) (phân biệt hạ Na giả)',
      onChange: (v, live) => { s.deltaProtLip = v; live ? renderRightOnly() : renderBody(); }
    }));

    // Sample button
    const foot = el('div', undefined, 'calc-sample-bar');
    foot.append(el('span', 'Kiểm thử nhanh giao diện (không tự điền mặc định):', 'meta'));
    const sampleBtn = el('button', '🧪 Điền ca mẫu để kiểm thử', 'calc-sm-btn');
    sampleBtn.type = 'button';
    sampleBtn.onclick = () => {
      state.hyponatremia = {
        severe: false,
        sex: 'male',
        weight: '60',
        naCurrent: '118',
        naTarget: '124',
        fluid: 'nacl3',
        hours: '24',
        ecv: 'eu',
        addedK: '0',
        glucose: '',
        deltaProtLip: ''
      };
      renderBody();
    };
    foot.append(sampleBtn);
    leftCol.append(foot);

    // --- Right Column (Result or Locked) ---
    function renderRight() {
      rightCol.replaceChildren();
      const sNow = state.hyponatremia;
      const curMissing = [
        { ok: sNow.sex === 'male' || sNow.sex === 'female', label: 'Giới tính (Nam / Nữ)', focusId: 'hypo-sex' },
        { ok: (parseNum(sNow.weight) || 0) > 0, label: 'Cân nặng (kg)', focusId: 'hypo-weight' },
        { ok: parseNum(sNow.naCurrent) !== null && parseNum(sNow.naCurrent) > 60 && parseNum(sNow.naCurrent) < 200, label: 'Na⁺ máu hiện tại (mmol/L)', focusId: 'hypo-na' },
        { ok: parseNum(sNow.naTarget) !== null && parseNum(sNow.naTarget) > 60 && parseNum(sNow.naTarget) < 200, label: 'Na⁺ mục tiêu (mmol/L)', focusId: 'hypo-target' },
        { ok: Boolean(sNow.fluid), label: 'Loại dịch truyền lựa chọn', focusId: 'hypo-fluid' },
        { ok: (parseNum(sNow.hours) || 0) > 0, label: 'Thời gian truyền (giờ)', focusId: 'hypo-hours' }
      ].filter(x => !x.ok);

      if (curMissing.length) {
        rightCol.append(renderLockedPanel({
          missingItems: curMissing,
          totalReq: 6,
          safetyTitle: 'Ngưỡng an toàn phòng tiêu myelin cầu não (HSTC):',
          safetyBullets: [
            'Mạn tính (> 48h) / không triệu chứng: tăng ≤ 0,5 mmol/L/giờ và tối đa 8–12 mmol/L/24 giờ.',
            'Cấp tính (< 48h) / triệu chứng thần kinh nặng: tăng 2–3 mmol/L trong 2 giờ đầu, sau đó ≤ 0,5 mmol/L/giờ và ≤ 12 mmol/L/24 giờ.',
            'Hạ Natri máu nặng khi Na⁺ < 125 mmol/L và/hoặc có triệu chứng thần kinh trung ương.'
          ]
        }));
        return;
      }

      const w = parseNum(sNow.weight);
      const naCur = parseNum(sNow.naCurrent);
      const naTgt = parseNum(sNow.naTarget);
      const hrs = parseNum(sNow.hours);
      const addedK = Math.max(0, parseNum(sNow.addedK) || 0);
      const fluid = HYPO_FLUIDS.find(f => f.value === sNow.fluid);
      const tbw = w * (sNow.sex === 'male' ? 0.6 : 0.5);
      const deltaTarget = naTgt - naCur;
      const naDeficit = tbw * deltaTarget;
      const naclGrams = naDeficit * 0.06;
      const infusateOsm = fluid.na + fluid.k + addedK;
      const deltaPerLiter = (infusateOsm - naCur) / (tbw + 1);
      const ratePerHour = deltaTarget / hrs;
      const projected24h = ratePerHour * 24;

      const card = el('div', undefined, 'calc-result-card');
      card.append(el('h3', 'Kết quả tính toán phác đồ bù Natri'));

      // Validation & Clinical Alerts
      if (naCur >= 135) {
        card.append(makeAlert('warn', 'Lưu ý giá trị Na⁺ hiện tại', `Na⁺ máu hiện tại (${fmt(naCur, 1)} mmol/L) không thấp hơn ngưỡng hạ Natri máu (< 135 mmol/L).`));
      } else if (naCur < 125) {
        card.append(makeAlert('danger', 'HẠ NATRI MÁU NẶNG (< 125 mmol/L)', 'Nguy cơ phù não, co giật, tổn thương TKTW. Cần theo dõi sát điện giải mỗi 3–6 giờ và bilan dịch vào-ra.'));
      }

      if (deltaTarget <= 0) {
        card.append(makeAlert('danger', 'Na⁺ mục tiêu phải lớn hơn Na⁺ hiện tại', 'Vui lòng nhập Na⁺ mục tiêu cao hơn Na⁺ hiện tại để tính tốc độ bù.'));
      } else {
        if (sNow.severe) {
          if (hrs <= 2 && deltaTarget > 3.5) {
            card.append(makeAlert('danger', 'VƯỢT MỤC TIÊU 2 GIỜ ĐẦU', `Phác đồ HSTC khuyến cáo tăng 2–3 mmol/L trong 2 giờ đầu (hiện đặt +${fmt(deltaTarget, 1)} mmol/L trong ${fmt(hrs, 1)}h).`));
          } else if (hrs > 2 && (ratePerHour > 0.5 || deltaTarget > 12)) {
            card.append(makeAlert('danger', 'CẢNH BÁO NGUY CƠ TIÊU MYELIN CẦU NÃO', `Tốc độ tăng ${fmt(ratePerHour, 2)} mmol/L/giờ (tổng +${fmt(deltaTarget, 1)} mmol/L). Sau 2 giờ đầu cần giữ ≤ 0,5 mmol/L/giờ và tổng ≤ 12 mmol/L/24 giờ.`));
          } else {
            card.append(makeAlert('ok', 'Trong ngưỡng an toàn cấp cứu', `Mức tăng dự kiến +${fmt(deltaTarget, 1)} mmol/L trong ${fmt(hrs, 1)} giờ (${fmt(ratePerHour, 2)} mmol/L/giờ).`));
          }
        } else {
          if (ratePerHour > 0.5 || deltaTarget > 12 || (hrs >= 24 && projected24h > 12)) {
            card.append(makeAlert('danger', 'CẢNH BÁO VƯỢT NGƯỠNG AN TOÀN TIÊU MYELIN', `Tốc độ ${fmt(ratePerHour, 2)} mmol/L/giờ (quy đổi ${fmt(projected24h, 1)} mmol/L/24h) vượt giới hạn ≤ 0,5 mmol/L/giờ hoặc 8–12 mmol/L/24 giờ với hạ Na mạn tính!`));
          } else if (projected24h > 8) {
            card.append(makeAlert('warn', 'Tiệm cận giới hạn trên (8–12 mmol/L/24h)', `Quy đổi 24h là +${fmt(projected24h, 1)} mmol/L. Theo dõi Na⁺ máu sát mỗi 3–6 giờ để tránh tăng quá mức.`));
          } else {
            card.append(makeAlert('ok', 'Tốc độ điều chỉnh an toàn', `Mức tăng ${fmt(ratePerHour, 2)} mmol/L/giờ (quy đổi +${fmt(projected24h, 1)} mmol/L/24h) phù hợp ngưỡng ≤ 0,5 mmol/L/giờ và 8–12 mmol/L/24h.`));
          }
        }

        if (deltaPerLiter <= 0) {
          card.append(makeAlert('danger', `${fluid.title} không làm tăng Na⁺ máu`, `∆Na⁺/1L = ${fmt(deltaPerLiter, 2)} mmol/L (≤ 0). Hãy chọn dịch có nồng độ Na⁺ cao hơn (ví dụ NaCl 0,9% hoặc NaCl 3%).`));
        } else {
          const volMl = (deltaTarget / deltaPerLiter) * 1000;
          const mlPerHour = volMl / hrs;
          card.append(makeMetricGrid([
            { label: `Tốc độ truyền ${fluid.title}`, value: `${fmt(mlPerHour, 1)} mL/giờ`, sub: `Tổng ${fmt(volMl, 0)} mL trong ${fmt(hrs, 1)} giờ`, tone: 'highlight' },
            { label: '∆Na⁺ ước tính / 1 lít dịch', value: `+${fmt(deltaPerLiter, 2)} mmol/L`, sub: 'Công thức Adrogué-Madias' },
            { label: 'Lượng Na⁺ cần bù', value: `${fmt(naDeficit, 1)} mmol`, sub: `≈ ${fmt(naclGrams, 2)} g NaCl (1 mmol = 0,06 g)` },
            { label: 'Tổng lượng nước (TBW)', value: `${fmt(tbw, 1)} L`, sub: `${sNow.sex === 'male' ? 'Nam: kg × 0,6' : 'Nữ: kg × 0,5'}` }
          ]));
        }
      }

      // Optional corrections
      const glu = parseNum(sNow.glucose);
      if (glu !== null && glu > 5.6) {
        const naCorrGlu = naCur + ((glu - 5.6) / 5.6) * 1.6;
        card.append(makeAlert('info', 'Na⁺ hiệu chỉnh theo Đường máu', `Na⁺ hiệu chỉnh = ${fmt(naCorrGlu, 1)} mmol/L (Đường máu ${fmt(glu, 1)} mmol/L). ${naCorrGlu >= 135 ? 'Gợi ý hạ Na⁺ giả do tăng đường máu!' : 'Vẫn còn hạ Na⁺ thực sự.'}`));
      }
      const dpl = parseNum(sNow.deltaProtLip);
      if (dpl !== null && dpl > 0) {
        const naCorrPl = naCur + 0.16 * dpl;
        card.append(makeAlert('info', 'Na⁺ hiệu chỉnh theo Protit + Lipit tăng', `Na⁺ hiệu chỉnh = ${fmt(naCorrPl, 1)} mmol/L (∆ = ${fmt(dpl, 1)} g/L). ${naCorrPl >= 135 ? 'Gợi ý giả hạ Na⁺ máu (ALTT 280–290 mOsmol/L).' : ''}`));
      }

      // ECV guidance
      if (sNow.ecv === 'hyper') {
        card.append(makeInfoCard('Gợi ý xử trí – Hạ Na⁺ tăng thể tích (ứ muối nước)', [
          'Hạn chế nước (< 300 mL/ngày) và hạn chế muối (3–6 g NaCl/ngày).',
          'Lợi tiểu thải nước & muối: Furosemid 40–60 mg/ngày (chú ý bù Kali).'
        ]));
      } else if (sNow.ecv === 'eu') {
        card.append(makeInfoCard('Gợi ý xử trí – Hạ Na⁺ đẳng thể tích (SIADH)', [
          'Chủ yếu hạn chế nước (500 mL/ngày). SIADH có thể phối hợp lợi tiểu quai, demeclocycline; ngừng thiazid; bù hormon nếu suy giáp/suy thượng thận.',
          'Nếu nặng (Na⁺ < 125 hoặc có triệu chứng TKTW): truyền NaCl ưu trương, có thể kết hợp Furosemid 40–60 mg tiêm TM.'
        ]));
      } else if (sNow.ecv === 'hypo') {
        card.append(makeInfoCard('Gợi ý xử trí – Hạ Na⁺ giảm thể tích', [
          'Điều trị nguyên nhân song song bù Na⁺. Không triệu chứng: bù NaCl đường tiêu hóa; tổn thương cơ chấn thương: truyền NaCl 0,9%.',
          'Nếu nặng (Na⁺ < 125, triệu chứng TKTW) hoặc rối loạn tiêu hóa: truyền NaCl ưu trương đường TM.'
        ]));
      }

      card.append(makeInfoCard('Theo dõi theo phác đồ HSTC', [
        'Theo dõi chặt chẽ bilan nước vào-ra và cân người bệnh hàng ngày.',
        'Xét nghiệm lại điện giải máu mỗi 3–6 giờ/lần để điều chỉnh tốc độ truyền kịp thời.'
      ]));

      rightCol.append(card);
    }

    function renderRightOnly() {
      const done = [
        s.sex === 'male' || s.sex === 'female',
        (parseNum(s.weight) || 0) > 0,
        parseNum(s.naCurrent) !== null && parseNum(s.naCurrent) > 60 && parseNum(s.naCurrent) < 200,
        parseNum(s.naTarget) !== null && parseNum(s.naTarget) > 60 && parseNum(s.naTarget) < 200,
        Boolean(s.fluid),
        (parseNum(s.hours) || 0) > 0
      ].filter(Boolean).length;
      titleWrap.querySelector('.meta').textContent = `Đã nhập ${done}/6 thông số bắt buộc`;
      renderRight();
    }

    renderRight();
  }

  function renderHyponatremiaTab(tabId, wrap) {
    if (tabId === 'emerg') {
      wrap.append(
        makeAlert('danger', 'CẤP CỨU – HẠ NATRI MÁU CẤP (< 48h) HOẶC CÓ TRIỆU CHỨNG THẦN KINH NẶNG', 'Mục tiêu theo phác đồ HSTC: điều chỉnh Na⁺ máu tăng 2–3 mmol/L trong 2 giờ đầu, sau đó tăng không quá 0,5 mmol/L/giờ và tổng không quá 12 mmol/L trong 24 giờ.'),
        (() => {
          const grid = el('div', undefined, 'calc-grid-2');
          grid.append(
            makeInfoCard('Quy đổi chuẩn dung dịch NaCl (HSTC)', [
              { label: '1 g NaCl', text: '17 mmol Na⁺' },
              { label: '1 mmol Na⁺', text: '0,06 g NaCl' },
              { label: '1 ống NaCl 10% (10 mL)', text: '1 g NaCl = 17 mmol Na⁺' },
              { label: '1000 mL NaCl 0,9%', text: '154 mmol Na⁺' },
              { label: '1000 mL NaCl 3%', text: '513 mmol Na⁺' },
              { label: '1000 mL Ringer Lactate', text: '130 mmol Na⁺ (+ 4 mmol K⁺)' }
            ], 'tone-info'),
            makeInfoCard('Hướng dẫn pha NaCl 3% thực hành tại khoa', [
              { label: 'Pha 100 mL NaCl 3%', text: 'Lấy 1 chai NaCl 0,9% 100 mL → rút bỏ 23 mL → bơm thêm 23 mL NaCl 10% (~2,3 ống 10 mL), lắc đều (≈ 51,3 mmol Na⁺ / 3 g NaCl).' },
              { label: 'Pha 500 mL NaCl 3%', text: 'Lấy 1 chai NaCl 0,9% 500 mL → rút bỏ 115 mL → bơm thêm 115 mL NaCl 10% (~11,5 ống 10 mL), lắc đều (≈ 256,5 mmol Na⁺ / 15 g NaCl).' },
              { label: 'Lưu ý phối hợp', text: 'Với hạ Na đẳng/tăng thể tích nặng, có thể cân nhắc Furosemid 40–60 mg tiêm TM khi truyền NaCl ưu trương.' }
            ], 'tone-ok')
          );
          return grid;
        })(),
        makeInfoCard('Biến chứng cần phòng tránh khi điều trị', [
          { label: 'Tiêu myelin trung tâm cầu não (ODS)', text: 'Xảy ra khi điều chỉnh Na⁺ lên quá nhanh; biểu hiện liệt mềm, rối loạn vận ngôn, rối loạn ý thức, có thể tử vong.' },
          { label: 'Tăng gánh thể tích', text: 'Do truyền dịch quá nhanh; cần theo dõi sát bilan dịch vào-ra, cân nặng và xét nghiệm điện giải 3–6 giờ/lần.' }
        ], 'tone-warn')
      );
      return;
    }

    if (tabId === 'volume') {
      const grid = el('div', undefined, 'calc-grid-3');
      grid.append(
        makeInfoCard('1. Tăng thể tích (Ứ muối & nước)', [
          'Lâm sàng: phù, cổ chướng; protit máu giảm, hematocrit giảm.',
          'Hạn chế nước (< 300 mL/ngày).',
          'Hạn chế muối (3–6 g NaCl/ngày).',
          'Lợi tiểu thải nước và muối: Furosemid 40–60 mg/ngày (tùy đáp ứng), chú ý bù Kali.',
          'Nguyên nhân: Na niệu < 20 (suy tim, xơ gan, HCTH); Na niệu > 20 (suy thận cấp/mạn).'
        ]),
        makeInfoCard('2. Thể tích bình thường (SIADH)', [
          'Lâm sàng: không phù, không mất nước; protit & Hct giảm nhẹ.',
          'Chủ yếu hạn chế nước (500 mL/ngày).',
          'SIADH (ALTT máu/niệu > 1,5): có thể thêm lợi tiểu quai, demeclocycline.',
          'Ngừng lợi tiểu thiazid; điều trị hormon nếu suy giáp / suy thượng thận.',
          'Nếu nặng (Na < 125 hoặc TKTW): truyền NaCl ưu trương ± Furosemid 40–60 mg TM.'
        ], 'tone-info'),
        makeInfoCard('3. Giảm thể tích (Mất Na > nước)', [
          'Lâm sàng: da khô, giảm cân; protit máu tăng, hematocrit tăng.',
          'Không triệu chứng: bù NaCl đường tiêu hóa; chấn thương cơ: truyền NaCl 0,9%.',
          'Nặng (Na < 125, TKTW) hoặc rối loạn tiêu hóa: truyền NaCl ưu trương TM.',
          'Mất qua thận (Na niệu > 20): lợi tiểu, suy thượng thận, suy thận còn nước tiểu, đa niệu.',
          'Mất ngoài thận (Na niệu < 20): tiêu chảy, nôn, dò tiêu hóa, khoang thứ 3, mồ hôi, bỏng.'
        ])
      );
      wrap.append(grid);
      return;
    }

    // Diagnosis & Causes
    const grid = el('div', undefined, 'calc-grid-2');
    grid.append(
      makeInfoCard('Chẩn đoán xác định & phân biệt hạ Na giả', [
        { label: 'Chẩn đoán xác định', text: 'Na⁺ máu < 135 mmol/L và ALTT huyết tương < 280 mOsmol/L. Nặng khi Na⁺ < 125 mmol/L và/hoặc có triệu chứng TKTW.' },
        { label: 'Cấp vs Mạn', text: 'Cấp ≤ 48 giờ (dễ phù não, co giật, hôn mê); Mạn > 48 giờ (triệu chứng nhẹ hoặc không có).' },
        { label: 'ALTT > 290 mOsmol/L', text: 'Tăng đường máu, truyền mannitol → Na hiệu chỉnh = Na đo + [(Đường máu mmol/L - 5,6)/5,6] × 1,6.' },
        { label: 'ALTT 280–290 mOsmol/L', text: 'Giả hạ Na⁺ do tăng protein/lipit máu → Na hiệu chỉnh = Na đo + 0,16 × ∆(protit + lipit).' }
      ]),
      makeInfoCard('Xét nghiệm nguyên nhân & lưu ý Ung thư học (SIADH)', [
        { label: 'Xét nghiệm cần làm', text: 'Hematocrit, protit máu, Na⁺ niệu, ALTT huyết tương, ALTT niệu.' },
        { label: 'ALTT niệu < 100 mOsmol/L', text: 'Cung cấp quá nhiều dịch nhược trương (uống quá nhiều nước, đuối nước ngọt…).' },
        { label: 'SIADH trong Ung thư & Hồi sức', text: 'Hội chứng cận ung thư, một số thuốc điều trị ung thư, morphin & chế phẩm giảm đau gây nghiện, bệnh lý phổi (viêm phổi, lao, thở máy), bệnh lý TKTW.' }
      ], 'tone-info')
    );
    wrap.append(grid);
  }

  // =========================================================================
  // 2. TĂNG NATRI MÁU (HYPERNATREMIA)
  // =========================================================================

  const HYPER_FLUIDS = [
    { value: 'd5w', title: 'Glucose 5% (D5W)', na: 0, line1: 'Na⁺: 0 mmol/L', line2: 'Nước tự do (tăng thể tích / bù nước)' },
    { value: 'nacl045', title: 'NaCl 0,45%', na: 77, line1: 'Na⁺: 77 mmol/L', line2: 'Nhược trương (tăng Na đẳng tích)' },
    { value: 'nacl09', title: 'NaCl 0,9%', na: 154, line1: 'Na⁺: 154 mmol/L', line2: 'Đẳng trương (tăng Na giảm thể tích)' }
  ];

  function renderHypernatremiaCalc(leftCol, rightCol) {
    const s = state.hypernatremia;
    const reqChecks = [
      { ok: s.sex === 'male' || s.sex === 'female', label: 'Giới tính (Nam / Nữ)', focusId: 'hyper-sex' },
      { ok: (parseNum(s.weight) || 0) > 0, label: 'Cân nặng (kg)', focusId: 'hyper-weight' },
      { ok: parseNum(s.naCurrent) !== null && parseNum(s.naCurrent) > 100 && parseNum(s.naCurrent) < 230, label: 'Na⁺ máu hiện tại (mmol/L)', focusId: 'hyper-na' },
      { ok: parseNum(s.naTarget) !== null && parseNum(s.naTarget) > 100 && parseNum(s.naTarget) < 230, label: 'Na⁺ mục tiêu (mmol/L)', focusId: 'hyper-target' },
      { ok: Boolean(s.fluid), label: 'Loại dịch truyền lựa chọn', focusId: 'hyper-fluid' },
      { ok: (parseNum(s.hours) || 0) > 0, label: 'Thời gian bù (giờ)', focusId: 'hyper-hours' }
    ];
    const missing = reqChecks.filter(x => !x.ok);

    const head = el('div', undefined, 'calc-card-head');
    const titleWrap = el('div');
    titleWrap.append(
      el('h3', 'Thông số bệnh nhân'),
      el('div', `Đã nhập ${reqChecks.length - missing.length}/${reqChecks.length} thông số bắt buộc`, 'meta')
    );
    const resetBtn = el('button', '↺ Ca mới / Xóa trắng', 'danger-ghost calc-sm-btn');
    resetBtn.type = 'button';
    resetBtn.onclick = () => {
      state.hypernatremia = defaultState().hypernatremia;
      renderBody();
    };
    head.append(titleWrap, resetBtn);
    leftCol.append(head);

    leftCol.append(makeRedFlagSwitch({
      title: 'Tăng Natri máu cấp tính (xuất hiện trong vòng 24 giờ)?',
      desc: 'Cấp ≤ 24h: đưa Na⁺ gần về bình thường trong 24 giờ. Mạn > 24h: giảm chậm khoảng 10 mEq/L trong 24 giờ để tránh phù não / tổn thương myelin.',
      checked: s.acute,
      onChange: v => { s.acute = v; renderRightOnly(); }
    }));

    const sec1 = el('div', undefined, 'calc-sec-label');
    sec1.append(el('span', '1. THÔNG SỐ BẮT BUỘC'), el('span', 'Hỗ trợ dấu phẩy (,) hoặc chấm (.)'));
    leftCol.append(sec1);

    const row1 = el('div', undefined, 'calc-grid-2');
    const sexBox = el('div', undefined, 'calc-field');
    sexBox.id = 'hyper-sex';
    sexBox.tabIndex = -1;
    const sexHead = el('div', undefined, 'calc-field-head');
    sexHead.append(el('label', 'Giới tính *'), el('span', s.sex ? (s.sex === 'male' ? 'TBW × 0,6' : 'TBW × 0,5') : 'Chưa chọn', 'calc-badge-mini'));
    sexBox.append(sexHead, makeToggleGroup(
      [{ value: 'male', label: 'Nam (× 0,6)' }, { value: 'female', label: 'Nữ (× 0,5)' }],
      s.sex,
      v => { s.sex = v; renderBody(); }
    ));
    row1.append(sexBox, makeInputBox({
      id: 'hyper-weight',
      label: 'Cân nặng',
      required: true,
      value: s.weight,
      placeholder: 'Ví dụ: 60',
      unit: 'kg',
      onChange: (v, live) => { s.weight = v; live ? renderRightOnly() : renderBody(); }
    }));
    leftCol.append(row1);

    const row2 = el('div', undefined, 'calc-grid-2');
    row2.append(
      makeInputBox({
        id: 'hyper-na',
        label: 'Na⁺ máu hiện tại',
        required: true,
        value: s.naCurrent,
        placeholder: 'Ví dụ: 168',
        unit: 'mmol/L',
        onChange: (v, live) => { s.naCurrent = v; live ? renderRightOnly() : renderBody(); }
      }),
      makeInputBox({
        id: 'hyper-target',
        label: 'Na⁺ mục tiêu',
        required: true,
        value: s.naTarget,
        placeholder: 'Ví dụ: 158',
        unit: 'mmol/L',
        onChange: (v, live) => { s.naTarget = v; live ? renderRightOnly() : renderBody(); }
      })
    );
    leftCol.append(row2);

    const fluidBox = el('div', undefined, 'calc-field');
    fluidBox.id = 'hyper-fluid';
    fluidBox.tabIndex = -1;
    const fHead = el('div', undefined, 'calc-field-head');
    fHead.append(el('label', 'Loại dịch truyền lựa chọn *'), el('span', s.fluid ? HYPER_FLUIDS.find(x => x.value === s.fluid)?.title : 'Chưa chọn dịch', 'calc-badge-mini'));
    fluidBox.append(fHead, makeSelectableCards(HYPER_FLUIDS, s.fluid, v => { s.fluid = v; renderBody(); }, 3));
    leftCol.append(fluidBox);

    leftCol.append(makeInputBox({
      id: 'hyper-hours',
      label: 'Thời gian bù dự kiến',
      required: true,
      value: s.hours,
      placeholder: 'Ví dụ: 48',
      unit: 'giờ',
      quickChips: [
        { label: '24h', value: '24' },
        { label: '48h', value: '48' },
        { label: '72h', value: '72' }
      ],
      onChange: (v, live) => { s.hours = v; live ? renderRightOnly() : renderBody(); }
    }));

    const sec2 = el('div', undefined, 'calc-sec-label');
    sec2.append(el('span', '2. TÍNH NƯỚC MẤT ĐANG TIẾP DIỄN & ALTT (BỔ SUNG)'));
    leftCol.append(sec2);

    const insChk = el('label', undefined, 'inline-check calc-inline-pad');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = s.includeInsensible;
    cb.addEventListener('change', e => { s.includeInsensible = e.target.checked; renderRightOnly(); });
    insChk.append(cb, document.createTextNode('Cộng nước mất qua mồ hôi & phân (+30 mL/giờ theo phác đồ HSTC)'));
    leftCol.append(insChk);

    const renalRow = el('div', undefined, 'calc-grid-3');
    renalRow.append(
      makeInputBox({
        id: 'hyper-uv',
        label: 'Nước tiểu (UV)',
        value: s.uv,
        placeholder: 'VD: 100',
        unit: 'mL/h',
        onChange: (v, live) => { s.uv = v; live ? renderRightOnly() : renderBody(); }
      }),
      makeInputBox({
        id: 'hyper-una',
        label: 'Na⁺ niệu (UNa)',
        value: s.uNa,
        placeholder: 'VD: 16',
        unit: 'mmol/L',
        onChange: (v, live) => { s.uNa = v; live ? renderRightOnly() : renderBody(); }
      }),
      makeInputBox({
        id: 'hyper-uk',
        label: 'K⁺ niệu (UK)',
        value: s.uK,
        placeholder: 'VD: 68',
        unit: 'mmol/L',
        onChange: (v, live) => { s.uK = v; live ? renderRightOnly() : renderBody(); }
      })
    );
    leftCol.append(renalRow);

    const optRow = el('div', undefined, 'calc-grid-2');
    const ecvBox = el('div', undefined, 'calc-field');
    ecvBox.append(
      el('label', 'Trạng thái thể tích'),
      makeToggleGroup(
        [
          { value: 'hypo', label: 'Giảm thể tích' },
          { value: 'eu', label: 'Đẳng tích' },
          { value: 'hyper', label: 'Tăng thể tích' }
        ],
        s.ecv,
        v => { s.ecv = s.ecv === v ? '' : v; renderBody(); }
      )
    );
    optRow.append(ecvBox, makeInputBox({
      id: 'hyper-glu',
      label: 'Đường máu (tính ALTT)',
      value: s.glucose,
      placeholder: 'VD: 6,5',
      unit: 'mmol/L',
      hint: 'ALTT máu ước tính = 2 × Na + Glucose',
      onChange: (v, live) => { s.glucose = v; live ? renderRightOnly() : renderBody(); }
    }));
    leftCol.append(optRow);

    const foot = el('div', undefined, 'calc-sample-bar');
    foot.append(el('span', 'Điền ví dụ chuẩn trong tài liệu HSTC (Nam 60 kg, Na 168):', 'meta'));
    const sampleBtn = el('button', '🧪 Điền ca mẫu để kiểm thử', 'calc-sm-btn');
    sampleBtn.type = 'button';
    sampleBtn.onclick = () => {
      state.hypernatremia = {
        acute: false,
        sex: 'male',
        weight: '60',
        naCurrent: '168',
        naTarget: '148',
        fluid: 'd5w',
        hours: '48',
        ecv: 'hypo',
        includeInsensible: true,
        uv: '100',
        uNa: '16',
        uK: '68',
        glucose: '6'
      };
      renderBody();
    };
    foot.append(sampleBtn);
    leftCol.append(foot);

    function renderRight() {
      rightCol.replaceChildren();
      const sNow = state.hypernatremia;
      const curMissing = [
        { ok: sNow.sex === 'male' || sNow.sex === 'female', label: 'Giới tính (Nam / Nữ)', focusId: 'hyper-sex' },
        { ok: (parseNum(sNow.weight) || 0) > 0, label: 'Cân nặng (kg)', focusId: 'hyper-weight' },
        { ok: parseNum(sNow.naCurrent) !== null && parseNum(sNow.naCurrent) > 100 && parseNum(sNow.naCurrent) < 230, label: 'Na⁺ máu hiện tại (mmol/L)', focusId: 'hyper-na' },
        { ok: parseNum(sNow.naTarget) !== null && parseNum(sNow.naTarget) > 100 && parseNum(sNow.naTarget) < 230, label: 'Na⁺ mục tiêu (mmol/L)', focusId: 'hyper-target' },
        { ok: Boolean(sNow.fluid), label: 'Loại dịch truyền lựa chọn', focusId: 'hyper-fluid' },
        { ok: (parseNum(sNow.hours) || 0) > 0, label: 'Thời gian bù (giờ)', focusId: 'hyper-hours' }
      ].filter(x => !x.ok);

      if (curMissing.length) {
        rightCol.append(renderLockedPanel({
          missingItems: curMissing,
          totalReq: 6,
          safetyTitle: 'Nguyên tắc điều chỉnh an toàn Tăng Natri máu (HSTC):',
          safetyBullets: [
            'Tăng Na⁺ mạn (> 24h): điều chỉnh giảm khoảng 10 mEq/L trong 24 giờ để tránh phù não / tổn thương myelin.',
            'Tăng Na⁺ cấp (≤ 24h): đưa Na⁺ gần về mức bình thường trong vòng 24 giờ.',
            'Công thức nước thiếu = TBW × (Na máu / 140 - 1) + cộng nước mất qua mồ hôi/phân (30 mL/h) và nước tiểu tự do.'
          ]
        }));
        return;
      }

      const w = parseNum(sNow.weight);
      const naCur = parseNum(sNow.naCurrent);
      const naTgt = parseNum(sNow.naTarget);
      const hrs = parseNum(sNow.hours);
      const fluid = HYPER_FLUIDS.find(f => f.value === sNow.fluid);
      const tbw = w * (sNow.sex === 'male' ? 0.6 : 0.5);
      const waterDeficitL = tbw * (naCur / 140 - 1);
      const deficitRate = waterDeficitL > 0 ? (waterDeficitL * 1000) / hrs : 0;
      const insensibleRate = sNow.includeInsensible ? 30 : 0;

      const uv = parseNum(sNow.uv);
      const uNa = parseNum(sNow.uNa);
      const uK = parseNum(sNow.uK);
      let freeWaterUrine = 0;
      let hasRenal = false;
      if (uv !== null && uNa !== null && uK !== null && uv >= 0) {
        hasRenal = true;
        freeWaterUrine = Math.max(0, uv * (1 - (uNa + uK) / naCur));
      }
      const totalFreeWaterRate = deficitRate + insensibleRate + freeWaterUrine;

      const deltaPerLiter = (fluid.na - naCur) / (tbw + 1);
      const deltaTarget = naTgt - naCur; // negative
      const dropPer24h = (Math.abs(deltaTarget) / hrs) * 24;

      const card = el('div', undefined, 'calc-result-card');
      card.append(el('h3', 'Kết quả tính lượng nước thiếu & phác đồ bù'));

      if (naCur <= 145) {
        card.append(makeAlert('warn', 'Na⁺ hiện tại không tăng (> 145 mmol/L)', `Giá trị hiện tại là ${fmt(naCur, 1)} mmol/L.`));
      } else if (naCur > 158) {
        card.append(makeAlert('danger', 'TĂNG NATRI MÁU NẶNG (> 158 mmol/L)', 'Nguy cơ rối loạn ý thức, kích thích, co giật, hôn mê. Theo dõi sát điện giải đồ mỗi 6 giờ.'));
      }

      if (deltaTarget >= 0) {
        card.append(makeAlert('danger', 'Na⁺ mục tiêu phải thấp hơn Na⁺ hiện tại', 'Hãy nhập Na⁺ mục tiêu nhỏ hơn Na⁺ hiện tại.'));
      } else {
        if (!sNow.acute && dropPer24h > 12) {
          card.append(makeAlert('danger', 'CẢNH BÁO GIẢM NATRI QUÁ NHANH (TĂNG Na MẠN)', `Mức giảm quy đổi ${fmt(dropPer24h, 1)} mmol/L/24h vượt khuyến cáo (~10 mEq/L/24h), có nguy cơ phù não & tổn thương myelin không hồi phục!`));
        } else if (!sNow.acute && dropPer24h > 10.5) {
          card.append(makeAlert('warn', 'Tốc độ giảm sát ngưỡng 10 mEq/L/24h', `Quy đổi 24h: giảm ${fmt(dropPer24h, 1)} mmol/L. Xét nghiệm điện giải đồ mỗi 6 giờ để kiểm soát.`));
        } else {
          card.append(makeAlert('ok', sNow.acute ? 'Phù hợp mục tiêu Tăng Na cấp (≤ 24h)' : 'Tốc độ giảm an toàn (≈ 10 mEq/L/24h)', `Giảm ${fmt(Math.abs(deltaTarget), 1)} mmol/L trong ${fmt(hrs, 1)} giờ (quy đổi -${fmt(dropPer24h, 1)} mmol/L/24h).`));
        }

        const metrics = [
          { label: 'Lượng nước tự do thiếu', value: `${fmt(Math.max(0, waterDeficitL), 2)} Lít`, sub: `TBW (${fmt(tbw, 1)} L) × (Na/140 - 1)`, tone: 'highlight' },
          { label: 'Tổng tốc độ bù nước tự do', value: `${fmt(totalFreeWaterRate, 0)} mL/giờ`, sub: `Thiếu ${fmt(deficitRate, 0)} + Da/phân ${insensibleRate}${hasRenal ? ` + Tiểu ${fmt(freeWaterUrine, 0)}` : ''} mL/h`, tone: 'highlight' }
        ];

        if (deltaPerLiter < 0) {
          const volSelectedMl = (deltaTarget / deltaPerLiter) * 1000;
          const rateSelected = volSelectedMl / hrs;
          metrics.push(
            { label: `∆Na⁺ / 1L ${fluid.title}`, value: `${fmt(deltaPerLiter, 2)} mmol/L`, sub: '(Na dịch - Na máu) / (TBW + 1)' },
            { label: `Thể tích ${fluid.title} đạt mục tiêu`, value: `${fmt(rateSelected, 1)} mL/giờ`, sub: `Tổng ${fmt(volSelectedMl, 0)} mL trong ${fmt(hrs, 1)}h (chưa cộng nước mất tiếp diễn)` }
          );
        } else {
          card.append(makeAlert('warn', `${fluid.title} không làm giảm Na⁺ trực tiếp`, `∆Na⁺/1L = +${fmt(deltaPerLiter, 2)} mmol/L. Nếu dùng NaCl 0,9% để hồi sức giảm thể tích, cần chuyển sang dịch nhược trương (NaCl 0,45% hoặc Glucose 5%) sau khi ổn định huyết động.`));
        }
        card.append(makeMetricGrid(metrics));
      }

      const glu = parseNum(sNow.glucose);
      if (glu !== null) {
        const osm = 2 * naCur + glu;
        card.append(makeAlert('info', 'Áp lực thẩm thấu máu ước tính', `ALTT = 2 × ${fmt(naCur, 1)} + ${fmt(glu, 1)} = ${fmt(osm, 1)} mOsm/L.`));
      }

      if (sNow.ecv === 'hypo') {
        card.append(makeInfoCard('Chọn dịch – Tăng Na⁺ giảm thể tích', ['Lựa chọn NaCl 0,9% (154 mmol/L) để khôi phục thể tích tuần hoàn trước, sau đó bù phần nước thiếu.']));
      } else if (sNow.ecv === 'eu') {
        card.append(makeInfoCard('Chọn dịch – Tăng Na⁺ đẳng tích', ['Lựa chọn NaCl 0,45% (77 mmol/L). Nếu mức lọc cầu thận giảm có thể dùng lợi tiểu tăng bài tiết Na⁺. Đái tháo nhạt trung ương: kết hợp Desmopressin (Minirin).']));
      } else if (sNow.ecv === 'hyper') {
        card.append(makeInfoCard('Chọn dịch – Tăng Na⁺ tăng thể tích', ['Sử dụng Glucose 5% (0 mmol/L Na⁺) để giảm ALTT máu, phối hợp lợi tiểu quai tăng đào thải Na⁺ qua thận. Nếu suy thận nặng + tăng Na nặng: lọc máu ngắt quãng.']));
      }

      card.append(makeInfoCard('Theo dõi theo phác đồ HSTC', [
        'Điện giải đồ 6 giờ/lần; áp lực thẩm thấu máu và niệu 1 lần/ngày cho đến khi Na⁺ về bình thường.',
        'Kiểm soát đường máu nếu đường máu cao; theo dõi sát dịch vào và dịch ra.'
      ]));

      rightCol.append(card);
    }

    function renderRightOnly() {
      const done = [
        s.sex === 'male' || s.sex === 'female',
        (parseNum(s.weight) || 0) > 0,
        parseNum(s.naCurrent) !== null && parseNum(s.naCurrent) > 100 && parseNum(s.naCurrent) < 230,
        parseNum(s.naTarget) !== null && parseNum(s.naTarget) > 100 && parseNum(s.naTarget) < 230,
        Boolean(s.fluid),
        (parseNum(s.hours) || 0) > 0
      ].filter(Boolean).length;
      titleWrap.querySelector('.meta').textContent = `Đã nhập ${done}/6 thông số bắt buộc`;
      renderRight();
    }

    renderRight();
  }

  function renderHypernatremiaTab(tabId, wrap) {
    if (tabId === 'fluids') {
      const grid = el('div', undefined, 'calc-grid-2');
      grid.append(
        makeInfoCard('Lựa chọn dịch truyền theo trạng thái thể tích', [
          { label: 'Giảm thể tích', text: 'Chọn NaCl 0,9% (154 mmol/L) để khôi phục thể tích thiếu hụt.' },
          { label: 'Đẳng tích', text: 'Dùng NaCl 0,45% (77 mmol/L). Nếu mức lọc cầu thận giảm có thể dùng lợi tiểu.' },
          { label: 'Tăng thể tích', text: 'Dùng Glucose 5% (0 mmol/L) làm giảm ALTT máu + lợi tiểu quai thải Na⁺.' },
          { label: 'Đái tháo nhạt trung ương', text: 'Bù dung dịch truyền có natri kết hợp Desmopressin acetate (Minirin).' },
          { label: 'Tăng Na nặng + Suy thận nặng', text: 'Chỉ định lọc máu ngắt quãng để điều chỉnh natri máu.' }
        ], 'tone-info'),
        makeInfoCard('Công thức & nồng độ dịch chuẩn (HSTC)', [
          { label: 'Lượng nước thiếu', text: 'TBW × (Na máu / 140 - 1) [Nam: kg × 0,6; Nữ: kg × 0,5].' },
          { label: 'Mất qua mồ hôi & phân', text: '30 mL/giờ ở người bình thường.' },
          { label: 'Nước tự do qua nước tiểu', text: 'UV × [1 - (Na niệu + K niệu) / Na máu] (mL/giờ).' },
          { label: 'Điều chỉnh Na theo 1L dịch', text: '∆Na = (Na dịch truyền - Na máu) / (TBW + 1).' },
          { label: 'ALTT máu ước tính', text: '2 × Na⁺ + Glucose (mmol/L).' }
        ])
      );
      wrap.append(grid);
      return;
    }

    const grid = el('div', undefined, 'calc-grid-2');
    grid.append(
      makeInfoCard('Chẩn đoán xác định & phân độ', [
        { label: 'Xác định', text: 'Na⁺ máu > 145 mmol/L, kèm tăng áp lực thẩm thấu máu.' },
        { label: 'Tăng Na cấp (≤ 48 giờ)', text: 'Triệu chứng nặng khi Na⁺ > 158 mEq/L: rối loạn tinh thần, kích thích, vật vã, co giật, hôn mê.' },
        { label: 'Tăng Na mạn (> 48 giờ)', text: 'Có thể đạt 170–180 mEq/L nhưng triệu chứng nhẹ hơn.' },
        { label: 'Cận lâm sàng', text: 'Hct, protit máu, Na⁺ & K⁺ niệu, ALTT máu & niệu (ALTT niệu < 800 mOsm/kg khi thiếu ADH).' }
      ]),
      makeInfoCard('3 nhóm nguyên nhân & dự phòng', [
        { label: 'Giảm thể tích', text: 'Giảm uống/mất cảm giác khát, lợi tiểu, tăng đường máu tăng ALTT, đái tháo nhạt, nôn/tiêu chảy/dò, bỏng, mồ hôi.' },
        { label: 'Tăng thể tích', text: 'Truyền muối ưu trương, truyền Natri bicarbonat, uống nhầm muối, thừa corticoid (Cushing, Conn).' },
        { label: 'Thể tích bình thường', text: 'Mất nước qua da (sốt, nắng nóng), qua hô hấp không được bù đủ nước.' },
        { label: 'Phòng bệnh', text: 'Người cao tuổi dễ mất cảm giác khát — cần tư vấn theo dõi nước uống khi sốt, nắng nóng.' }
      ], 'tone-warn')
    );
    wrap.append(grid);
  }

  // =========================================================================
  // 3. HẠ KALI MÁU (HYPOKALEMIA)
  // =========================================================================

  function renderHypokalemiaCalc(leftCol, rightCol) {
    const s = state.hypokalemia;
    const reqChecks = [
      { ok: parseNum(s.kCurrent) !== null && parseNum(s.kCurrent) > 0.5 && parseNum(s.kCurrent) < 10, label: 'K⁺ máu hiện tại (mmol/L)', focusId: 'hypok-k' },
      { ok: s.route === 'peripheral' || s.route === 'central', label: 'Đường truyền (Ngoại biên / TMTT)', focusId: 'hypok-route' },
      { ok: (parseNum(s.kclGrams) || 0) > 0, label: 'Liều KCl dự kiến bù (gram)', focusId: 'hypok-grams' },
      { ok: (parseNum(s.volumeMl) || 0) > 0, label: 'Thể tích dịch pha NaCl 0,9% (mL)', focusId: 'hypok-vol' },
      { ok: (parseNum(s.hours) || 0) > 0, label: 'Thời gian truyền (giờ)', focusId: 'hypok-hours' }
    ];
    const missing = reqChecks.filter(x => !x.ok);

    const head = el('div', undefined, 'calc-card-head');
    const titleWrap = el('div');
    titleWrap.append(
      el('h3', 'Thông số bệnh nhân & Pha truyền KCl'),
      el('div', `Đã nhập ${reqChecks.length - missing.length}/${reqChecks.length} thông số bắt buộc`, 'meta')
    );
    const resetBtn = el('button', '↺ Ca mới / Xóa trắng', 'danger-ghost calc-sm-btn');
    resetBtn.type = 'button';
    resetBtn.onclick = () => {
      state.hypokalemia = defaultState().hypokalemia;
      renderBody();
    };
    head.append(titleWrap, resetBtn);
    leftCol.append(head);

    leftCol.append(
      makeRedFlagSwitch({
        title: 'Có triệu chứng nặng (liệt cơ, tiêu cơ vân, rối loạn nhịp / biến đổi ECG nặng)?',
        desc: 'Sóng U rõ, ST chênh xuống, QT kéo dài, nhịp nhanh thất, xoắn đỉnh, yếu/liệt cơ hô hấp hoặc tứ chi.',
        checked: s.severe,
        onChange: v => { s.severe = v; renderRightOnly(); }
      }),
      makeRedFlagSwitch({
        title: 'Người bệnh đang sử dụng Digoxin?',
        desc: 'Theo phác đồ HSTC, ngưỡng hạ Kali nặng nâng lên < 3,0 mmol/L nếu đang dùng Digoxin (thay vì ≤ 2,5 mmol/L).',
        checked: s.digoxin,
        onChange: v => { s.digoxin = v; renderRightOnly(); }
      })
    );

    const sec1 = el('div', undefined, 'calc-sec-label');
    sec1.append(el('span', '1. THÔNG SỐ BẮT BUỘC'), el('span', 'Quy đổi HSTC: 1 g KCl = 13,6 mmol K⁺'));
    leftCol.append(sec1);

    const row1 = el('div', undefined, 'calc-grid-2');
    row1.append(makeInputBox({
      id: 'hypok-k',
      label: 'K⁺ máu hiện tại',
      required: true,
      value: s.kCurrent,
      placeholder: 'Ví dụ: 2,3',
      unit: 'mmol/L',
      onChange: (v, live) => { s.kCurrent = v; live ? renderRightOnly() : renderBody(); }
    }));

    const routeBox = el('div', undefined, 'calc-field');
    routeBox.id = 'hypok-route';
    routeBox.tabIndex = -1;
    const rHead = el('div', undefined, 'calc-field-head');
    rHead.append(el('label', 'Đường truyền dự kiến *'), el('span', s.route ? (s.route === 'central' ? 'TMTT' : 'Ngoại biên (≤ 40 mmol/L)') : 'Chưa chọn', 'calc-badge-mini'));
    routeBox.append(rHead, makeToggleGroup(
      [
        { value: 'peripheral', label: 'TM Ngoại biên' },
        { value: 'central', label: 'TM Trung tâm (TMTT)' }
      ],
      s.route,
      v => { s.route = v; renderBody(); }
    ));
    row1.append(routeBox);
    leftCol.append(row1);

    leftCol.append(
      makeInputBox({
        id: 'hypok-grams',
        label: 'Liều KCl dự kiến bù',
        required: true,
        value: s.kclGrams,
        placeholder: 'Ví dụ: 1,5',
        unit: 'gram',
        quickChips: [
          { label: '1 g (13,6 mmol)', value: '1' },
          { label: '1,5 g (20,4 mmol)', value: '1.5' },
          { label: '2 g', value: '2' },
          { label: '3 g', value: '3' }
        ],
        onChange: (v, live) => { s.kclGrams = v; live ? renderRightOnly() : renderBody(); }
      }),
      makeInputBox({
        id: 'hypok-vol',
        label: 'Thể tích dịch pha (NaCl 0,9% – tránh Glucose)',
        required: true,
        value: s.volumeMl,
        placeholder: 'Ví dụ: 500',
        unit: 'mL',
        quickChips: [
          { label: '250 mL', value: '250' },
          { label: '500 mL', value: '500' },
          { label: '1000 mL', value: '1000' }
        ],
        onChange: (v, live) => { s.volumeMl = v; live ? renderRightOnly() : renderBody(); }
      }),
      makeInputBox({
        id: 'hypok-hours',
        label: 'Thời gian truyền',
        required: true,
        value: s.hours,
        placeholder: 'Ví dụ: 3',
        unit: 'giờ',
        quickChips: [
          { label: '1h', value: '1' },
          { label: '2h', value: '2' },
          { label: '3h', value: '3' },
          { label: '6h', value: '6' }
        ],
        onChange: (v, live) => { s.hours = v; live ? renderRightOnly() : renderBody(); }
      })
    );

    const sec2 = el('div', undefined, 'calc-sec-label');
    sec2.append(el('span', '2. TÙY CHỌN LÂM SÀNG (BỔ SUNG)'));
    leftCol.append(sec2);

    leftCol.append(makeInputBox({
      id: 'hypok-ph',
      label: 'pH máu động mạch (ước tính dịch chuyển K⁺)',
      value: s.ph,
      placeholder: 'VD: 7,52',
      unit: 'pH',
      hint: 'Theo phác đồ HSTC: pH tăng 0,1 tương đương K⁺ máu giảm 0,4 mmol/L.',
      onChange: (v, live) => { s.ph = v; live ? renderRightOnly() : renderBody(); }
    }));

    const foot = el('div', undefined, 'calc-sample-bar');
    foot.append(el('span', 'Kiểm thử nhanh giao diện:', 'meta'));
    const sampleBtn = el('button', '🧪 Điền ca mẫu để kiểm thử', 'calc-sm-btn');
    sampleBtn.type = 'button';
    sampleBtn.onclick = () => {
      state.hypokalemia = {
        severe: true,
        digoxin: false,
        kCurrent: '2.3',
        route: 'central',
        kclGrams: '3',
        volumeMl: '500',
        hours: '3',
        ph: '7.48'
      };
      renderBody();
    };
    foot.append(sampleBtn);
    leftCol.append(foot);

    function renderRight() {
      rightCol.replaceChildren();
      const sNow = state.hypokalemia;
      const curMissing = [
        { ok: parseNum(sNow.kCurrent) !== null && parseNum(sNow.kCurrent) > 0.5 && parseNum(sNow.kCurrent) < 10, label: 'K⁺ máu hiện tại (mmol/L)', focusId: 'hypok-k' },
        { ok: sNow.route === 'peripheral' || sNow.route === 'central', label: 'Đường truyền (Ngoại biên / TMTT)', focusId: 'hypok-route' },
        { ok: (parseNum(sNow.kclGrams) || 0) > 0, label: 'Liều KCl dự kiến bù (gram)', focusId: 'hypok-grams' },
        { ok: (parseNum(sNow.volumeMl) || 0) > 0, label: 'Thể tích dịch pha (mL)', focusId: 'hypok-vol' },
        { ok: (parseNum(sNow.hours) || 0) > 0, label: 'Thời gian truyền (giờ)', focusId: 'hypok-hours' }
      ].filter(x => !x.ok);

      if (curMissing.length) {
        rightCol.append(renderLockedPanel({
          missingItems: curMissing,
          totalReq: 5,
          safetyTitle: 'Ngưỡng an toàn bù Kali (HSTC):',
          safetyBullets: [
            'Nồng độ KCl đường tĩnh mạch ngoại biên: KHÔNG QUÁ 40 mmol/L (3 g/L). Nồng độ cao hơn phải truyền qua TMTT.',
            'Tốc độ bù KCl tối đa: KHÔNG QUÁ 26 mmol/giờ (2 g/giờ).',
            'Tránh pha truyền trong dung dịch Glucose (kích thích tiết insulin làm hạ Kali máu thêm).'
          ]
        }));
        return;
      }

      const kCur = parseNum(sNow.kCurrent);
      const grams = parseNum(sNow.kclGrams);
      const volMl = parseNum(sNow.volumeMl);
      const hrs = parseNum(sNow.hours);
      const totalMmol = grams * 13.6;
      const concMmolL = totalMmol / (volMl / 1000);
      const concGL = grams / (volMl / 1000);
      const rateMmolH = totalMmol / hrs;
      const rateGH = grams / hrs;
      const mlPerH = volMl / hrs;

      const severeThreshold = sNow.digoxin ? 3.0 : 2.5;
      const isLowSevereLevel = sNow.digoxin ? kCur < 3.0 : kCur <= 2.5;

      const card = el('div', undefined, 'calc-result-card');
      card.append(el('h3', 'Kết quả kiểm tra an toàn & Phác đồ bù KCl'));

      if (kCur >= 3.5) {
        card.append(makeAlert('warn', 'K⁺ máu không thấp (< 3,5 mmol/L)', `K⁺ hiện tại (${fmt(kCur, 2)} mmol/L) nằm trong ngưỡng bình thường (3,5–5,0 mmol/L).`));
      } else if (isLowSevereLevel && sNow.severe) {
        card.append(makeAlert('danger', `HẠ KALI MÁU NẶNG (K⁺ ${fmt(kCur, 2)} mmol/L, ngưỡng ${sNow.digoxin ? '< 3,0 khi dùng Digoxin' : '≤ 2,5'})`, 'Khuyến cáo HSTC: Truyền KCl 13–20 mmol/giờ (1–1,5 g/giờ), tốt nhất qua TMTT liên tục trong 3 giờ, theo dõi ECG monitor liên tục và xét nghiệm lại K⁺ sau 3 giờ.'));
      } else if (isLowSevereLevel) {
        card.append(makeAlert('warn', `HẠ KALI MỨC THẤP (K⁺ ${fmt(kCur, 2)} mmol/L) – CHƯA CÓ TRIỆU CHỨNG NẶNG`, 'Khuyến cáo HSTC: Uống KCl 10–15 mmol (1–1,5 g) mỗi 3 giờ và/hoặc truyền tĩnh mạch KCl 10 mmol/giờ. Xét nghiệm lại K⁺ mỗi 3–6 giờ.'));
      } else {
        card.append(makeAlert('info', `HẠ KALI NHẸ – VỪA (2,5 < K⁺ < 3,5 mmol/L)`, 'Khuyến cáo HSTC: Uống hoặc truyền tĩnh mạch KCl 10–20 mmol (1–1,5 g) mỗi 6 giờ. Xét nghiệm lại sau 6 giờ (vừa) hoặc 24 giờ (nhẹ).'));
      }

      // Hard Safety Guardrails
      let safeFlag = true;
      if (sNow.route === 'peripheral' && concMmolL > 40) {
        safeFlag = false;
        card.append(makeAlert('danger', 'VƯỢT TRẦN NỒNG ĐỘ ĐƯỜNG NGOẠI BIÊN (> 40 mmol/L)', `Nồng độ pha hiện tại ${fmt(concMmolL, 1)} mmol/L (${fmt(concGL, 2)} g/L) vượt giới hạn ≤ 40 mmol/L (3 g/L) cho TM ngoại biên! Cần chuyển sang TM trung tâm (TMTT) hoặc tăng thể tích dung môi NaCl 0,9%.`));
      }
      if (rateMmolH > 26 || rateGH > 2.01) {
        safeFlag = false;
        card.append(makeAlert('danger', 'VƯỢT TỐC ĐỘ BÙ KCl TỐI ĐA (> 26 mmol/giờ)', `Tốc độ hiện tại ${fmt(rateMmolH, 1)} mmol/giờ (${fmt(rateGH, 2)} g/giờ) vượt trần an toàn tối đa 26 mmol/giờ (2 g/giờ)! Cần kéo dài thời gian truyền hoặc giảm liều.`));
      }
      if (safeFlag) {
        card.append(makeAlert('ok', 'Thông số pha & tốc độ nằm trong giới hạn an toàn', `Nồng độ ${fmt(concMmolL, 1)} mmol/L (${sNow.route === 'central' ? 'TMTT' : '≤ 40 mmol/L ngoại biên'}) · Tốc độ ${fmt(rateMmolH, 1)} mmol/giờ (≤ 26 mmol/giờ).`));
      }

      card.append(makeMetricGrid([
        { label: 'Tổng lượng K⁺ bù', value: `${fmt(totalMmol, 1)} mmol`, sub: `${fmt(grams, 2)} g KCl (1 g = 13,6 mmol)`, tone: 'highlight' },
        { label: 'Tốc độ truyền K⁺', value: `${fmt(rateMmolH, 1)} mmol/giờ`, sub: `${fmt(rateGH, 2)} g/giờ (trần ≤ 26 mmol/h)`, tone: rateMmolH > 26 ? 'danger' : '' },
        { label: 'Nồng độ dịch pha', value: `${fmt(concMmolL, 1)} mmol/L`, sub: `${fmt(concGL, 2)} g/L (${sNow.route === 'peripheral' ? 'trần ≤ 40 mmol/L' : 'TMTT'})`, tone: sNow.route === 'peripheral' && concMmolL > 40 ? 'danger' : '' },
        { label: 'Tốc độ dịch truyền', value: `${fmt(mlPerH, 1)} mL/giờ`, sub: `${fmt(volMl, 0)} mL NaCl 0,9% trong ${fmt(hrs, 1)} giờ` }
      ]));

      const phVal = parseNum(sNow.ph);
      if (phVal !== null && phVal >= 6.8 && phVal <= 7.8) {
        const deltaPh = phVal - 7.4;
        const kShift = (deltaPh / 0.1) * -0.4;
        card.append(makeAlert('info', 'Ảnh hưởng của pH máu lên K⁺', `pH = ${fmt(phVal, 2)} (lệch ${deltaPh >= 0 ? '+' : ''}${fmt(deltaPh, 2)} so với 7,40) ước tính làm dịch chuyển K⁺ khoảng ${kShift >= 0 ? '+' : ''}${fmt(kShift, 2)} mmol/L (pH tăng 0,1 → K⁺ giảm 0,4 mmol/L).`));
      }

      card.append(makeInfoCard('Lưu ý & Theo dõi theo phác đồ HSTC', [
        'Tránh truyền dung dịch Glucose vì làm tăng tiết insulin gây hạ K⁺ máu thêm.',
        'Nếu có biến đổi ECG: theo dõi điện tim liên tục trên monitor đến khi ECG về bình thường.',
        `Xét nghiệm K⁺ máu định kỳ: Nặng 3 giờ/lần · Vừa 6 giờ/lần · Nhẹ 24 giờ/lần (ngưỡng nặng ${sNow.digoxin ? '< 3,0 mmol/L do dùng Digoxin' : '≤ 2,5 mmol/L'}).`
      ]));

      rightCol.append(card);
    }

    function renderRightOnly() {
      const done = [
        parseNum(s.kCurrent) !== null && parseNum(s.kCurrent) > 0.5 && parseNum(s.kCurrent) < 10,
        s.route === 'peripheral' || s.route === 'central',
        (parseNum(s.kclGrams) || 0) > 0,
        (parseNum(s.volumeMl) || 0) > 0,
        (parseNum(s.hours) || 0) > 0
      ].filter(Boolean).length;
      titleWrap.querySelector('.meta').textContent = `Đã nhập ${done}/5 thông số bắt buộc`;
      renderRight();
    }

    renderRight();
  }

  function renderHypokalemiaTab(tabId, wrap) {
    if (tabId === 'safety') {
      const grid = el('div', undefined, 'calc-grid-2');
      grid.append(
        makeInfoCard('Quy tắc vàng an toàn pha truyền KCl (HSTC)', [
          { label: 'Quy đổi chuẩn', text: '1 gram KCl = 13,6 mmol K⁺.' },
          { label: 'Nồng độ tối đa ngoại biên', text: 'Không quá 40 mmol/L (3 g/L). Cao hơn bắt buộc truyền qua ống thông tĩnh mạch trung tâm (TMTT).' },
          { label: 'Tốc độ tối đa', text: 'Không quá 26 mmol/giờ (2 g/giờ).' },
          { label: 'Dung môi pha', text: 'Tránh truyền dung dịch Glucose (gây tăng tiết insulin làm giảm K⁺ máu).' },
          { label: 'Liên quan kiềm toan', text: 'pH máu tăng 0,1 tương đương K⁺ máu giảm 0,4 mmol/L.' }
        ], 'tone-warn'),
        makeInfoCard('Tóm tắt phác đồ theo mức độ (HSTC)', [
          { label: 'Xử trí ban đầu / vận chuyển', text: 'Nghi ngờ hạ K⁺ máu: cho uống KCl 1–1,5 g.' },
          { label: 'K ≤ 2,5 (< 3 nếu dùng Digoxin) + nặng', text: 'KCl 13–20 mmol/giờ (1–1,5 g/giờ), tốt nhất qua TMTT liên tục 3 giờ → xét nghiệm lại.' },
          { label: 'K ≤ 2,5 không triệu chứng nặng', text: 'Uống KCl 10–15 mmol (1–1,5 g) mỗi 3 giờ và/hoặc truyền TM 10 mmol/giờ.' },
          { label: '2,5 < K < 3,5 không triệu chứng', text: 'Uống hoặc truyền TM KCl 10–20 mmol (1–1,5 g) mỗi 6 giờ.' },
          { label: 'Lịch xét nghiệm K⁺', text: 'Nặng 3 giờ/lần · Vừa 6 giờ/lần · Nhẹ 24 giờ/lần; theo dõi monitor ECG nếu có biến đổi điện tim.' }
        ], 'tone-info')
      );
      wrap.append(grid);
      return;
    }

    const grid = el('div', undefined, 'calc-grid-2');
    grid.append(
      makeInfoCard('Chẩn đoán, phân độ & dấu hiệu ECG', [
        { label: 'Xác định', text: 'K⁺ máu < 3,5 mmol/L (bình thường 3,5–5,0 mmol/L).' },
        { label: 'Mức độ nhẹ', text: 'Không có triệu chứng lâm sàng và điện tâm đồ.' },
        { label: 'Mức độ vừa', text: 'Chướng bụng, chuột rút; ECG sóng T dẹt, ST chênh xuống, chưa có loạn nhịp nặng/liệt.' },
        { label: 'Mức độ nặng', text: 'Rối loạn nhịp tim nặng (nhịp nhanh thất, xoắn đỉnh), yếu/liệt cơ (tứ chi, cơ hô hấp) hoặc tiêu cơ vân cấp.' },
        { label: 'Dấu hiệu ECG điển hình', text: 'Sóng U, sóng T dẹt, ST chênh xuống, QT kéo dài, loạn nhịp thất / xoắn đỉnh.' }
      ]),
      makeInfoCard('6 nhóm nguyên nhân thường gặp', [
        { label: 'Mất qua thận', text: 'Đái nhiều, ĐTĐ không kiểm soát, hạ Mg²⁺, hạ Cl⁻, tăng Ca²⁺, toan ống thận typ I/II, HC Fanconi/Bartter.' },
        { label: 'Mất qua tiêu hóa', text: 'Nôn, dẫn lưu sonde dạ dày, tiêu chảy, dẫn lưu mật, mở thông hồi tràng, thuốc nhuận tràng.' },
        { label: 'Do thuốc', text: 'Lợi tiểu thải K⁺ (thiazid, furosemid), Insulin, Glucose, NaHCO₃, cường Beta-2, Corticoid, Amphotericin B, Aminoglycosid, kiềm máu.' },
        { label: 'Khác', text: 'Thiếu ăn/nghiện rượu; cường aldosteron (Conn), Cushing, ung thư thận, u cạnh cầu thận; liệt chu kỳ Westphal (< 30 tuổi).' }
      ], 'tone-info')
    );
    wrap.append(grid);
  }

  // =========================================================================
  // 4. TĂNG KALI MÁU (HYPERKALEMIA)
  // =========================================================================

  const HYPERK_ECG = [
    { value: 'none', title: 'Không có biến đổi ECG', line1: 'Nhịp xoang, sóng T bình thường', line2: 'Ưu tiên đào thải & theo dõi sát' },
    { value: 'moderate', title: 'ECG Nhẹ – Vừa', line1: 'Sóng T cao nhọn đối xứng', line2: 'Biên độ ≥ 2/3 sóng R ở chuyển đạo trước tim' },
    { value: 'severe', title: 'ECG Nặng / Nguy kịch', line1: 'PR kéo dài, P dẹt/mất, QRS giãn rộng', line2: 'Sóng T hòa QRS, rung thất, dọa ngừng tim' }
  ];

  function renderHyperkalemiaCalc(leftCol, rightCol) {
    const s = state.hyperkalemia;
    const reqChecks = [
      { ok: parseNum(s.kCurrent) !== null && parseNum(s.kCurrent) > 2 && parseNum(s.kCurrent) < 15, label: 'K⁺ máu hiện tại (mmol/L)', focusId: 'hyperk-k' },
      { ok: Boolean(s.ecg), label: 'Biến đổi trên điện tâm đồ (ECG)', focusId: 'hyperk-ecg' },
      { ok: Boolean(s.urine), label: 'Tình trạng nước tiểu / chức năng thận', focusId: 'hyperk-urine' },
      { ok: Boolean(s.phGroup), label: 'Tình trạng toan chuyển hóa (pH máu)', focusId: 'hyperk-ph' }
    ];
    const missing = reqChecks.filter(x => !x.ok);

    const head = el('div', undefined, 'calc-card-head');
    const titleWrap = el('div');
    titleWrap.append(
      el('h3', 'Thông số đánh giá cấp cứu Tăng Kali máu'),
      el('div', `Đã nhập ${reqChecks.length - missing.length}/${reqChecks.length} thông số bắt buộc`, 'meta')
    );
    const resetBtn = el('button', '↺ Ca mới / Xóa trắng', 'danger-ghost calc-sm-btn');
    resetBtn.type = 'button';
    resetBtn.onclick = () => {
      state.hyperkalemia = defaultState().hyperkalemia;
      renderBody();
    };
    head.append(titleWrap, resetBtn);
    leftCol.append(head);

    const sec1 = el('div', undefined, 'calc-sec-label');
    sec1.append(el('span', '1. THÔNG SỐ BẮT BUỘC'), el('span', 'Tăng Kali khi K⁺ > 5,0 mmol/L'));
    leftCol.append(sec1);

    leftCol.append(makeInputBox({
      id: 'hyperk-k',
      label: 'K⁺ máu hiện tại',
      required: true,
      value: s.kCurrent,
      placeholder: 'Ví dụ: 6,8',
      unit: 'mmol/L',
      onChange: (v, live) => { s.kCurrent = v; live ? renderRightOnly() : renderBody(); }
    }));

    const ecgBox = el('div', undefined, 'calc-field');
    ecgBox.id = 'hyperk-ecg';
    ecgBox.tabIndex = -1;
    const eHead = el('div', undefined, 'calc-field-head');
    eHead.append(el('label', 'Biến đổi trên điện tâm đồ (ECG) *'), el('span', s.ecg ? HYPERK_ECG.find(x => x.value === s.ecg)?.title : 'Chưa chọn', 'calc-badge-mini'));
    ecgBox.append(eHead, makeSelectableCards(HYPERK_ECG, s.ecg, v => { s.ecg = v; renderBody(); }, 3));
    leftCol.append(ecgBox);

    const urineBox = el('div', undefined, 'calc-field');
    urineBox.id = 'hyperk-urine';
    urineBox.tabIndex = -1;
    urineBox.append(
      el('label', 'Tình trạng nước tiểu / đáp ứng lợi tiểu *'),
      makeToggleGroup(
        [
          { value: 'ok', label: 'Còn nước tiểu tốt' },
          { value: 'oliguria', label: 'Thiểu/Vô niệu · Thừa dịch · Kém đáp ứng lợi tiểu' }
        ],
        s.urine,
        v => { s.urine = v; renderBody(); }
      )
    );
    leftCol.append(urineBox);

    const phBox = el('div', undefined, 'calc-field');
    phBox.id = 'hyperk-ph';
    phBox.tabIndex = -1;
    phBox.append(
      el('label', 'Tình trạng toan chuyển hóa (pH máu) *'),
      makeToggleGroup(
        [
          { value: 'ge715', label: 'Không toan / pH ≥ 7,15' },
          { value: '710_714', label: 'pH 7,10 – 7,14' },
          { value: 'lt710', label: 'Toan nặng pH < 7,10' }
        ],
        s.phGroup,
        v => { s.phGroup = v; renderBody(); }
      )
    );
    leftCol.append(phBox);

    const sec2 = el('div', undefined, 'calc-sec-label');
    sec2.append(el('span', '2. TÙY CHỌN BỔ SUNG (pH & GIẢ TĂNG KALI)'));
    leftCol.append(sec2);

    leftCol.append(makeInputBox({
      id: 'hyperk-phexact',
      label: 'pH máu cụ thể (ước tính K⁺ dịch chuyển do toan)',
      value: s.phExact,
      placeholder: 'VD: 7,20',
      unit: 'pH',
      hint: 'Theo phác đồ HSTC: khi pH máu giảm 0,1 → K⁺ máu tăng khoảng 0,5 mmol/L.',
      onChange: (v, live) => { s.phExact = v; live ? renderRightOnly() : renderBody(); }
    }));

    leftCol.append(makeRedFlagSwitch({
      title: 'Nghi ngờ giả tăng Kali máu?',
      desc: 'Tan máu khi lấy mẫu tĩnh mạch, tăng tiểu cầu (> 8 G/L) hoặc tăng bạch cầu rất cao (bệnh lý huyết học ác tính).',
      checked: s.pseudoCheck,
      onChange: v => { s.pseudoCheck = v; renderRightOnly(); }
    }));

    const foot = el('div', undefined, 'calc-sample-bar');
    foot.append(el('span', 'Kiểm thử nhanh giao diện:', 'meta'));
    const sampleBtn = el('button', '🧪 Điền ca mẫu để kiểm thử', 'calc-sm-btn');
    sampleBtn.type = 'button';
    sampleBtn.onclick = () => {
      state.hyperkalemia = {
        kCurrent: '6.8',
        ecg: 'severe',
        urine: 'oliguria',
        phGroup: 'lt710',
        phExact: '7.08',
        pseudoCheck: false
      };
      renderBody();
    };
    foot.append(sampleBtn);
    leftCol.append(foot);

    function renderRight() {
      rightCol.replaceChildren();
      const sNow = state.hyperkalemia;
      const curMissing = [
        { ok: parseNum(sNow.kCurrent) !== null && parseNum(sNow.kCurrent) > 2 && parseNum(sNow.kCurrent) < 15, label: 'K⁺ máu hiện tại (mmol/L)', focusId: 'hyperk-k' },
        { ok: Boolean(sNow.ecg), label: 'Biến đổi trên điện tâm đồ (ECG)', focusId: 'hyperk-ecg' },
        { ok: Boolean(sNow.urine), label: 'Tình trạng nước tiểu / thận', focusId: 'hyperk-urine' },
        { ok: Boolean(sNow.phGroup), label: 'Khí máu / pH máu', focusId: 'hyperk-ph' }
      ].filter(x => !x.ok);

      if (curMissing.length) {
        rightCol.append(renderLockedPanel({
          missingItems: curMissing,
          totalReq: 4,
          safetyTitle: 'Nguyên tắc cấp cứu Tăng Kali máu (HSTC):',
          safetyBullets: [
            'Có biến đổi ECG → TIÊM NGAY Calci clorua 0,5 g TM chậm 2–3 phút để bảo vệ màng cơ tim.',
            'Vận chuyển K⁺ vào tế bào: 10 UI Insulin nhanh + 50–100 mL Glucose 20% (20–30 phút) ± Albuterol ± NaHCO₃ (khi pH < 7,15).',
            'Lọc máu cấp cứu ngắt quãng (IHD) khi tăng K⁺ nặng có ECG, thiểu/vô niệu, kém đáp ứng lợi tiểu hoặc pH < 7,10.'
          ]
        }));
        return;
      }

      const kCur = parseNum(sNow.kCurrent);
      const hasEcg = sNow.ecg === 'moderate' || sNow.ecg === 'severe';
      const needDialysis = sNow.ecg === 'severe' || sNow.urine === 'oliguria' || sNow.phGroup === 'lt710';
      const needBicarb = sNow.phGroup === '710_714' || sNow.phGroup === 'lt710';

      const card = el('div', undefined, 'calc-result-card');
      card.append(el('h3', 'Phác đồ xử trí Tăng Kali máu theo HSTC'));

      if (sNow.pseudoCheck) {
        card.append(makeAlert('warn', 'LƯU Ý LOẠI TRỪ GIẢ TĂNG KALI MÁU', 'Kiểm tra lại mẫu máu (tan máu khi lấy máu, tăng tiểu cầu/bạch cầu) và đối chiếu ECG ngay; nếu có biến đổi ECG thực sự vẫn xử trí cấp cứu không trì hoãn.'));
      }

      if (kCur <= 5.0) {
        card.append(makeAlert('info', 'K⁺ hiện tại ≤ 5,0 mmol/L', `Giá trị ${fmt(kCur, 2)} mmol/L nằm trong khoảng bình thường (3,5–5,0 mmol/L).`));
      } else if (sNow.ecg === 'severe') {
        card.append(makeAlert('danger', `CẤP CỨU NGUY KỊCH – K⁺ ${fmt(kCur, 2)} mmol/L + BIẾN ĐỔI ECG NẶNG`, 'Nguy cơ rung thất và ngừng tuần hoàn tức thì! Bảo vệ cơ tim ngay lập tức, chuyển K⁺ vào tế bào và khởi động lọc máu cấp cứu (IHD).'));
      } else if (hasEcg) {
        card.append(makeAlert('danger', `TĂNG KALI CÓ BIẾN ĐỔI ECG – K⁺ ${fmt(kCur, 2)} mmol/L`, 'Thực hiện đồng thời 3 bước: ổn định màng cơ tim, đẩy K⁺ vào tế bào và đào thải K⁺. Mắc monitor ECG liên tục.'));
      } else {
        card.append(makeAlert('warn', `TĂNG KALI KHÔNG CÓ BIẾN ĐỔI ECG – K⁺ ${fmt(kCur, 2)} mmol/L`, 'Ưu tiên biện pháp đào thải K⁺ (Furosemid, Kayexalate) và xử trí nguyên nhân nền. Theo dõi monitor ECG & xét nghiệm lại sau 2 giờ.'));
      }

      // Step 1: Membrane stabilization
      if (hasEcg) {
        card.append(makeInfoCard('Bước 1: Ổn định màng tế bào cơ tim (CẤP CỨU)', [
          { label: 'Calci clorua 0,5 g tiêm TM chậm trong 2–3 phút', text: 'Tác dụng ngay, kéo dài 30–60 phút (không làm giảm K⁺ máu).' },
          { label: 'Lặp lại sau 5 phút nếu ECG chưa cải thiện', text: 'Tổng liều 0,5–2–3 g (mỗi lần tiêm chậm ống 0,5 g), theo dõi QRS hẹp lại, sóng T thấp dần xuống.' }
        ], 'tone-danger'));
      }

      // Step 2: Shift K intracellularly
      if (hasEcg || kCur >= 6.0 || needBicarb) {
        const shiftList = [
          { label: 'Insulin + Glucose 20%', text: '10 UI Insulin nhanh + 50–100 mL Glucose 20% truyền TM trong 20–30 phút (khởi phát 10–20 phút, đỉnh 30–40 phút, kéo dài 4–6 giờ, giảm K⁺ 0,5–1,2 mmol/L).' },
          { label: 'Albuterol (cường Beta-2)', text: '10–20 mg khí dung trong 15 phút HOẶC 0,5 mg pha trong 100 mL Glucose 5% truyền TM trong 15 phút (tác dụng sau 10–15 phút, kéo dài 3–6 giờ).' }
        ];
        if (needBicarb) {
          shiftList.push({
            label: 'Natri bicarbonat (chỉ định vì pH < 7,15)',
            text: 'Dung dịch 1,4%; 4,2% hoặc 8,4%: truyền 45 mmol (không dùng đơn độc; không dùng khi toan nhẹ HCO₃⁻ > 18 mEq/L).'
          });
        }
        card.append(makeInfoCard('Bước 2: Vận chuyển Kali từ ngoài vào trong tế bào', shiftList, 'tone-info'));
      }

      // Step 3: Eliminate K
      const elimList = [
        { label: 'Furosemid', text: sNow.urine === 'oliguria' ? '40–60 mg tiêm TM (lưu ý: hiệu quả kém khi suy thận nặng/vô niệu — không trì hoãn lọc máu).' : '40–60 mg tiêm tĩnh mạch để tăng đào thải K⁺ qua nước tiểu.' },
        { label: 'Kayexalate (Resonium)', text: 'Uống 15–30 g pha kèm 50 g Sorbitol (tác dụng sau 1–2 giờ, kéo dài 4–6 giờ).' }
      ];
      if (needDialysis) {
        elimList.push({
          label: 'CHỈ ĐỊNH LỌC MÁU CẤP CỨU NGẮT QUÃNG (IHD)',
          text: 'Thải K⁺ nhanh nhất (tác dụng sau 30 phút). Chỉ định ngay vì có yếu tố nặng (biến đổi ECG nặng / thiểu-vô niệu / thừa dịch / kém đáp ứng lợi tiểu / pH < 7,10). CVVH chậm hơn IHD.'
        });
      }
      card.append(makeInfoCard('Bước 3: Đào thải Kali ra khỏi cơ thể', elimList, needDialysis ? 'tone-danger' : 'tone-ok'));

      const phVal = parseNum(sNow.phExact);
      if (phVal !== null && phVal >= 6.8 && phVal <= 7.8 && phVal < 7.4) {
        const kRise = ((7.4 - phVal) / 0.1) * 0.5;
        card.append(makeAlert('info', 'Ảnh hưởng của toan chuyển hóa lên K⁺', `pH = ${fmt(phVal, 2)} (giảm ${fmt(7.4 - phVal, 2)} so với 7,40) ước tính góp phần làm tăng K⁺ máu khoảng +${fmt(kRise, 2)} mmol/L (pH giảm 0,1 → K⁺ tăng 0,5 mmol/L).`));
      }

      card.append(makeInfoCard('Theo dõi bắt buộc (HSTC)', [
        'Mắc monitor theo dõi điện tâm đồ liên tục.',
        hasEcg
          ? 'Có biến đổi điện tim → làm xét nghiệm Kali máu NGAY và lặp lại sát theo diễn tiến ECG.'
          : 'Điện tim không thay đổi → xét nghiệm Kali máu 2 giờ/lần cho đến khi trở về bình thường.'
      ]));

      rightCol.append(card);
    }

    function renderRightOnly() {
      const done = [
        parseNum(s.kCurrent) !== null && parseNum(s.kCurrent) > 2 && parseNum(s.kCurrent) < 15,
        Boolean(s.ecg),
        Boolean(s.urine),
        Boolean(s.phGroup)
      ].filter(Boolean).length;
      titleWrap.querySelector('.meta').textContent = `Đã nhập ${done}/4 thông số bắt buộc`;
      renderRight();
    }

    renderRight();
  }

  function renderHyperkalemiaTab(tabId, wrap) {
    if (tabId === 'drugs') {
      const tableWrap = el('div', undefined, 'calc-table-wrap');
      const tbl = el('table', undefined, 'calc-table');
      const thead = el('thead');
      const hr = el('tr');
      for (const h of ['Biện pháp / Thuốc', 'Liều dùng (HSTC)', 'Khởi phát', 'Kéo dài', 'Cơ chế & Lưu ý']) {
        hr.append(el('th', h));
      }
      thead.append(hr);
      tbl.append(thead);

      const rows = [
        ['Calci clorua (hoặc Calci gluconat)', '0,5 g TM chậm 2–3 phút; lặp sau 5 phút nếu ECG chưa đổi (tổng 0,5–2–3 g)', 'Ngay lập tức', '30–60 phút', 'Ổn định màng cơ tim; KHÔNG làm giảm K⁺ máu'],
        ['Insulin nhanh + Glucose 20%', '10 UI Insulin nhanh + 50–100 mL Glucose 20% truyền TM 20–30 phút', '10–20 phút (đỉnh 30–40p)', '4–6 giờ', 'Chuyển K⁺ vào tế bào, giảm 0,5–1,2 mmol/L; phòng hạ đường huyết'],
        ['Albuterol (cường Beta-2)', '10–20 mg khí dung 15 phút hoặc 0,5 mg/100 mL Glucose 5% TM 15 phút', '10–15 phút', '3–6 giờ', 'Chuyển K⁺ vào trong tế bào'],
        ['Natri bicarbonat (1,4% / 4,2% / 8,4%)', 'Truyền 45 mmol khi pH < 7,15', 'Chậm (~6 giờ)', '—', 'Không dùng đơn độc; không dùng khi toan vừa/nhẹ (HCO₃⁻ > 18 mEq/L)'],
        ['Furosemid', '40–60 mg tiêm tĩnh mạch', 'Nhanh (nếu còn nước tiểu)', '—', 'Đào thải K⁺ qua nước tiểu; kém hiệu quả khi suy thận nặng'],
        ['Kayexalate (Resonium)', 'Uống 15–30 g + 50 g Sorbitol', '1–2 giờ', '4–6 giờ', 'Nhựa trao đổi cation thải K⁺ qua phân'],
        ['Lọc máu cấp cứu (IHD)', 'Thận nhân tạo ngắt quãng cấp cứu', '~30 phút', 'Liên tục trong ca lọc', 'Hiệu quả & nhanh nhất; CVVH chậm hơn']
      ];
      const tbody = el('tbody');
      for (const r of rows) {
        const tr = el('tr');
        for (const c of r) tr.append(el('td', c));
        tbody.append(tr);
      }
      tbl.append(tbody);
      tableWrap.append(tbl);
      wrap.append(tableWrap);
      return;
    }

    const grid = el('div', undefined, 'calc-grid-2');
    grid.append(
      makeInfoCard('Biến đổi ECG & Giả tăng Kali máu', [
        { label: 'ECG mức độ nhẹ – vừa', text: 'Sóng T cao nhọn đối xứng, biên độ ≥ 2/3 sóng R ở chuyển đạo trước tim.' },
        { label: 'ECG mức độ nặng', text: 'Khoảng PR kéo dài, sóng P dẹt hoặc mất sóng P, phức bộ QRS giãn rộng, sóng T hòa QRS → rung thất, ngừng tim.' },
        { label: 'Giả tăng Kali máu', text: 'Tan máu hoặc garo lâu khi lấy máu tĩnh mạch, xét nghiệm sai, tăng tiểu cầu (> 8 G/L), tăng bạch cầu.' },
        { label: 'Lưu ý ĐTĐ', text: 'Trong toan ceton và tăng ALTT do đái tháo đường: điều trị nguyên nhân là chính.' }
      ], 'tone-warn'),
      makeInfoCard('Nguyên nhân thường gặp (đặc biệt trong Ung thư học)', [
        { label: 'Hủy hoại tế bào', text: 'Hội chứng ly giải khối u (TLS), sau tia xạ, tiêu cơ vân, tan máu, bỏng.' },
        { label: 'Toan chuyển hóa', text: 'Toan lactic, toan ceton (pH giảm 0,1 → K⁺ tăng 0,5 mmol/L).' },
        { label: 'Giảm bài tiết thận', text: 'Suy thận cấp/mạn, toan ống thận typ IV, suy thượng thận.' },
        { label: 'Thuốc & tăng đưa vào', text: 'Lợi tiểu giữ K⁺, ức chế men chuyển, NSAID, succinylcholine; truyền máu lưu trữ lâu, bù K⁺.' }
      ], 'tone-info')
    );
    wrap.append(grid);
  }

  // =========================================================================
  // STANDALONE PAGE SHELL & HASH ROUTER (#/hyponatremia, #/hypernatremia, ...)
  // =========================================================================

  function parseRouteHash() {
    const clean = location.hash.replace(/^#\/?/, '').split('?')[0].trim().toLowerCase();
    return TOPICS.some(t => t.id === clean) ? clean : TOPICS[0].id;
  }

  function renderBody() {
    const mainArea = document.getElementById('calApp');
    if (!mainArea) return;
    const topic = TOPICS.find(t => t.id === activeTopicId) || TOPICS[0];
    if (!topic.tabs.some(tb => tb.id === activeSubTab)) {
      activeSubTab = topic.tabs[0].id;
    }

    const mobileTitle = document.getElementById('calMobileTitle');
    if (mobileTitle) mobileTitle.textContent = topic.title;
    document.title = `${topic.title} – Oncology-Cal`;

    mainArea.replaceChildren();

    // Header
    const top = el('div', undefined, 'calc-head');
    const metaRow = el('div', undefined, 'calc-head-meta');
    metaRow.append(
      el('span', topic.badge, 'calc-eyebrow-pill'),
      el('span', topic.source, 'meta')
    );
    const h1 = el('h1');
    h1.append(
      document.createTextNode(topic.title + ' '),
      el('span', `(${topic.subtitle.split(' · ')[0]})`)
    );
    top.append(metaRow, h1);
    mainArea.append(top);

    // Sub-tabs
    const tabBar = el('div', undefined, 'calc-subtabs');
    tabBar.setAttribute('role', 'tablist');
    for (const tb of topic.tabs) {
      const btn = el('button', tb.label, `calc-subtab${activeSubTab === tb.id ? ' active' : ''}`);
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(activeSubTab === tb.id));
      btn.onclick = () => {
        activeSubTab = tb.id;
        renderBody();
      };
      tabBar.append(btn);
    }
    mainArea.append(tabBar);

    // Tab content
    if (activeSubTab === 'calc') {
      const split = el('div', undefined, 'calc-split');
      const leftCol = el('div', undefined, 'calc-input-card');
      const rightCol = el('div', undefined, 'calc-right-col');
      split.append(leftCol, rightCol);
      mainArea.append(split);

      if (topic.id === 'hyponatremia') renderHyponatremiaCalc(leftCol, rightCol);
      else if (topic.id === 'hypernatremia') renderHypernatremiaCalc(leftCol, rightCol);
      else if (topic.id === 'hypokalemia') renderHypokalemiaCalc(leftCol, rightCol);
      else if (topic.id === 'hyperkalemia') renderHyperkalemiaCalc(leftCol, rightCol);
    } else {
      const protoWrap = el('div', undefined, 'calc-proto-wrap');
      mainArea.append(protoWrap);
      if (topic.id === 'hyponatremia') renderHyponatremiaTab(activeSubTab, protoWrap);
      else if (topic.id === 'hypernatremia') renderHypernatremiaTab(activeSubTab, protoWrap);
      else if (topic.id === 'hypokalemia') renderHypokalemiaTab(activeSubTab, protoWrap);
      else if (topic.id === 'hyperkalemia') renderHyperkalemiaTab(activeSubTab, protoWrap);
    }
  }

  function renderSidebarList() {
    const listWrap = document.getElementById('calTopicList');
    const countBadge = document.getElementById('calTopicCount');
    if (!listWrap) return;

    const q = normalize(topicSearch).trim().split(/\s+/).filter(Boolean);
    const filtered = TOPICS.filter(t =>
      q.every(w => normalize(`${t.title} ${t.subtitle} ${t.keywords}`).includes(w))
    );
    if (countBadge) countBadge.textContent = String(filtered.length);

    listWrap.replaceChildren();
    if (!filtered.length) {
      listWrap.append(el('div', 'Không tìm thấy chủ đề phù hợp.', 'meta'));
      return;
    }

    for (const t of filtered) {
      const a = el('a', undefined, `cal-topic-link${t.id === activeTopicId ? ' active' : ''}`);
      a.href = `#/${t.id}`;
      const ico = el('span', t.icon, 'cal-topic-ico');
      const info = el('span', undefined, 'cal-topic-info');
      info.append(el('strong', t.title), el('small', t.subtitle));
      a.append(ico, info, el('span', '›', 'cal-topic-arrow'));
      if (t.id === activeTopicId) a.setAttribute('aria-current', 'page');
      listWrap.append(a);
    }
  }

  function syncThemeButton() {
    const btn = document.getElementById('calThemeBtn');
    if (!btn) return;
    const isDark = document.body.classList.contains('dark');
    btn.textContent = isDark ? '☀ Chế độ sáng' : '☾ Chế độ tối';
  }

  function handleHashRoute() {
    const nextId = parseRouteHash();
    if (nextId !== activeTopicId) {
      activeTopicId = nextId;
      activeSubTab = (TOPICS.find(t => t.id === activeTopicId) || TOPICS[0]).tabs[0].id;
    }
    if (location.hash !== `#/${activeTopicId}`) {
      history.replaceState(null, '', `#/${activeTopicId}`);
    }
    const sb = document.getElementById('calSidebar');
    if (sb) sb.classList.remove('open');
    renderSidebarList();
    renderBody();
  }

  function bootStandalone() {
    if (!document.getElementById('calApp')) return;

    // Theme init (default dark like MyMDCal unless user chose light)
    try {
      const saved = localStorage.getItem('oncology-cal-theme');
      if (saved === 'light') document.body.classList.remove('dark');
      else document.body.classList.add('dark');
    } catch {}
    syncThemeButton();

    const themeBtn = document.getElementById('calThemeBtn');
    if (themeBtn) {
      themeBtn.onclick = () => {
        document.body.classList.toggle('dark');
        try {
          localStorage.setItem('oncology-cal-theme', document.body.classList.contains('dark') ? 'dark' : 'light');
        } catch {}
        syncThemeButton();
      };
    }

    const searchInp = document.getElementById('calSearch');
    if (searchInp) {
      searchInp.addEventListener('input', e => {
        topicSearch = e.target.value;
        renderSidebarList();
      });
    }

    const sb = document.getElementById('calSidebar');
    const openBtn = document.getElementById('calMenuBtn');
    const closeBtn = document.getElementById('calCloseMenu');
    if (openBtn && sb) openBtn.onclick = () => sb.classList.add('open');
    if (closeBtn && sb) closeBtn.onclick = () => sb.classList.remove('open');
    document.querySelector('.cal-main-shell')?.addEventListener('click', e => {
      if (sb && !e.target.closest('#calMenuBtn')) sb.classList.remove('open');
    });

    window.addEventListener('hashchange', handleHashRoute);
    handleHashRoute();
  }

  bootStandalone();
})();
