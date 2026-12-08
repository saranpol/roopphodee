/* รูปพอดี — crop + resize only. The photo never leaves the browser. No face or background editing. */
(function () {
  'use strict';
  var SPECS = window.SPECS || [];
  var $ = function (id) { return document.getElementById(id); };

  var spec = null;
  var bmp = null;            // decoded source image (orientation applied)
  var view = { s: 1, x: 0, y: 0 };  // image scale + top-left, in frame CSS px
  var frame = { w: 320, h: 400 };
  var lines = {};            // guide lines, fraction of frame height from the top
  var lastBlob = null, lastDim = null;
  var canvas = $('stage'), ctx = canvas.getContext('2d');

  /* ---------- spec picker ---------- */
  function fmtSpec(s) {
    var bits = [];
    if (s.printMM) bits.push(mmLabel(s.printMM));
    bits.push(s.px.w + '×' + s.px.h + ' พิกเซล');
    if (s.minKB) bits.push('ไม่น้อยกว่า ' + s.minKB + ' KB');
    if (s.maxKB) bits.push('ไม่เกิน ' + kbLabel(s.maxKB));
    return bits.join(' · ');
  }
  function mmLabel(mm) {
    return (mm.label ? mm.label + ' ' : '') + '(' + trim(mm.w / 10) + '×' + trim(mm.h / 10) + ' ซม.)';
  }
  function kbLabel(kb) { return kb >= 1024 ? trim(kb / 1024) + ' MB' : kb + ' KB'; }
  function trim(n) { return String(Math.round(n * 100) / 100); }

  function renderPicker() {
    var box = $('specs');
    box.innerHTML = '';
    SPECS.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'spec';
      b.setAttribute('data-id', s.id);
      b.innerHTML = '<span class="spec-name"></span><span class="spec-num"></span>';
      b.querySelector('.spec-name').textContent = s.name;
      b.querySelector('.spec-num').textContent = fmtSpec(s);
      b.addEventListener('click', function () { choose(s.id, true); });
      box.appendChild(b);
    });
  }

  function choose(id, userClick) {
    spec = SPECS.filter(function (s) { return s.id === id; })[0] || SPECS[0];
    if (!spec) return;
    Array.prototype.forEach.call(document.querySelectorAll('.spec'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-id') === spec.id ? 'true' : 'false');
    });
    // official rules panel
    $('rule-title').textContent = spec.name;
    var ul = $('rule-list'); ul.innerHTML = '';
    (spec.rules || []).forEach(function (r) {
      var li = document.createElement('li'); li.textContent = r; ul.appendChild(li);
    });
    var src = $('rule-src'); src.innerHTML = '';
    (spec.sources || []).forEach(function (s, i) {
      if (i) src.appendChild(document.createTextNode(' · '));
      var a = document.createElement('a');
      a.href = s.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = s.label;
      src.appendChild(a);
    });
    $('rule-note').textContent = spec.note || '';
    $('rule-note').hidden = !spec.note;
    $('rule-checked').textContent = spec.checked ? 'ตรวจกับต้นทางล่าสุด ' + spec.checked : '';
    // frame
    var maxW = Math.min(360, ($('stage-wrap').clientWidth || 360));
    var ar = spec.px.w / spec.px.h;
    frame.w = Math.round(maxW);
    frame.h = Math.round(maxW / ar);
    if (frame.h > 460) { frame.h = 460; frame.w = Math.round(460 * ar); }
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(frame.w * dpr); canvas.height = Math.round(frame.h * dpr);
    canvas.style.width = frame.w + 'px'; canvas.style.height = frame.h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // guide lines
    lines = {};
    if (spec.head) { lines.crown = 0.14; lines.chin = 0.14 + (spec.head.min + spec.head.max) / 2; }
    if (spec.eyes) { lines.eyes = 1 - (spec.eyes.min + spec.eyes.max) / 2; }
    $('guide-help').hidden = !(spec.head || spec.eyes);
    if (bmp) fit();
    draw(); report();
    if (userClick && history.replaceState) history.replaceState(null, '', '#' + spec.id);
  }

  /* ---------- load photo ---------- */
  function loadFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
      return fail('ไฟล์นี้ไม่ใช่รูปภาพ เลือกไฟล์ JPG หรือ PNG');
    }
    var p = window.createImageBitmap
      ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return viaImg(file); })
      : viaImg(file);
    p.then(function (b) {
      bmp = b; lastBlob = null;
      $('editor').hidden = false; $('load-error').hidden = true;
      choose(spec.id); fit(); draw(); report();
      $('editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(function () {
      fail('เปิดรูปนี้ไม่ได้ ถ้าเป็นไฟล์ HEIC จาก iPhone ให้แปลงเป็น JPG ก่อน (แชร์รูป → ตัวเลือก → เข้ากันได้มากที่สุด)');
    });
  }
  function viaImg(file) {
    return new Promise(function (ok, no) {
      var im = new Image();
      im.onload = function () { ok(im); };
      im.onerror = no;
      im.src = URL.createObjectURL(file);
    });
  }
  function fail(msg) { var e = $('load-error'); e.textContent = msg; e.hidden = false; }

  function minScale() { return Math.max(frame.w / bmp.width, frame.h / bmp.height); }
  function fit() {
    view.s = minScale();
    view.x = (frame.w - bmp.width * view.s) / 2;
    view.y = (frame.h - bmp.height * view.s) / 2;
    $('zoom').value = 0;
  }
  function clamp() {
    var ms = minScale();
    view.s = Math.min(Math.max(view.s, ms), ms * 6);
    view.x = Math.min(0, Math.max(frame.w - bmp.width * view.s, view.x));
    view.y = Math.min(0, Math.max(frame.h - bmp.height * view.s, view.y));
  }
  function zoomAt(factor, cx, cy) {
    var before = view.s;
    view.s *= factor;
    var ms = minScale();
    view.s = Math.min(Math.max(view.s, ms), ms * 6);
    var k = view.s / before;
    view.x = cx - (cx - view.x) * k;
    view.y = cy - (cy - view.y) * k;
    clamp();
    $('zoom').value = Math.round(Math.log(view.s / ms) / Math.log(6) * 100);
    changed();
  }
  function changed() { lastBlob = null; lastDim = null; draw(); report(); }

  /* ---------- draw ---------- */
  var LINE_META = {
    crown: { label: 'บนสุดของศีรษะ', color: '#0B6E4F' },
    chin: { label: 'ปลายคาง', color: '#0B6E4F' },
    eyes: { label: 'ระดับตา', color: '#1F4E9C' }
  };
  function draw() {
    ctx.clearRect(0, 0, frame.w, frame.h);
    ctx.fillStyle = '#E9E6DE'; ctx.fillRect(0, 0, frame.w, frame.h);
    if (!bmp) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, view.x, view.y, bmp.width * view.s, bmp.height * view.s);
    // centre line
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1; ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.moveTo(frame.w / 2, 0); ctx.lineTo(frame.w / 2, frame.h); ctx.stroke();
    ctx.restore();
    // allowed eye band
    if (spec.eyes) {
      ctx.fillStyle = 'rgba(31,78,156,.13)';
      var top = (1 - spec.eyes.max) * frame.h, bot = (1 - spec.eyes.min) * frame.h;
      ctx.fillRect(0, top, frame.w, bot - top);
    }
    Object.keys(lines).forEach(function (k) {
      var y = lines[k] * frame.h, m = LINE_META[k];
      ctx.save();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.globalAlpha = .7;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(frame.w, y); ctx.stroke();
      ctx.globalAlpha = 1; ctx.strokeStyle = m.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(frame.w, y); ctx.stroke();
      // handle + label on the right
      ctx.font = '600 12px Sarabun, sans-serif';
      var tw = ctx.measureText(m.label).width + 26;
      ctx.fillStyle = m.color;
      roundRect(frame.w - tw - 4, y - 12, tw, 24, 12); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
      ctx.fillText('↕ ' + m.label, frame.w - tw + 4, y + 1);
      ctx.restore();
    });
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  /* ---------- pointer input ---------- */
  var ptrs = {}, drag = null;
  function pos(e) { var r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function lineAt(p) {
    var best = null, bd = 20;
    Object.keys(lines).forEach(function (k) {
      var d = Math.abs(lines[k] * frame.h - p.y);
      if (d < bd && p.x > frame.w * 0.45) { bd = d; best = k; }
    });
    return best;
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (!bmp) return;
    canvas.setPointerCapture(e.pointerId);
    var p = pos(e); ptrs[e.pointerId] = p;
    var ids = Object.keys(ptrs);
    if (ids.length === 1) {
      var l = lineAt(p);
      drag = l ? { line: l } : { pan: true, x: p.x, y: p.y };
    } else if (ids.length === 2) {
      var a = ptrs[ids[0]], b = ptrs[ids[1]];
      drag = { pinch: true, d: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!bmp) return;
    var p = pos(e);
    if (!ptrs[e.pointerId]) { canvas.style.cursor = lineAt(p) ? 'ns-resize' : 'grab'; return; }
    ptrs[e.pointerId] = p;
    if (!drag) return;
    if (drag.line) {
      lines[drag.line] = Math.min(0.99, Math.max(0.01, p.y / frame.h));
      changed();
    } else if (drag.pan) {
      view.x += p.x - drag.x; view.y += p.y - drag.y; drag.x = p.x; drag.y = p.y;
      clamp(); changed();
    } else if (drag.pinch) {
      var ids = Object.keys(ptrs); if (ids.length < 2) return;
      var a = ptrs[ids[0]], b = ptrs[ids[1]];
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      if (drag.d > 0) zoomAt(d / drag.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      drag.d = d;
    }
  });
  function up(e) { delete ptrs[e.pointerId]; drag = null; }
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', function (e) {
    if (!bmp) return;
    e.preventDefault();
    var p = pos(e);
    zoomAt(e.deltaY < 0 ? 1.06 : 1 / 1.06, p.x, p.y);
  }, { passive: false });
  $('zoom').addEventListener('input', function () {
    if (!bmp) return;
    var target = minScale() * Math.pow(6, this.value / 100);
    var before = view.s; view.s = target;
    var k = view.s / before, cx = frame.w / 2, cy = frame.h / 2;
    view.x = cx - (cx - view.x) * k; view.y = cy - (cy - view.y) * k;
    clamp(); changed();
  });
  canvas.addEventListener('keydown', function (e) {
    if (!bmp) return;
    var step = e.shiftKey ? 10 : 2, k = e.key;
    if (k === 'ArrowLeft') view.x -= step; else if (k === 'ArrowRight') view.x += step;
    else if (k === 'ArrowUp') view.y -= step; else if (k === 'ArrowDown') view.y += step;
    else if (k === '+' || k === '=') return zoomAt(1.04, frame.w / 2, frame.h / 2);
    else if (k === '-') return zoomAt(1 / 1.04, frame.w / 2, frame.h / 2);
    else return;
    e.preventDefault(); clamp(); changed();
  });

  /* ---------- render output ---------- */
  function cropRect() {
    return { sx: -view.x / view.s, sy: -view.y / view.s, sw: frame.w / view.s, sh: frame.h / view.s };
  }
  // high-quality downscale: halve until close, then final draw
  function renderTo(w, h) {
    var c = cropRect();
    var cur = document.createElement('canvas');
    var cw = Math.max(1, Math.round(c.sw)), ch = Math.max(1, Math.round(c.sh));
    cur.width = cw; cur.height = ch;
    var g = cur.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch);   // PNG transparency → white, JPEG has no alpha
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, c.sx, c.sy, c.sw, c.sh, 0, 0, cw, ch);
    while (cw / 2 >= w && ch / 2 >= h) {
      var nw = Math.round(cw / 2), nh = Math.round(ch / 2);
      var n = document.createElement('canvas'); n.width = nw; n.height = nh;
      var ng = n.getContext('2d'); ng.imageSmoothingQuality = 'high';
      ng.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
      cur = n; cw = nw; ch = nh;
    }
    var out = document.createElement('canvas'); out.width = w; out.height = h;
    var og = out.getContext('2d'); og.imageSmoothingQuality = 'high';
    og.drawImage(cur, 0, 0, cw, ch, 0, 0, w, h);
    return out;
  }
  function toJpeg(cv, q) {
    return new Promise(function (ok) { cv.toBlob(ok, 'image/jpeg', q); });
  }
  // highest quality that fits under maxKB (binary search)
  function encode(cv, maxKB) {
    if (!maxKB) return toJpeg(cv, 0.95).then(function (b) { return { blob: b, q: 0.95 }; });
    var cap = maxKB * 1024;
    return toJpeg(cv, 0.95).then(function (b) {
      if (b.size <= cap) return { blob: b, q: 0.95 };
      var lo = 0.3, hi = 0.95, best = null, i = 0;
      function step() {
        if (i++ >= 7) return best ? best : toJpeg(cv, 0.3).then(function (bb) { return { blob: bb, q: 0.3 }; });
        var mid = (lo + hi) / 2;
        return toJpeg(cv, mid).then(function (bb) {
          if (bb.size <= cap) { best = { blob: bb, q: mid }; lo = mid; } else { hi = mid; }
          return step();
        });
      }
      return step();
    });
  }
  // meets both limits; when the file is under the minimum, raise quality, then pixel size (same proportion)
  function encodeSpec() {
    var scales = [1, 1.5, 2, 3], i = 0;
    function attempt() {
      var k = scales[i], w = Math.round(spec.px.w * k), h = Math.round(spec.px.h * k);
      var cv = renderTo(w, h);
      return encode(cv, spec.maxKB).then(function (r) {
        r.w = w; r.h = h;
        if (!spec.minKB || r.blob.size >= spec.minKB * 1024) return r;
        return toJpeg(cv, 1).then(function (b) {
          var ok = b.size >= spec.minKB * 1024 && (!spec.maxKB || b.size <= spec.maxKB * 1024);
          if (ok) return { blob: b, q: 1, w: w, h: h };
          if (++i < scales.length) return attempt();
          return r;
        });
      });
    }
    return attempt();
  }
  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  $('dl-file').addEventListener('click', function () {
    if (!bmp) return;
    var btn = this; btn.disabled = true;
    encodeSpec().then(function (r) {
      lastBlob = r.blob; lastDim = { w: r.w, h: r.h }; btn.disabled = false;
      report();
      // the report shows the failure; never hand over a file that breaks the rule
      if (spec.maxKB && r.blob.size > spec.maxKB * 1024) return;
      if (spec.minKB && r.blob.size < spec.minKB * 1024) return;
      download(r.blob, spec.id + '-' + r.w + 'x' + r.h + '.jpg');
    });
  });

  /* ---------- print sheet: 4×6 inch at 300 dpi, exact physical size ---------- */
  $('dl-sheet').addEventListener('click', function () {
    if (!bmp || !spec.printMM) return;
    var DPI = 300, W = 6 * DPI, H = 4 * DPI;
    var pw = Math.round(spec.printMM.w / 25.4 * DPI), ph = Math.round(spec.printMM.h / 25.4 * DPI);
    var gap = Math.round(2 / 25.4 * DPI), margin = Math.round(4 / 25.4 * DPI), foot = 70;
    var cols = Math.floor((W - 2 * margin + gap) / (pw + gap));
    var rows = Math.floor((H - 2 * margin - foot + gap) / (ph + gap));
    var photo = renderTo(pw, ph);
    var sh = document.createElement('canvas'); sh.width = W; sh.height = H;
    var g = sh.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    var gw = cols * pw + (cols - 1) * gap, gh = rows * ph + (rows - 1) * gap;
    var ox = Math.round((W - gw) / 2), oy = Math.round((H - foot - gh) / 2);
    for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) {
      var x = ox + c * (pw + gap), y = oy + r * (ph + gap);
      g.drawImage(photo, x, y);
      g.strokeStyle = '#9AA0A6'; g.lineWidth = 1; g.strokeRect(x - .5, y - .5, pw + 1, ph + 1);
    }
    g.fillStyle = '#5A5F6B'; g.font = '28px Sarabun, sans-serif'; g.textBaseline = 'middle';
    g.fillText(spec.name + ' · ' + trim(spec.printMM.w / 10) + '×' + trim(spec.printMM.h / 10) + ' ซม. × ' + (rows * cols) +
      ' รูป · สั่งพิมพ์ขนาด 4×6 นิ้ว (4R) แบบ "ขนาดจริง 100%" ห้ามเลือกเต็มกระดาษ/ครอบตัด', margin, H - foot / 2);
    toJpeg(sh, 0.95).then(function (b) { download(b, spec.id + '-print-4x6.jpg'); });
  });

  /* ---------- check report ---------- */
  function pct(n) { return (Math.round(n * 1000) / 10) + '%'; }
  function row(state, title, detail) { return { state: state, title: title, detail: detail }; }
  function report() {
    var box = $('report');
    if (!bmp || !spec) { box.innerHTML = ''; return; }
    var rows = [], c = cropRect();
    var dim = lastDim || spec.px;
    rows.push(row('ok', 'ขนาดภาพ ' + dim.w + '×' + dim.h + ' พิกเซล',
      spec.pxWhy || 'ตัดและย่อให้ตรงสัดส่วนที่กำหนดพอดี'));
    var up = c.sw < spec.px.w * 0.98;
    rows.push(up
      ? row('bad', 'รูปต้นฉบับเล็กไป', 'ส่วนที่ครอบมีแค่ ' + Math.round(c.sw) + '×' + Math.round(c.sh) + ' พิกเซล ต้องขยายขึ้น ภาพอาจไม่คม ใช้รูปที่ใหญ่กว่าหรือซูมออกก่อนดาวน์โหลด')
      : row('ok', 'ความละเอียดต้นฉบับพอ', 'ส่วนที่ครอบ ' + Math.round(c.sw) + '×' + Math.round(c.sh) + ' พิกเซล ไม่ต้องขยายภาพ'));
    if (spec.head && lines.crown != null) {
      var hh = lines.chin - lines.crown;
      var ok = hh >= spec.head.min && hh <= spec.head.max;
      rows.push(row(ok ? 'ok' : 'bad', 'ความสูงศีรษะ ' + pct(hh) + ' ของภาพ',
        'เกณฑ์ ' + pct(spec.head.min) + '–' + pct(spec.head.max) + (ok ? '' : (hh < spec.head.min ? ' · ศีรษะเล็กไป ซูมเข้า' : ' · ศีรษะใหญ่ไป ซูมออก')) +
        ' · วัดจากเส้น "บนสุดของศีรษะ" ถึงเส้น "ปลายคาง" ที่คุณลากไว้'));
    }
    if (spec.eyes && lines.eyes != null) {
      var eh = 1 - lines.eyes;
      var ok2 = eh >= spec.eyes.min && eh <= spec.eyes.max;
      rows.push(row(ok2 ? 'ok' : 'bad', 'ระดับตาอยู่สูง ' + pct(eh) + ' จากขอบล่าง',
        'เกณฑ์ ' + pct(spec.eyes.min) + '–' + pct(spec.eyes.max) + (ok2 ? '' : ' · เลื่อนรูปขึ้นหรือลงให้ตาอยู่ในแถบสีฟ้า')));
    }
    if (spec.maxKB || spec.minKB) {
      var lim = [];
      if (spec.minKB) lim.push('ไม่น้อยกว่า ' + spec.minKB + ' KB');
      if (spec.maxKB) lim.push('ไม่เกิน ' + kbLabel(spec.maxKB));
      if (lastBlob) {
        var kb = lastBlob.size / 1024;
        var small = spec.minKB && kb < spec.minKB, big = spec.maxKB && kb > spec.maxKB;
        rows.push(row(small || big ? 'bad' : 'ok', 'ขนาดไฟล์ ' + (Math.round(kb * 10) / 10) + ' KB',
          'เกณฑ์ ' + lim.join(' และ ') + (big ? ' · ย่อไม่ลงถึงเกณฑ์' : '') + (small ? ' · ไฟล์ยังเล็กกว่าเกณฑ์ ลองใช้รูปต้นฉบับที่ละเอียดกว่า' : '')));
      } else {
        rows.push(row('wait', 'ขนาดไฟล์ ' + lim.join(' และ '), 'ระบบจะปรับไฟล์ให้อยู่ในเกณฑ์ตอนกดดาวน์โหลด แล้วแสดงขนาดจริงตรงนี้'));
      }
    }
    (spec.manual || []).forEach(function (m) { rows.push(row('you', m, 'ข้อนี้เครื่องมือตรวจให้ไม่ได้ ต้องดูด้วยตาเอง')); });
    var icon = { ok: '✓', bad: '✕', warn: '!', wait: '…', you: 'ดู' };
    box.innerHTML = '';
    rows.forEach(function (r) {
      var li = document.createElement('li'); li.className = 'r-' + r.state;
      var i = document.createElement('span'); i.className = 'r-icon'; i.textContent = icon[r.state];
      var t = document.createElement('div');
      var b = document.createElement('b'); b.textContent = r.title;
      var d = document.createElement('span'); d.textContent = r.detail;
      t.appendChild(b); t.appendChild(d); li.appendChild(i); li.appendChild(t); box.appendChild(li);
    });
    $('dl-sheet').hidden = !spec.printMM;
  }

  /* ---------- wire up ---------- */
  $('file').addEventListener('change', function () { loadFile(this.files[0]); });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); });
  });
  drop.addEventListener('drop', function (e) { loadFile(e.dataTransfer.files[0]); });
  $('reset').addEventListener('click', function () { if (bmp) { fit(); changed(); } });
  // Rebuild the canvas after a resize without discarding the user's crop.
  window.addEventListener('resize', function () {
    if (!spec || !bmp) return;
    var old = { x: view.x, y: view.y, s: view.s, fw: frame.w, fh: frame.h };
    choose(spec.id);
    var oldCX = (old.x + old.fw / 2) / old.fw;
    var oldCY = (old.y + old.fh / 2) / old.fh;
    var ms = minScale();
    view.s = Math.max(ms, old.s * (frame.w / old.fw));
    view.x = oldCX * frame.w - bmp.width * view.s / 2;
    view.y = oldCY * frame.h - bmp.height * view.s / 2;
    clamp();
    changed();
  });

  renderPicker();
  var want = (location.hash || '').slice(1) || (document.body.getAttribute('data-spec') || '');
  choose(want || (SPECS[0] && SPECS[0].id));

})();
