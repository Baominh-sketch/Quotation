// ==========================================================================
// JS_SAP_Studio.js — Hệ Thống ERP Goods Link JSC (SAP Fiori Morning Horizon)
// Tách riêng từ index.html: Realtime Cloud, Auto-Save, Conflict Lock,
// Master Data Logo/Watermark, Selection-Range Persistence & Crisp PDF Export
// ==========================================================================
// Kết nối WebSocket trực tiếp tới Firestore (tắt IndexedDB multi-tab lock để onSnapshot giữa các tab nhảy tức thì 100%)
    window.masterCache = { sp: {}, kh: {}, bank: {}, nl: {}, logo: {}, watermark: {}, orders: {} };
    window.gioHang = [];
    window.bomMaterialsList = [];
    window.orderLogisticsList = [];
    window.ordLogisticsEnabled = false;
    window.draftGiaAppliedOrderCostCur = 0;
    window.draftBaseGoodsPriceCur = undefined;
    window.dangSuaNLId = null;
    window.dangSuaCPId = null;
    window.cheDoHienTai = 'BG_VN';
    window.currentSpImageBase64 = '';
    window.currentMasterSpImageBase64 = '';
    window.currentMasterLogoBase64 = '';
    window.currentMasterWmBase64 = '';
    window.selectedLogoMasterId = localStorage.getItem('argon_selected_logo_id') || '';
    window.selectedWmMasterId = localStorage.getItem('argon_selected_wm_id') || '';
    window.rawWatermarkBase64 = '';
    window.processedWatermarkBase64 = '';
    window.wmOpacityPercent = 20;
    window.logoSizePx = parseInt(localStorage.getItem('argon_logo_size_px') || '100', 10) || 100;
    window.kpChartInstance = null;
    window.autoSaveCloudEnabled = true;
    window.savedA4CustomHtml = {};
    window.conflictBannerDismissedFor = '';

    const A4_FORMATTABLE_IDS = [
      'sysTen', 'sysDiaChi', 'sysLienHeCty', 'docTitleMain',
      'preKhach', 'preLienHe', 'preDieuKhoan', 'preNotesRieng',
      'prePaymentTerm', 'preBankInfo', 'preEnNote', 'preAmountInWords'
    ];

    function coDinhDangHtmlTuyChinh(htmlStr) {
      if (!htmlStr) return false;
      return /<(span|b|strong|i|em|u|strike|s|font|mark)|style\s*=/i.test(htmlStr);
    }

    window.thuThapDinhDangA4TuyChinh = function() {
      const result = { fields: {}, tableCells: {} };
      A4_FORMATTABLE_IDS.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        const h = el.innerHTML || '';
        if (coDinhDangHtmlTuyChinh(h)) {
          result.fields[id] = { html: h, text: (el.innerText || '').trim() };
        }
      });

      const preTable = document.getElementById('preTable');
      if (preTable) {
        const rows = preTable.querySelectorAll('tr');
        rows.forEach((tr, rIdx) => {
          const cells = tr.querySelectorAll('td');
          cells.forEach((td, cIdx) => {
            if (td.querySelector('img')) return; // Không lưu lại ảnh base64 vào map định dạng chữ
            const h = td.innerHTML || '';
            if (coDinhDangHtmlTuyChinh(h)) {
              result.tableCells[`${rIdx}_${cIdx}`] = { html: h, text: (td.innerText || '').trim() };
            }
          });
        });
      }

      const hasAny = Object.keys(result.fields).length > 0 || Object.keys(result.tableCells).length > 0;
      window.savedA4CustomHtml = hasAny ? result : {};
      return window.savedA4CustomHtml;
    };

    window.apDungDinhDangA4TuyChinh = function(savedMap) {
      if (!savedMap || typeof savedMap !== 'object') return;
      const fields = savedMap.fields || {};
      Object.keys(fields).forEach(id => {
        const el = document.getElementById(id);
        const entry = fields[id];
        if (el && entry && entry.html) {
          const curTxt = (el.innerText || '').trim();
          if (!entry.text || curTxt === entry.text) {
            el.innerHTML = entry.html;
          }
        }
      });

      const tableCells = savedMap.tableCells || {};
      const preTable = document.getElementById('preTable');
      if (preTable && Object.keys(tableCells).length > 0) {
        const rows = preTable.querySelectorAll('tr');
        Object.keys(tableCells).forEach(key => {
          const [rStr, cStr] = key.split('_');
          const tr = rows[parseInt(rStr, 10)];
          if (!tr) return;
          const td = tr.querySelectorAll('td')[parseInt(cStr, 10)];
          const entry = tableCells[key];
          if (td && !td.querySelector('img') && entry && entry.html) {
            const curTxt = (td.innerText || '').trim();
            if (!entry.text || curTxt === entry.text) {
              td.innerHTML = entry.html;
            }
          }
        });
      }
    };

    function capNhatTextGiuDinhDang(elOrId, newText) {
      const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
      if (!el) return;
      const nextStr = String(newText ?? '');
      const curStr = (el.innerText || '');
      if (curStr.trim() === nextStr.trim() && coDinhDangHtmlTuyChinh(el.innerHTML)) {
        return; // Giữ nguyên định dạng màu/font/in đậm đã bôi đen khi nội dung chữ không đổi
      }
      el.innerText = nextStr;
    }

    window.hienCanhBaoXungDotDon = function(maDon, editorSession, updatedIso) {
      const banner = document.getElementById('sapConflictBanner');
      const msgEl = document.getElementById('sapConflictMessage');
      const btnReload = document.getElementById('btnConflictReload');
      if (!banner || !msgEl) return;

      const timeStr = updatedIso
        ? new Date(updatedIso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        : 'vừa xong';

      msgEl.innerHTML = `⚠️ Phiên <b>${escapeHtml(editorSession)}</b> vừa chỉnh sửa chứng từ <b>[${escapeHtml(maDon)}]</b> lúc <b>${timeStr}</b>. Tải bản mới nhất để tránh ghi đè dữ liệu!`;
      if (btnReload) {
        btnReload.onclick = function() {
          window.anCanhBaoXungDotDon();
          window.taiDonTuApp(maDon, false);
        };
      }
      banner.style.display = 'flex';
    };

    window.anCanhBaoXungDotDon = function(dismissKey = '') {
      const banner = document.getElementById('sapConflictBanner');
      if (banner) banner.style.display = 'none';
      if (dismissKey) window.conflictBannerDismissedFor = dismissKey;
    };

    // Định danh phiên làm việc DUY NHẤT cho từng Tab / Trình duyệt (KHÔNG đọc từ sessionStorage vì Chrome Duplicate Tab sẽ nhân bản trùng ID!)
    window.currentClientSessionId = 'TAB_' + Date.now().toString(36).slice(-4).toUpperCase() + '_' + Math.random().toString(36).substring(2, 6).toUpperCase();

    // Cấu hình Cộng tác trực tiếp Realtime kiểu Google Sheets (Live Co-Editing & Presence)
    window.liveFollowModeEnabled = localStorage.getItem('argon_live_sync_enabled') !== 'false';
    window.currentUserName = localStorage.getItem('argon_user_display_name') || '';
    window.currentActiveFieldId = '';
    window.currentActiveFieldLabel = '';
    window.livePeersMap = {};
    window.lastAppliedLiveStamp = '';
    let activeOrderDocUnsubscribe = null;
    let activeSubscribedOrderId = '';
    let presenceCollectionBlocked = false;
    let localLiveTimer = null;
    let remoteCursorClearTimer = null;
    let presenceDebounceTimer = null;
    let presenceHeartbeatInterval = null;

    // Kênh truyền siêu tốc nội bộ (<50ms) khi mở nhiều Tab trên cùng máy, song song với Cloud Firestore cho nhiều máy khác nhau
    let liveBroadcastChannel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        liveBroadcastChannel = new BroadcastChannel('argon_erp_live_v2');
      }
    } catch (e) {}

    const PEER_COLOR_PALETTE = ['#0070f2', '#059669', '#7c3aed', '#d97706', '#db2777', '#0891b2'];
    const FIELD_LABELS_VI = {
      inKhach: 'Tên khách hàng',
      inLienHe: 'Liên hệ / Attn',
      inMa: 'Số chứng từ',
      inNgay: 'Ngày lập',
      inPreparedBy: 'Prepared by',
      inValidUntil: 'Valid until',
      inDiaDiemXK: 'Địa điểm xuất kho',
      inBienSoXe: 'Biển số xe',
      inTitleEN: 'Tiêu đề báo giá EN',
      chkIsPI: 'Chế độ Proforma Invoice',
      chkShowBankInfo: 'Hiện Thông tin Ngân hàng',
      chkShowVolume: 'Hiện cột Volume / SL',
      inDieuKhoan: 'Điều khoản (TERMS)',
      inNotesRieng: 'Ghi chú (NOTES)',
      inEnNote: 'Câu Note liên hệ',
      inPaymentTerm: 'Phương thức thanh toán',
      inBankInfo: 'Ngân hàng T/T',
      inVolumeType: 'Loại Volume',
      inCurrency: 'Tiền tệ',
      inTenSP: 'Mô tả sản phẩm',
      inMaSPMoi: 'Mã SP',
      inDVT: 'Đơn vị tính',
      inSL: 'SL / 1 Cont',
      inSoCont: 'Số Cont SP',
      inGia: 'Đơn giá SP',
      inVAT: 'Thuế VAT',
      bomPcsPerCarton: 'Số trái / thùng',
      bomOrderCalcMode: 'Đơn vị tính giá đơn',
      bomInTenNL: 'Tên nguyên liệu',
      bomInGiaNL: 'Giá tiền nguyên liệu',
      bomMarginPct: '% Lợi nhuận giá thành',
      ordContCount: 'Số lượng Container',
      ordUnitsPerCont: 'Số lượng đóng / 1 Cont',
      ordInTenCP: 'Tên chi phí Logistics / Cước',
      ordInSoTien: 'Số tiền cước / phí đơn',
      inEmailKhach: 'Email khách hàng',
      inThongTinLienHeMail: 'Liên hệ người gửi',
      inEmailSubject: 'Tiêu đề Email',
      inEmailBody: 'Nội dung Email',
      a4Paper: 'Trực tiếp trên tờ A4'
    };

    function layMauCuaPhien(sessionId) {
      const s = String(sessionId || 'DEFAULT');
      let hash = 0;
      for (let i = 0; i < s.length; i++) hash = ((hash << 5) - hash) + s.charCodeAt(i);
      return PEER_COLOR_PALETTE[Math.abs(hash) % PEER_COLOR_PALETTE.length];
    }

    function layChuCaiVietTatTen(name) {
      const clean = String(name || '').trim();
      if (!clean) return 'BM';
      const parts = clean.split(/\s+/).filter(Boolean);
      if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    function layTenHienThiCuaToi() {
      const saved = (window.currentUserName || '').trim();
      if (saved) return saved;
      return 'Thành viên #' + window.currentClientSessionId.slice(-3);
    }

    function dinhDangTenDongNghiep(peerName, peerSession) {
      const raw = String(peerName || '').trim() || ('Phiên ' + String(peerSession || '').slice(-3));
      const myRaw = (window.currentUserName || '').trim();
      if (myRaw && raw === myRaw && peerSession && peerSession !== window.currentClientSessionId) {
        return `${raw} (Tab ${String(peerSession).slice(-2)})`;
      }
      return raw;
    }

    function capNhatAvatarNguoiDungTrenShell() {
      const av = document.getElementById('sapUserAvatarBtn');
      if (!av) return;
      const custom = (window.currentUserName || '').trim();
      av.innerText = custom ? layChuCaiVietTatTen(custom) : 'BM';
      av.title = custom
        ? `${custom} — Bấm để đổi tên hiển thị Live Sync`
        : `Đang dùng mã ${layTenHienThiCuaToi()} — Bấm vào đây để đặt tên của bạn khi làm việc nhóm`;
    }

    window.moCaiDatTenNguoiDung = function() {
      let modal = document.getElementById('sapUserNameModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'sapUserNameModal';
        modal.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(15,23,42,0.5);backdrop-filter:blur(2px);z-index:999997;align-items:center;justify-content:center;padding:16px;';
        modal.innerHTML = `
          <div style="background:#ffffff;width:100%;max-width:390px;border-radius:14px;border:1px solid var(--sap-border);box-shadow:var(--sap-shadow-modal);overflow:hidden;">
            <div style="padding:14px 18px;background:var(--sap-brand-light);border-bottom:1px solid var(--sap-brand-border);font-weight:800;font-size:14px;color:var(--sap-brand);display:flex;justify-content:space-between;align-items:center;">
              <span>Đặt Tên Hiển Thị Khi Nhập Đơn Live</span>
              <button type="button" id="btnCloseUserNameModal" style="border:none;background:transparent;font-size:18px;cursor:pointer;color:var(--sap-text-secondary);">✕</button>
            </div>
            <div style="padding:16px 18px;">
              <label style="font-size:12px;font-weight:700;color:var(--sap-text-secondary);display:block;margin-bottom:6px;">Tên của bạn (để đồng nghiệp thấy ai đang nhập đơn trực tiếp như Google Sheets):</label>
              <input type="text" id="inpSapUserDisplayName" placeholder="VD: Bảo Minh, Ngọc Lan, Sales XNK..." maxlength="32" style="width:100%;padding:9px 11px;border:1px solid var(--sap-border-strong);border-radius:8px;font-size:13.5px;font-weight:600;">
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
                <button type="button" id="btnCancelUserNameModal" class="sap-btn">Đóng</button>
                <button type="button" id="btnSaveUserNameModal" class="sap-btn sap-btn-emphasized">Lưu tên hiển thị</button>
              </div>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
        document.getElementById('btnCloseUserNameModal').onclick = () => { modal.style.display = 'none'; };
        document.getElementById('btnCancelUserNameModal').onclick = () => { modal.style.display = 'none'; };
        const luuTen = () => {
          const val = document.getElementById('inpSapUserDisplayName')?.value.trim() || '';
          window.currentUserName = val;
          try { localStorage.setItem('argon_user_display_name', val); } catch (e) {}
          capNhatAvatarNguoiDungTrenShell();
          capNhatPresenceLenCloud(true);
          modal.style.display = 'none';
          hienToast(val ? `Đã đặt tên hiển thị: ${val}` : 'Đã đặt lại tên mặc định!');
        };
        document.getElementById('btnSaveUserNameModal').onclick = luuTen;
        document.getElementById('inpSapUserDisplayName').addEventListener('keydown', (e) => {
          if (e.key === 'Enter') luuTen();
        });
      }
      const inp = document.getElementById('inpSapUserDisplayName');
      if (inp) inp.value = window.currentUserName || '';
      modal.style.display = 'flex';
      setTimeout(() => inp?.focus(), 60);
    };

    window.batTatCheDoDongBoLive = function(forceState) {
      if (typeof forceState === 'boolean') {
        window.liveFollowModeEnabled = forceState;
      } else {
        window.liveFollowModeEnabled = !window.liveFollowModeEnabled;
      }
      try { localStorage.setItem('argon_live_sync_enabled', String(window.liveFollowModeEnabled)); } catch (e) {}
      const btn = document.getElementById('btnToggleLiveSyncMode');
      const lbl = document.getElementById('lblLiveSyncMode');
      if (btn) btn.classList.toggle('active', window.liveFollowModeEnabled);
      if (lbl) lbl.innerText = window.liveFollowModeEnabled ? 'Live Sync: BẬT' : 'Live Sync: TẮT';
      if (window.liveFollowModeEnabled) {
        window.anCanhBaoXungDotDon();
        const curMa = document.getElementById('inMa')?.value.trim();
        if (curMa && window.masterCache.orders?.[curMa]) {
          apDungDongBoLiveTuCloud(window.masterCache.orders[curMa], false);
        }
        hienToast('Đã bật Live Sync: Tự động nhảy chữ trực tiếp như Google Sheets!');
      } else {
        xoaHieuUngConTroDongNghiep();
        hienToast('Đã tạm dừng Live Sync tự động trên máy của bạn.');
      }
    };

    window.xemTrucTiepDonDangNhap = function(maDon) {
      if (!maDon) return;
      if (!window.liveFollowModeEnabled) window.batTatCheDoDongBoLive(true);
      if (window.masterCache.orders?.[maDon]) {
        window.taiDonTuApp(maDon, true);
        const sel = document.getElementById('savedOrdersSelect');
        if (sel) sel.value = maDon;
        hienToast(`Đang xem trực tiếp đơn [${maDon}] theo thời gian thực!`);
      } else {
        db.collection('DonHang').doc(maDon).get().then(doc => {
          if (doc.exists) {
            window.masterCache.orders[maDon] = doc.data();
            window.taiDonTuApp(maDon, true);
            hienToast(`Đang xem trực tiếp đơn [${maDon}] theo thời gian thực!`);
          } else {
            dangNapDuLieuDon = true;
            window.gioHang = [];
            if (document.getElementById('inMa')) document.getElementById('inMa').value = maDon;
            if (document.getElementById('inKhach')) document.getElementById('inKhach').value = '';
            sessionStorage.setItem('argon_active_ma_don', maDon);
            window.chuyenManHinhKapella('STUDIO');
            renderTable();
            updatePreview();
            dangNapDuLieuDon = false;
            dangKyLangNgheDonDangMoLive(maDon);
            capNhatPresenceLenCloud(true);
            hienToast(`Đang kết nối chờ luồng nhập trực tiếp đơn [${maDon}]...`);
          }
        }).catch(() => {});
      }
    };

    function xoaHieuUngConTroDongNghiep() {
      document.querySelectorAll('.sap-remote-editing-wrap').forEach(el => {
        el.classList.remove('sap-remote-editing-wrap');
        el.removeAttribute('data-peer-label');
      });
      document.querySelectorAll('.sap-remote-editing-input').forEach(el => {
        el.classList.remove('sap-remote-editing-input');
      });
    }

    function hienThiConTroDongNghiepTrenO(fieldId, peerLabel, peerColor) {
      xoaHieuUngConTroDongNghiep();
      if (!fieldId || !window.liveFollowModeEnabled) return;
      const target = document.getElementById(fieldId);
      if (!target || document.activeElement === target) return;

      const color = peerColor || '#059669';
      if (fieldId === 'a4Paper') {
        target.style.setProperty('--peer-color', color);
        return;
      }

      target.style.setProperty('--peer-color', color);
      target.classList.add('sap-remote-editing-input');
      const wrap = target.closest('.form-group') || target.parentElement;
      if (wrap) {
        wrap.style.setProperty('--peer-color', color);
        wrap.setAttribute('data-peer-label', `${peerLabel} đang nhập`);
        wrap.classList.add('sap-remote-editing-wrap');
      }

      clearTimeout(remoteCursorClearTimer);
      remoteCursorClearTimer = setTimeout(xoaHieuUngConTroDongNghiep, 9000);
    }

    function capNhatPresenceLenCloud(immediate = false) {
      const buildPresencePayload = () => ({
        sessionId: window.currentClientSessionId,
        userName: layTenHienThiCuaToi(),
        color: layMauCuaPhien(window.currentClientSessionId),
        activeOrderId: document.getElementById('inMa')?.value.trim() || '',
        activeFieldId: window.currentActiveFieldId || '',
        activeFieldLabel: window.currentActiveFieldLabel || '',
        mainTab: currentMainTab || 'STUDIO',
        lastSeenMs: Date.now(),
        updatedAt: new Date().toISOString()
      });

      const pushPresence = () => {
        const payload = buildPresencePayload();
        // Phát ngay qua BroadcastChannel cho các tab cùng máy
        try {
          if (liveBroadcastChannel) {
            liveBroadcastChannel.postMessage({ type: 'PRESENCE', payload });
          }
        } catch (e) {}

        if (typeof db === 'undefined') return;
        if (!presenceCollectionBlocked) {
          db.collection('DM_Presence').doc(window.currentClientSessionId).set(payload, { merge: true }).catch(() => {
            presenceCollectionBlocked = true;
            db.collection('DM_TyGia').doc('LIVE_PRESENCE_POOL').set({
              peers: { [window.currentClientSessionId]: payload }
            }, { merge: true }).catch(() => {});
          });
        } else {
          db.collection('DM_TyGia').doc('LIVE_PRESENCE_POOL').set({
            peers: { [window.currentClientSessionId]: payload }
          }, { merge: true }).catch(() => {});
        }
      };

      if (immediate) {
        clearTimeout(presenceDebounceTimer);
        pushPresence();
      } else {
        clearTimeout(presenceDebounceTimer);
        presenceDebounceTimer = setTimeout(pushPresence, 260);
      }
    }

    // Lắng nghe trực tiếp 1-1 vào đúng chứng từ đang mở trên màn hình (đảm bảo nhảy chữ 100% không độ trễ)
    function dangKyLangNgheDonDangMoLive(maDon) {
      const cleanMa = String(maDon || '').trim();
      if (!cleanMa || typeof db === 'undefined') return;
      if (activeSubscribedOrderId === cleanMa && activeOrderDocUnsubscribe) return;

      if (activeOrderDocUnsubscribe) {
        try { activeOrderDocUnsubscribe(); } catch (e) {}
        activeOrderDocUnsubscribe = null;
      }
      activeSubscribedOrderId = cleanMa;

      activeOrderDocUnsubscribe = db.collection('DonHang').doc(cleanMa).onSnapshot(docSnap => {
        if (!docSnap.exists) return;
        const d = docSnap.data() || {};
        window.masterCache.orders[cleanMa] = d;
        const curMa = document.getElementById('inMa')?.value.trim() || '';
        if (curMa !== cleanMa) return;

        const stamp = `${d.lastEditorSession || ''}_${d.updatedAt || ''}`;
        if (d.lastEditorSession && d.lastEditorSession !== window.currentClientSessionId && stamp !== window.lastAppliedLiveStamp) {
          window.lastAppliedLiveStamp = stamp;
          if (window.liveFollowModeEnabled) {
            requestAnimationFrame(() => apDungDongBoLiveTuCloud(d, true));
          } else if (window.conflictBannerDismissedFor !== stamp) {
            const peerLabel = dinhDangTenDongNghiep(d.lastEditorName, d.lastEditorSession);
            window.hienCanhBaoXungDotDon(cleanMa, peerLabel, d.updatedAt);
          }
        }
      }, err => console.warn("Live Doc Listener:", err));
    }

    function layDanhSachDongNghiepDangHoatDong() {
      const now = Date.now();
      const peersBySession = {};

      Object.values(window.livePeersMap || {}).forEach(p => {
        if (!p || !p.sessionId || p.sessionId === window.currentClientSessionId) return;
        const ts = p.lastSeenMs || (p.updatedAt ? new Date(p.updatedAt).getTime() : 0);
        if (now - ts <= 65000) {
          peersBySession[p.sessionId] = {
            sessionId: p.sessionId,
            displayName: dinhDangTenDongNghiep(p.userName, p.sessionId),
            color: p.color || layMauCuaPhien(p.sessionId),
            activeOrderId: p.activeOrderId || '',
            activeFieldId: p.activeFieldId || '',
            activeFieldLabel: p.activeFieldLabel || '',
            updatedMs: ts
          };
        }
      });

      Object.values(window.masterCache.orders || {}).forEach(o => {
        if (!o || !o.lastEditorSession || o.lastEditorSession === window.currentClientSessionId) return;
        const ts = o.updatedAt ? new Date(o.updatedAt).getTime() : 0;
        if (ts > 0 && (now - ts <= 45000) && !peersBySession[o.lastEditorSession]) {
          peersBySession[o.lastEditorSession] = {
            sessionId: o.lastEditorSession,
            displayName: dinhDangTenDongNghiep(o.lastEditorName, o.lastEditorSession),
            color: o.lastEditorColor || layMauCuaPhien(o.lastEditorSession),
            activeOrderId: o.maDon || '',
            activeFieldId: o.lastActiveField || '',
            activeFieldLabel: o.lastActiveFieldLabel || '',
            updatedMs: ts
          };
        }
      });

      return Object.values(peersBySession).sort((a, b) => b.updatedMs - a.updatedMs);
    }

    function renderGiaoDienCongTacLive() {
      const peers = layDanhSachDongNghiepDangHoatDong();
      const stackEl = document.getElementById('sapLivePresenceAvatars');
      const stripEl = document.getElementById('sapLiveActiveOrdersStrip');
      const myOrderId = document.getElementById('inMa')?.value.trim() || '';

      if (stackEl) {
        if (peers.length === 0) {
          stackEl.innerHTML = '';
        } else {
          stackEl.innerHTML = peers.slice(0, 4).map(p => {
            const initials = layChuCaiVietTatTen(p.displayName);
            const tip = p.activeOrderId
              ? `${p.displayName} đang mở đơn [${p.activeOrderId}]${p.activeFieldLabel ? ' • Ô: ' + p.activeFieldLabel : ''} (Bấm để xem trực tiếp)`
              : `${p.displayName} đang trực tuyến`;
            return `<button type="button" class="sap-peer-avatar" style="background:${escapeHtml(p.color)};" onclick="xemTrucTiepDonDangNhap('${escapeHtml(p.activeOrderId)}')" title="${escapeHtml(tip)}"><span class="peer-dot"></span><span>${escapeHtml(initials)}</span><span class="peer-name-full">${escapeHtml(p.activeOrderId || p.displayName)}</span></button>`;
          }).join('');
        }
      }

      if (stripEl) {
        const peersWithOrder = peers.filter(p => p.activeOrderId);
        if (peersWithOrder.length === 0) {
          stripEl.style.display = 'none';
          stripEl.innerHTML = '';
        } else {
          stripEl.style.display = 'flex';
          stripEl.innerHTML = peersWithOrder.slice(0, 3).map(p => {
            const isSameOrder = (p.activeOrderId === myOrderId);
            if (isSameOrder) {
              const fieldInfo = p.activeFieldLabel ? ` • đang nhập <b>${escapeHtml(p.activeFieldLabel)}</b>` : ' • đang xem cùng đơn này';
              return `<div class="sap-live-order-row">
                <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;">
                  <span class="sap-online-dot" style="background:${escapeHtml(p.color)};"></span>
                  <span><b>${escapeHtml(p.displayName)}</b>${fieldInfo}</span>
                </span>
                <span style="font-size:10.5px;font-weight:800;color:#047857;white-space:nowrap;">ĐANG XEM LIVE</span>
              </div>`;
            }
            const khName = window.masterCache.orders?.[p.activeOrderId]?.tenKhach || '';
            return `<div class="sap-live-order-row">
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;">
                <b style="color:${escapeHtml(p.color)};">${escapeHtml(p.displayName)}</b> đang soạn <b>[${escapeHtml(p.activeOrderId)}]</b>${khName && khName !== 'Khách hàng lẻ' ? ' — ' + escapeHtml(khName) : ''}
              </span>
              <button type="button" class="sap-btn sap-btn-emphasized" onclick="xemTrucTiepDonDangNhap('${escapeHtml(p.activeOrderId)}')" style="height:25px;padding:0 10px;font-size:11px;flex-shrink:0;">Xem trực tiếp</button>
            </div>`;
          }).join('');
        }
      }

      const sameOrderPeer = peers.find(p => p.activeOrderId === myOrderId && p.activeFieldId);
      if (sameOrderPeer && window.liveFollowModeEnabled) {
        hienThiConTroDongNghiepTrenO(sameOrderPeer.activeFieldId, sameOrderPeer.displayName, sameOrderPeer.color);
      }
    }

    function apDungDongBoLiveTuCloud(d, showCursor = true) {
      if (!d) return;
      dangNapDuLieuDon = true;
      try {
        const setIfNotFocused = (id, val) => {
          const el = document.getElementById(id);
          if (!el || val === undefined || val === null) return;
          if (document.activeElement === el) return;
          if (el.type === 'checkbox') {
            if (el.checked !== Boolean(val)) el.checked = Boolean(val);
          } else {
            const nextStr = String(val);
            if (el.value !== nextStr) el.value = nextStr;
          }
        };

        const rawKhach = (d.tenKhachRaw !== undefined) ? d.tenKhachRaw : (d.tenKhach === 'Khách hàng lẻ' ? '' : (d.tenKhach || ''));
        setIfNotFocused('chkIsPI', !!d.isPI);
        if (d.titleEN) setIfNotFocused('inTitleEN', d.titleEN);
        setIfNotFocused('inKhach', rawKhach);
        setIfNotFocused('inLienHe', d.lienHe ?? '');
        if (d.ngayLap) setIfNotFocused('inNgay', d.ngayLap);
        setIfNotFocused('inPreparedBy', d.preparedBy ?? '');
        setIfNotFocused('inValidUntil', d.validUntil ?? '');
        setIfNotFocused('inDiaDiemXK', d.diaDiemXK ?? '');
        setIfNotFocused('inBienSoXe', d.bienSoXe ?? '');
        setIfNotFocused('inDieuKhoan', d.dieuKhoan ?? '');
        setIfNotFocused('inNotesRieng', d.notesRieng ?? '');
        setIfNotFocused('inEnNote', d.enNote ?? '');
        setIfNotFocused('inPaymentTerm', d.paymentTerm ?? '');
        setIfNotFocused('inBankInfo', d.bankInfo ?? '');
        if (d.currency) {
          setIfNotFocused('inCurrency', d.currency);
          window.lastSelectedCurrency = d.currency;
        }
        if (d.volumeType) setIfNotFocused('inVolumeType', d.volumeType);
        setIfNotFocused('inEmailKhach', d.emailKhach ?? '');
        setIfNotFocused('inThongTinLienHeMail', d.thongTinLienHeMail ?? '');
        if (d.emailSubject !== undefined) setIfNotFocused('inEmailSubject', d.emailSubject);
        if (d.emailBody !== undefined) setIfNotFocused('inEmailBody', d.emailBody);

        if (typeof d.showTotal === 'boolean') setIfNotFocused('chkShowTotal', d.showTotal);
        if (typeof d.showWords === 'boolean') setIfNotFocused('chkShowWords', d.showWords);
        if (typeof d.showVolume === 'boolean') setIfNotFocused('chkShowVolume', d.showVolume);
        if (typeof d.showImage === 'boolean') setIfNotFocused('chkShowImage', d.showImage);
        const liveShowBank = (typeof d.showBankInfo === 'boolean') ? d.showBankInfo : Boolean(d.isPI && d.bankInfo);
        setIfNotFocused('chkShowBankInfo', liveShowBank);

        if (d.draftSp && dangSuaGioIndex === -1) {
          if (d.draftSp.maSP !== undefined) setIfNotFocused('inMaSPMoi', d.draftSp.maSP);
          if (d.draftSp.tenSP !== undefined) setIfNotFocused('inTenSP', d.draftSp.tenSP);
          if (d.draftSp.dvt !== undefined) setIfNotFocused('inDVT', d.draftSp.dvt);
          if (d.draftSp.sl !== undefined) setIfNotFocused('inSL', d.draftSp.sl);
          if (d.draftSp.soCont !== undefined) setIfNotFocused('inSoCont', d.draftSp.soCont);
          if (d.draftSp.gia !== undefined) setIfNotFocused('inGia', d.draftSp.gia);
          if (d.draftSp.vat !== undefined) setIfNotFocused('inVAT', d.draftSp.vat);
        }
        if (d.bomCosting && dangSuaGioIndex === -1) {
          const bomWrapEl = document.getElementById('sapBomCostingWrap');
          const isEditingInsideBom = bomWrapEl && bomWrapEl.contains(document.activeElement);
          if (!isEditingInsideBom && typeof window.khoiPhucDuLieuBomTuObject === 'function') {
            window.khoiPhucDuLieuBomTuObject(d.bomCosting, false);
          }
        }
        if (d.orderLogistics) {
          const ordWrapEl = document.getElementById('sapOrderLogisticsWrap');
          const isEditingInsideOrd = ordWrapEl && ordWrapEl.contains(document.activeElement);
          if (!isEditingInsideOrd && typeof window.khoiPhucDuLieuLogisticsDonTuObject === 'function') {
            window.khoiPhucDuLieuLogisticsDonTuObject(d.orderLogistics, false);
          }
        }

        if (d.pdfTheme) {
          setIfNotFocused('pdfThemeSelect', d.pdfTheme);
          const paper = document.getElementById('a4Paper');
          if (paper && paper.className !== 'a4-paper ' + d.pdfTheme) {
            paper.className = 'a4-paper ' + d.pdfTheme;
          }
        }
        if (d.docColor && /^#([0-9A-F]{3}){1,2}$/i.test(d.docColor)) {
          setIfNotFocused('liveColorPicker', d.docColor);
          setIfNotFocused('liveColorHex', d.docColor.toUpperCase());
          if (typeof window.capNhatBienMauPhuA4 === 'function') {
            window.capNhatBienMauPhuA4(d.docColor);
          } else {
            document.documentElement.style.setProperty('--doc-primary', d.docColor);
          }
        }

        if (typeof d.logoSize === 'number' && d.logoSize !== window.logoSizePx) {
          window.doiKichThuocLogo(d.logoSize, true);
        }
        if (typeof d.wmOpacity === 'number' && d.wmOpacity !== window.wmOpacityPercent) {
          window.wmOpacityPercent = d.wmOpacity;
          setIfNotFocused('wmOpacitySlider', d.wmOpacity);
          if (document.getElementById('wmOpacityLabel')) document.getElementById('wmOpacityLabel').innerText = d.wmOpacity + '%';
          if (window.rawWatermarkBase64) window.doiDoDamWatermark(d.wmOpacity);
        }
        if (d.logoMasterId !== undefined && d.logoMasterId !== window.selectedLogoMasterId) {
          const logoSel = document.getElementById('logoMasterSelect');
          if (logoSel) logoSel.value = d.logoMasterId || '';
          if (d.logoMasterId && window.masterCache.logo?.[d.logoMasterId]) {
            window.chonLogoTuMaster(true);
          } else if (!d.logoMasterId) {
            window.xoaLogo(true);
          }
        }
        if (d.wmMasterId !== undefined && d.wmMasterId !== window.selectedWmMasterId) {
          const wmSel = document.getElementById('wmMasterSelect');
          if (wmSel) wmSel.value = d.wmMasterId || '';
          if (d.wmMasterId && window.masterCache.watermark?.[d.wmMasterId]) {
            window.chonWatermarkTuMaster(true);
          } else if (!d.wmMasterId) {
            window.xoaWatermark(true);
          }
        }

        if (Array.isArray(d.gioHang) && dangSuaGioIndex === -1) {
          window.gioHang = JSON.parse(JSON.stringify(d.gioHang));
        }

        const targetMode = d.cheDo || 'BG_VN';
        const prevIsPI = Boolean(document.getElementById('chkIsPI')?.checked);
        setIfNotFocused('chkIsPI', !!d.isPI);
        const bankBoxEl = document.getElementById('divBankInfoInput');
        if (bankBoxEl) {
          bankBoxEl.style.display = (document.getElementById('chkShowBankInfo')?.checked) ? 'block' : 'none';
        }
        const volGrpEl = document.getElementById('colVolumeTypeGroup');
        if (volGrpEl) {
          const isVolOn = document.getElementById('chkShowVolume')?.checked ?? true;
          volGrpEl.style.opacity = isVolOn ? '1' : '0.45';
          if (document.getElementById('inVolumeType')) document.getElementById('inVolumeType').disabled = !isVolOn;
        }
        if (targetMode !== window.cheDoHienTai || Boolean(d.isPI) !== prevIsPI) {
          window.doiCheDo(targetMode);
        } else {
          renderTable();
          updatePreview();
        }

        // Giữ nguyên tiêu đề / nội dung Email tùy chỉnh sau khi updatePreview chạy
        if (d.emailSubject !== undefined) setIfNotFocused('inEmailSubject', d.emailSubject);
        if (d.emailBody !== undefined) setIfNotFocused('inEmailBody', d.emailBody);

        const paperEl = document.getElementById('a4Paper');
        if (d.a4CustomHtml && document.activeElement !== paperEl) {
          window.savedA4CustomHtml = d.a4CustomHtml;
          window.apDungDinhDangA4TuyChinh(d.a4CustomHtml);
        }

        if (showCursor && d.lastEditorSession && d.lastEditorSession !== window.currentClientSessionId) {
          const peerName = dinhDangTenDongNghiep(d.lastEditorName, d.lastEditorSession);
          if (d.lastActiveField) {
            hienThiConTroDongNghiepTrenO(d.lastActiveField, peerName, d.lastEditorColor);
          }
          const fieldSuffix = d.lastActiveFieldLabel ? ` (${d.lastActiveFieldLabel})` : '';
          capNhatTrangThaiNutAutoCloud(`Live từ ${peerName}${fieldSuffix}`, false);
        }
      } finally {
        dangNapDuLieuDon = false;
      }
    }

    let dangSuaSPId = null;
    let dangSuaKHId = null;
    let dangSuaBankId = null;
    let dangSuaLogoId = null;
    let dangSuaWmId = null;
    let dangSuaGioIndex = -1;
    let currentMainTab = 'STUDIO';
    let currentMobileSubTab = 'FORM';
    let autoSaveCloudTimer = null;
    let dangNapDuLieuDon = false;
    let duLieuDaThayDoiBoiNguoiDung = false;
    let realtimeListenersInitialized = false;

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    // Tự động chèn dòng www.golifresh.com ngay dưới địa chỉ công ty trên tờ A4
    function damBaoHienThiWebsiteCongTy() {
      const diaChiEl = document.getElementById('sysDiaChi');
      if (!diaChiEl) return;
      
      let webSpan = document.getElementById('sysWebsite');
      if (!webSpan) {
        webSpan = document.createElement('span');
        webSpan.id = 'sysWebsite';
        // Thêm thẻ <br> ở trước để chắc chắn xuống dòng đẹp mắt
        webSpan.innerHTML = `<br><span class="sys-website-line" style="font-weight:700; color:var(--doc-primary, #007a3d);">Website: www.golifresh.com</span>`;
        diaChiEl.insertAdjacentElement('afterend', webSpan);
      }
    }

    // =====================================================
    // KHỞI TẠO GIAO DIỆN TOAST & HỘP THOẠI XÁC NHẬN TRONG APP
    // =====================================================
    function khoiTaoGiaoDienThongBaoSAP() {
      if (!document.getElementById('sapCustomNotificationStyle')) {
        const st = document.createElement('style');
        st.id = 'sapCustomNotificationStyle';
        st.innerHTML = `
          #custom-toast {
            position: fixed !important;
            top: 58px !important;
            right: 20px !important;
            bottom: auto !important;
            left: auto !important;
            z-index: 999999 !important;
            background: #ffffff !important;
            color: #1d2d3e !important;
            border-left: 5px solid #256f3a !important;
            border-top: 1px solid #cbd5e1 !important;
            border-right: 1px solid #cbd5e1 !important;
            border-bottom: 1px solid #cbd5e1 !important;
            padding: 12px 18px !important;
            border-radius: 10px !important;
            font-size: 13px !important;
            font-weight: 700 !important;
            box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18) !important;
            display: flex !important;
            align-items: center !important;
            gap: 8px !important;
            opacity: 0 !important;
            visibility: hidden !important;
            transform: translateY(-12px) !important;
            transition: all 0.22s ease !important;
            pointer-events: none !important;
            max-width: 92vw !important;
          }
          #custom-toast.show {
            opacity: 1 !important;
            visibility: visible !important;
            transform: translateY(0) !important;
          }
          #sapConfirmModalOverlay {
            display: none;
            position: fixed;
            inset: 0;
            background: rgba(15, 23, 42, 0.55);
            backdrop-filter: blur(2px);
            z-index: 999998;
            align-items: center;
            justify-content: center;
            padding: 16px;
          }
          .sap-confirm-box {
            background: #ffffff;
            width: 100%;
            max-width: 380px;
            border-radius: 14px;
            border: 1px solid #d9d9d9;
            box-shadow: 0 20px 35px rgba(15, 23, 42, 0.25);
            overflow: hidden;
            animation: sapPopIn 0.16s ease-out;
          }
          @keyframes sapPopIn {
            from { transform: scale(0.94); opacity: 0; }
            to { transform: scale(1); opacity: 1; }
          }
        `;
        document.head.appendChild(st);
      }

      if (!document.getElementById('sapConfirmModalOverlay')) {
        const modal = document.createElement('div');
        modal.id = 'sapConfirmModalOverlay';
        modal.innerHTML = `
          <div class="sap-confirm-box">
            <div style="padding:14px 18px; background:#fff8f1; border-bottom:1px solid #fed7aa; display:flex; align-items:center; gap:8px; font-weight:800; font-size:14px; color:#c2410c;">
              <span>⚠️ Xác nhận thao tác</span>
            </div>
            <div id="sapConfirmMessage" style="padding:18px; font-size:13.5px; color:#1d2d3e; line-height:1.5; font-weight:600;"></div>
            <div style="padding:10px 16px 14px 16px; background:#f8fafc; border-top:1px solid #e2e8f0; display:flex; justify-content:flex-end; gap:8px;">
              <button type="button" id="btnSapConfirmCancel" class="sap-btn" style="background:#ffffff !important; color:#475569 !important; border:1px solid #cbd5e1 !important; padding:6px 16px !important;">Hủy</button>
              <button type="button" id="btnSapConfirmOk" class="sap-btn sap-btn-reject" style="background:#aa0808 !important; color:#ffffff !important; border:1px solid #aa0808 !important; padding:6px 18px !important;">Đồng ý xóa</button>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
      }
    }

    window.hienToast = function(msg) {
      khoiTaoGiaoDienThongBaoSAP();
      let toast = document.getElementById('custom-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'custom-toast';
        document.body.appendChild(toast);
      }
      const isWarn = String(msg).includes('⚠️') || String(msg).includes('❌') || String(msg).includes('🗑️');
      toast.style.setProperty('border-left-color', isWarn ? '#e76500' : '#256f3a', 'important');
      toast.innerHTML = `<span>${escapeHtml(msg)}</span>`;
      toast.classList.add('show');
      clearTimeout(window._toastTimer);
      window._toastTimer = setTimeout(() => {
        toast.classList.remove('show');
      }, 2800);
    };

    window.alert = function(msg) {
      window.hienToast(msg);
    };

    window.hienHopThoaiXacNhan = function(message, onConfirm) {
      khoiTaoGiaoDienThongBaoSAP();
      const overlay = document.getElementById('sapConfirmModalOverlay');
      const msgEl = document.getElementById('sapConfirmMessage');
      const btnOk = document.getElementById('btnSapConfirmOk');
      const btnCancel = document.getElementById('btnSapConfirmCancel');
      if (!overlay || !msgEl || !btnOk || !btnCancel) return;

      msgEl.innerText = message;
      overlay.style.display = 'flex';

      btnCancel.onclick = function() {
        overlay.style.display = 'none';
      };
      btnOk.onclick = function() {
        overlay.style.display = 'none';
        if (typeof onConfirm === 'function') onConfirm();
      };
    };

    // =====================================================
    // 0. ĐIỀU KHIỂN MENU SIDEBAR & TRỢ LÝ JOULE AI
    // =====================================================
    window.batTatMenuTraiSAP = function() {
      const side = document.getElementById('sapSideNav');
      const backdrop = document.getElementById('sapMobileBackdrop');
      if (!side) return;
      side.classList.toggle('collapsed');
      const isOpen = !side.classList.contains('collapsed');
      if (backdrop && window.innerWidth <= 1024) {
        backdrop.classList.toggle('show', isOpen);
      } else if (backdrop) {
        backdrop.classList.remove('show');
      }
      setTimeout(() => {
        if (typeof window.tuDongZoomA4TrenMobile === 'function') window.tuDongZoomA4TrenMobile();
      }, 240);
    };

    window.batTatJouleCopilot = function(forceState) {
      const drawer = document.getElementById('sapJouleDrawer');
      const btnToggle = document.getElementById('btnJouleShellToggle');
      if (!drawer) return;
      if (typeof forceState === 'boolean') {
        drawer.classList.toggle('open', forceState);
      } else {
        drawer.classList.toggle('open');
      }
      if (btnToggle) {
        btnToggle.classList.toggle('active', drawer.classList.contains('open'));
      }
      setTimeout(() => {
        if (typeof window.tuDongZoomA4TrenMobile === 'function') window.tuDongZoomA4TrenMobile();
      }, 100);
    };

    // =====================================================
    // TỰ ĐỘNG LƯU BẢNG BÁO GIÁ LÊN CLOUD (CHỐNG XUNG ĐỘT ĐA NGƯỜI DÙNG)
    // =====================================================
    function taoMaDonNgauNhienKhongTrung() {
      const nam = new Date().getFullYear();
      const phutGiay = String(new Date().getMinutes()).padStart(2, '0') + String(new Date().getSeconds()).padStart(2, '0');
      const rand = Math.floor(10 + Math.random() * 89);
      return `QUO-${nam}-${phutGiay}${rand}`;
    }

    function thuThapDuLieuDonHangHienTai() {
      const maDon = document.getElementById('inMa')?.value.trim() || 'QUO-2026-001';
      const rawKhachVal = document.getElementById('inKhach')?.value ?? '';
      return {
        maDon: maDon,
        cheDo: window.cheDoHienTai || 'BG_VN',
        isPI: document.getElementById('chkIsPI')?.checked ?? false,
        titleEN: document.getElementById('inTitleEN')?.value || 'COCONUT QUOTATION',
        tenKhach: rawKhachVal.trim() || 'Khách hàng lẻ',
        tenKhachRaw: rawKhachVal,
        lienHe: document.getElementById('inLienHe')?.value ?? '',
        ngayLap: document.getElementById('inNgay')?.value.trim() || new Date().toLocaleDateString('vi-VN'),
        preparedBy: document.getElementById('inPreparedBy')?.value ?? '',
        validUntil: document.getElementById('inValidUntil')?.value ?? '',
        diaDiemXK: document.getElementById('inDiaDiemXK')?.value ?? '',
        bienSoXe: document.getElementById('inBienSoXe')?.value ?? '',
        dieuKhoan: document.getElementById('inDieuKhoan')?.value || '',
        notesRieng: document.getElementById('inNotesRieng')?.value || '',
        enNote: document.getElementById('inEnNote')?.value || '',
        paymentTerm: document.getElementById('inPaymentTerm')?.value || '',
        bankInfo: document.getElementById('inBankInfo')?.value || '',
        currency: document.getElementById('inCurrency')?.value || 'USD',
        volumeType: document.getElementById('inVolumeType')?.value || '(CTNS/40RF)',
        emailKhach: document.getElementById('inEmailKhach')?.value ?? '',
        thongTinLienHeMail: document.getElementById('inThongTinLienHeMail')?.value ?? '',
        emailSubject: document.getElementById('inEmailSubject')?.value || '',
        emailBody: document.getElementById('inEmailBody')?.value || '',
        pdfTheme: document.getElementById('pdfThemeSelect')?.value || 'theme-executive',
        docColor: document.getElementById('liveColorPicker')?.value || '#007a3d',
        showTotal: document.getElementById('chkShowTotal')?.checked ?? true,
        showWords: document.getElementById('chkShowWords')?.checked ?? true,
        showVolume: document.getElementById('chkShowVolume')?.checked ?? true,
        showImage: document.getElementById('chkShowImage')?.checked ?? true,
        showBankInfo: document.getElementById('chkShowBankInfo')?.checked ?? false,
        draftSp: {
          maSP: document.getElementById('inMaSPMoi')?.value ?? '',
          tenSP: document.getElementById('inTenSP')?.value ?? '',
          dvt: document.getElementById('inDVT')?.value ?? 'CTN',
          sl: document.getElementById('inSL')?.value ?? '1',
          soCont: document.getElementById('inSoCont')?.value ?? '1',
          gia: document.getElementById('inGia')?.value ?? '0',
          vat: document.getElementById('inVAT')?.value ?? '8'
        },
        bomCosting: (typeof window.thuThapDuLieuBomHienTai === 'function') ? window.thuThapDuLieuBomHienTai() : null,
        orderLogistics: (typeof window.thuThapDuLieuLogisticsDonHienTai === 'function') ? window.thuThapDuLieuLogisticsDonHienTai() : null,
        draftGiaAppliedOrderCostCur: Number(window.draftGiaAppliedOrderCostCur) || 0,
        logoMasterId: window.selectedLogoMasterId || '',
        logoSize: Number(window.logoSizePx) || 100,
        wmMasterId: window.selectedWmMasterId || '',
        wmOpacity: window.wmOpacityPercent || 20,
        a4CustomHtml: window.thuThapDinhDangA4TuyChinh(),
        gioHang: window.gioHang || [],
        lastEditorSession: window.currentClientSessionId,
        lastEditorName: layTenHienThiCuaToi(),
        lastEditorColor: layMauCuaPhien(window.currentClientSessionId),
        lastActiveField: window.currentActiveFieldId || '',
        lastActiveFieldLabel: window.currentActiveFieldLabel || '',
        updatedAt: new Date().toISOString()
      };
    }

    function capNhatTrangThaiNutAutoCloud(text, isSaving = false) {
      const btnAuto = document.getElementById('btnAutoCloudStatus') || document.querySelector('.sap-pill-bar button[onclick*="luuDon"]');
      if (btnAuto) {
        const ico = isSaving
          ? taoSapSvgIcon(SAP_PATHS.refresh, 'currentColor', '13.5px')
          : taoSapSvgIcon(SAP_PATHS.cloudCheck, 'currentColor', '14px');
        btnAuto.innerHTML = `${ico} <span>${escapeHtml(text)}</span>`;
      }
      const bc = document.getElementById('sapShellBreadcrumb');
      const maVal = document.getElementById('inMa')?.value || 'QUO-2026-001';
      if (bc) {
        bc.innerHTML = `<span class="sap-online-dot"></span><span>Đa người dùng (Realtime) — Chứng từ: <b style="color:var(--sap-brand);">${escapeHtml(maVal)}</b> • ${escapeHtml(text)}</span>`;
      }
    }

    window.tuDongLuuLenCloud = function(customDelayMs) {
      if (dangNapDuLieuDon || !window.autoSaveCloudEnabled || !duLieuDaThayDoiBoiNguoiDung) return;

      const khachRaw = document.getElementById('inKhach')?.value.trim() || '';
      const lienHeRaw = document.getElementById('inLienHe')?.value.trim() || '';
      const dkRaw = document.getElementById('inDieuKhoan')?.value.trim() || '';
      const notesRaw = document.getElementById('inNotesRieng')?.value.trim() || '';
      const tenSpRaw = document.getElementById('inTenSP')?.value.trim() || '';
      const emailRaw = document.getElementById('inEmailKhach')?.value.trim() || '';
      const maCurrent = document.getElementById('inMa')?.value.trim() || '';
      const alreadyOnCloud = Boolean(maCurrent && window.masterCache.orders?.[maCurrent]);
      const coDuLieu = alreadyOnCloud || khachRaw || lienHeRaw || dkRaw || notesRaw || tenSpRaw || emailRaw || (window.gioHang && window.gioHang.length > 0);
      if (!coDuLieu) return;

      const delay = typeof customDelayMs === 'number' ? customDelayMs : 350;
      dangKyLangNgheDonDangMoLive(maCurrent);

      // Phát siêu tốc (<80ms) sang các tab trên cùng máy để xem Live mượt tức thì
      clearTimeout(localLiveTimer);
      localLiveTimer = setTimeout(() => {
        try {
          if (liveBroadcastChannel && !dangNapDuLieuDon) {
            const snapLocal = thuThapDuLieuDonHangHienTai();
            liveBroadcastChannel.postMessage({ type: 'ORDER_LIVE', maDon: snapLocal.maDon, data: snapLocal });
          }
        } catch (e) {}
      }, 70);

      clearTimeout(autoSaveCloudTimer);
      capNhatTrangThaiNutAutoCloud('Đang đồng bộ Live...', true);

      autoSaveCloudTimer = setTimeout(async () => {
        try {
          const orderData = thuThapDuLieuDonHangHienTai();
          sessionStorage.setItem('argon_active_ma_don', orderData.maDon);
          dangKyLangNgheDonDangMoLive(orderData.maDon);
          await db.collection("DonHang").doc(orderData.maDon).set(orderData, { merge: true });
          window.masterCache.orders[orderData.maDon] = orderData;

          const timeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          capNhatTrangThaiNutAutoCloud(`Đã lưu Live (${timeStr})`, false);
        } catch (err) {
          console.warn("Lỗi tự động lưu Cloud:", err);
          capNhatTrangThaiNutAutoCloud('Chờ đồng bộ Cloud', false);
        }
      }, delay);
    };

    window.luuDonNháp = async function() {
      duLieuDaThayDoiBoiNguoiDung = true;
      await window.luuVaoAppSheet();
    };

    // Theo dõi ô đang nhập & kích hoạt đồng bộ Live ~0.4s kiểu Google Sheets
    const NON_SYNC_SELECT_IDS = new Set(['savedOrdersSelect', 'khSelect', 'spSelect', 'bankSelect', 'logoMasterSelect', 'wmMasterSelect', 'bomMasterNlSelect', 'ordCostMasterSelect', 'inMailAppSelect', 'zoomSelectBox', 'pdfPageFitSelect', 'selContShipment']);

    document.addEventListener('focusin', (e) => {
      const t = e.target;
      if (!t || dangNapDuLieuDon) return;
      const id = t.id || (t.closest && t.closest('#a4Paper') ? 'a4Paper' : '');
      if (id && FIELD_LABELS_VI[id]) {
        window.currentActiveFieldId = id;
        window.currentActiveFieldLabel = FIELD_LABELS_VI[id];
        capNhatPresenceLenCloud(false);
      }
    });

    document.addEventListener('input', (e) => {
      const t = e.target;
      if (!t || dangNapDuLieuDon) return;
      if (t.closest('#panelLeftForm') || t.closest('.preview-toolbar')) {
        if (NON_SYNC_SELECT_IDS.has(t.id)) return;
        if (t.id && FIELD_LABELS_VI[t.id]) {
          window.currentActiveFieldId = t.id;
          window.currentActiveFieldLabel = FIELD_LABELS_VI[t.id];
        }
        duLieuDaThayDoiBoiNguoiDung = true;
        window.tuDongLuuLenCloud(t.id === 'inMa' ? 1300 : 420);
        capNhatPresenceLenCloud(false);
      }
    });

    document.addEventListener('change', (e) => {
      const t = e.target;
      if (!t || dangNapDuLieuDon) return;
      if ((t.closest('#panelLeftForm') || t.closest('.preview-toolbar')) && !NON_SYNC_SELECT_IDS.has(t.id) && t.type !== 'file') {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.tuDongLuuLenCloud(420);
      }
    });

    document.addEventListener('click', (e) => {
      const btnMode = e.target && e.target.closest && e.target.closest('.mode-btn, #sideModeVN, #sideModeEN, #sideModeXK');
      if (btnMode && !dangNapDuLieuDon) {
        const curMa = document.getElementById('inMa')?.value.trim();
        if (curMa && window.masterCache.orders?.[curMa]) {
          duLieuDaThayDoiBoiNguoiDung = true;
          window.tuDongLuuLenCloud(420);
        }
      }
    });

    // =====================================================
    // BỘ NÃO TRỢ LÝ JOULE AI PRO — TỰ ĐỘNG HÓA BÁO GIÁ & XNK
    // =====================================================
    function jouleAppendMsg(html, isUser = false) {
      const chat = document.getElementById('jouleChatBody');
      if (!chat) return;
      const d = document.createElement('div');
      d.className = 'joule-msg';
      if (isUser) {
        d.style.background = '#ece3ff';
        d.style.borderColor = '#cbb6ff';
        d.style.fontWeight = '700';
      }
      d.innerHTML = html;
      chat.appendChild(d);
      chat.scrollTop = chat.scrollHeight;
    }

    window.xoaLichSuChatJoule = function() {
      const chat = document.getElementById('jouleChatBody');
      if (!chat) return;
      const msgs = chat.querySelectorAll('.joule-msg');
      msgs.forEach((m, idx) => { if (idx > 0) m.remove(); });
    };

    window.jouleQuyDoiTienTeGioHang = function(direction) {
      const parts = String(direction || '').split('_TO_');
      if (parts.length !== 2) return;
      window.quyDoiTienTeDonHang(parts[0], parts[1], true);
    };

    window.jouleCongCuocVaoDonGia = function() {
      const freight = parseFloat(document.getElementById('jouleFreightCost')?.value) || 0;
      const ctnPerCont = parseFloat(document.getElementById('jouleCtnPerCont')?.value) || 1000;
      if (freight <= 0 || ctnPerCont <= 0) {
        jouleAppendMsg("⚠️ Vui lòng nhập số tiền Cước tàu ($) và Số thùng/Cont hợp lệ!");
        return;
      }
      duLieuDaThayDoiBoiNguoiDung = true;
      const addPerCtn = Number((freight / ctnPerCont).toFixed(2));
      if (window.gioHang.length > 0) {
        window.gioHang.forEach(item => {
          item.gia = Number((Number(item.gia) + addPerCtn).toFixed(2));
        });
        renderTable();
        updatePreview();
        jouleAppendMsg(`🚢 <b>Đã cộng phân bổ cước biển:</b><br>• Cước tàu: <b>$${freight.toLocaleString()}/cont</b> (${ctnPerCont} CTN)<br>• Tăng thêm: <b>+$${addPerCtn}/CTN</b> vào tất cả sản phẩm trong bảng A4.`);
      } else {
        const curGia = parseFloat(document.getElementById('inGia')?.value) || 0;
        if (document.getElementById('inGia')) document.getElementById('inGia').value = (curGia + addPerCtn).toFixed(2);
        jouleAppendMsg(`🚢 Cước phân bổ mỗi thùng là <b>+$${addPerCtn}/CTN</b> (Đã cộng sẵn vào ô Đơn giá).`);
      }
    };

    window.jouleThucThiLenh = function(cmd) {
      duLieuDaThayDoiBoiNguoiDung = true;
      const dkEl = document.getElementById('inDieuKhoan');
      const bodyEl = document.getElementById('inEmailBody');
      const subEl = document.getElementById('inEmailSubject');
      const khach = document.getElementById('inKhach')?.value.trim() || 'Valued Partner';
      const ma = document.getElementById('inMa')?.value.trim() || 'QUO-2026-001';

      if (cmd === 'INSERT_RATE_NOTE') {
        const r = window.currentExchangeRates || {};
        const bankInfo = DANH_SACH_NGAN_HANG_VN?.[window.currentBankCode] || { shortName: 'Vietcombank', name: 'Vietcombank (VCB)' };
        const rateTypeMap = { sell: 'Bán ra', transfer: 'Mua CK', buy: 'Mua CK', cash: 'Mua TM' };
        const rateColName = rateTypeMap[window.currentRateType] || 'Bán ra';
        const fmtRate = (v) => (typeof dinhDangSoTyGiaVN === 'function') ? dinhDangSoTyGiaVN(v) : Math.round(v || 0).toLocaleString('vi-VN');
        const dateStr = new Date().toLocaleDateString('vi-VN');
        const noteLine = (window.cheDoHienTai === 'BG_CN')
          ? `Reference Exchange Rate (${bankInfo.shortName} - ${rateColName} - ${dateStr}): 1 USD = ${fmtRate(r.USD)} VND | 1 CNY = ${fmtRate(r.CNY)} VND.\n参考汇率（越南${bankInfo.shortName}银行 - ${dateStr}）：1 USD = ${fmtRate(r.USD)} VND | 1 CNY = ${fmtRate(r.CNY)} VND。`
          : `Tỷ giá tham chiếu (${bankInfo.shortName} - ${rateColName} - ${dateStr}): 1 USD = ${fmtRate(r.USD)} VNĐ | 1 CNY = ${fmtRate(r.CNY)} VNĐ.`;
        if (dkEl) {
          dkEl.value = dkEl.value ? (dkEl.value + '\n' + noteLine) : noteLine;
          updatePreview();
        }
        jouleAppendMsg(`📌 Đã chèn dòng tỷ giá thực tế của <b>${bankInfo.shortName} (${rateColName})</b> vào mục Điều khoản trên tờ A4!`);
      } else if (cmd === 'CLAUSE_50_50') {
        const isCN = (window.cheDoHienTai === 'BG_CN');
        const isEN = (window.cheDoHienTai === 'BG_EN');
        const clause = isCN
          ? `Quality & Loss Allocation: In the event of damaged goods upon arrival verified by joint inspection, Party A and Party B agree to share the loss equally on a 50/50 basis.\n货损分担条款：如到港后经双方联合检验确认存在货损，甲乙双方本着互利合作精神按 50/50 比例共同分担损失。`
          : (isEN
            ? `Quality & Loss Allocation: In the event of damaged goods upon arrival verified by joint inspection, Party A and Party B agree to share the loss equally on a 50/50 basis in a spirit of mutual cooperation.`
            : `Điều khoản rủi ro & Hư hỏng hàng hóa: Trường hợp phát sinh hàng hư hỏng thực tế khi giao nhận, Bên A và Bên B cùng chia nhau 50/50 trên tinh thần chia sẻ hợp tác.`);
        if (dkEl) {
          dkEl.value = dkEl.value ? (dkEl.value + '\n' + clause) : clause;
          updatePreview();
        }
        jouleAppendMsg("🤝 Đã chèn điều khoản <b>Chia sẻ tổn thất hư hỏng 50/50</b> vào chứng từ A4!");
      } else if (cmd === 'CLAUSE_PHYTO') {
        const clause = (window.cheDoHienTai === 'BG_CN')
          ? `Export Documents Provided: Commercial Invoice, Packing List, Bill of Lading (B/L), Certificate of Origin (C/O), and Phytosanitary Certificate.\n提供出口单据：商业发票、装箱单、提单 (B/L)、原产地证 (C/O Form E) 及越南官方植物检疫证书。`
          : `Export Documents Provided: Commercial Invoice, Packing List, Bill of Lading (B/L), Certificate of Origin (C/O), and Phytosanitary Certificate issued by Vietnamese competent authorities.`;
        if (dkEl) {
          dkEl.value = dkEl.value ? (dkEl.value + '\n' + clause) : clause;
          updatePreview();
        }
        jouleAppendMsg("🌿 Đã bổ sung bộ chứng từ xuất khẩu chuẩn (<b>Invoice, Packing List, B/L, C/O, Phytosanitary</b>) vào tờ A4!");
      } else if (cmd === 'MAIL_FOLLOW_UP') {
        if (subEl) subEl.value = `[GOODS LINK JSC] Follow-up on Official Quotation — Ref: ${ma}`;
        if (bodyEl) {
          bodyEl.value = `Dear ${khach},\n\nI hope this email finds you well.\n\nWe are following up on our Official Quotation (Ref No: ${ma}) sent earlier regarding our agricultural export products.\n\nSince fresh raw material prices and reefers space fluctuate weekly, please let us know your feedback or target volume so we can lock in the best rate and priority shipment schedule for your esteemed company.\n\nLooking forward to hearing from you soon.\n\nBest regards,\nGOODS LINK JOINT STOCK COMPANY\nWebsite: www.golifresh.com`;
        }
        jouleAppendMsg("📧 Đã soạn xong mẫu <b>Email Follow-up chốt đơn</b> bằng tiếng Anh thương mại vào mục số 4!");
      } else if (cmd === 'MAIL_REMIND_DEPOSIT') {
        if (subEl) subEl.value = `[GOODS LINK JSC] Kind Reminder: T/T Deposit for Order ${ma}`;
        if (bodyEl) {
          bodyEl.value = `Dear ${khach},\n\nThank you very much for confirming Order Ref: ${ma}.\n\nTo enable us to secure raw materials from our farms and book the reefer container on schedule, please kindly arrange the T/T deposit as agreed in the Proforma Invoice and send us the bank swift copy.\n\nAs soon as we receive the remittance slip, we will immediately proceed with packing and phytosanitary inspection.\n\nBest regards,\nGOODS LINK JOINT STOCK COMPANY\nWebsite: www.golifresh.com`;
        }
        jouleAppendMsg("💰 Đã soạn xong mẫu <b>Email nhắc khách chuyển khoản cọc T/T & xin điện Swift</b> vào mục số 4!");
      } else if (cmd === 'AUDIT_ORDER') {
        const issues = [];
        if (!document.getElementById('inKhach')?.value.trim()) issues.push("Chưa nhập <b>Tên khách hàng / Đối tác</b>.");
        if (window.gioHang.length === 0) issues.push("Giỏ hàng đang <b>trống (0 sản phẩm)</b>.");
        window.gioHang.forEach((it, idx) => {
          if (!it.gia || it.gia <= 0) issues.push(`Dòng #${idx + 1} (<b>${escapeHtml(it.tenSP.split('\n')[0])}</b>) đang có <b>Đơn giá = 0</b>.`);
          if (!it.anh && document.getElementById('chkShowImage')?.checked) issues.push(`Dòng #${idx + 1} đang bật cột Ảnh nhưng <b>chưa tải ảnh SP</b>.`);
        });
        if (((window.cheDoHienTai === 'BG_EN' || window.cheDoHienTai === 'BG_CN') && document.getElementById('chkIsPI')?.checked || document.getElementById('chkShowBankInfo')?.checked) && !document.getElementById('inBankInfo')?.value.trim()) {
          issues.push("Đang bật hiển thị <b>Thông tin Ngân hàng / PI</b> nhưng chưa chọn hoặc nhập <b>Tài khoản Ngân hàng</b>.");
        }
        if (!document.getElementById('inEmailKhach')?.value.trim()) issues.push("Chưa điền <b>Email khách hàng</b> ở Mục 4.");

        if (issues.length === 0) {
          jouleAppendMsg("✅ <b>Kiểm toán hoàn tất:</b> Chứng từ đã đầy đủ 100% thông tin khách hàng, đơn giá, điều khoản và sẵn sàng xuất PDF / Gửi Mail!");
        } else {
          jouleAppendMsg(`⚠️ <b>Phát hiện ${issues.length} điểm cần lưu ý trước khi xuất PDF:</b><br>• ` + issues.join('<br>• '));
        }
      }
    };

    window.guiTinNhanJoule = async function() {
      const inp = document.getElementById('jouleInputText');
      const txt = inp?.value.trim();
      if (!txt) return;
      inp.value = '';
      jouleAppendMsg('🧑‍💼 ' + escapeHtml(txt), true);

      const lower = txt.toLowerCase();

      const addMatch = txt.match(/(?:thêm|add|báo giá)\s+(\d+(?:[.,]\d+)?)\s*(ctn|thùng|kg|tấn|cont)?\s+(.+?)\s+(?:giá|price|@)\s*(\d+(?:[.,]\d+)?)/i);
      if (addMatch) {
        duLieuDaThayDoiBoiNguoiDung = true;
        const sl = parseFloat(addMatch[1].replace(',', '.')) || 1;
        const dvt = (addMatch[2] || 'CTN').toUpperCase();
        const tenSP = addMatch[3].trim().toUpperCase();
        const gia = parseFloat(addMatch[4].replace(',', '.')) || 0;

        window.gioHang.push({
          id: Date.now(),
          maSP: 'SP0' + (window.gioHang.length + 1),
          tenSP: tenSP,
          dvt: dvt,
          sl: sl,
          gia: gia,
          vat: '8',
          anh: ''
        });
        renderTable();
        updatePreview();
        jouleAppendMsg(`✅ Đã tự động bóc tách & thêm vào bảng A4:<br>• Sản phẩm: <b>${escapeHtml(tenSP)}</b><br>• Số lượng: <b>${sl} ${dvt}</b> — Đơn giá: <b>${gia.toLocaleString()}</b>`);
        return;
      }

      if (lower.startsWith('khách ') || lower.includes('cnf ') || lower.includes('fob ') || lower.includes('cif ')) {
        duLieuDaThayDoiBoiNguoiDung = true;
        const khMatch = txt.match(/khách\s+([^,]+)/i);
        if (khMatch && document.getElementById('inKhach')) {
          document.getElementById('inKhach').value = khMatch[1].trim();
        }
        const incoMatch = txt.match(/\b(EXW|FOB|CNF|CFR|CIF|DDP)\s+([A-Za-z\s]+)/i);
        if (incoMatch && document.getElementById('inDieuKhoan')) {
          const termStr = `The above rates are ${incoMatch[1].toUpperCase()} ${incoMatch[2].trim().toUpperCase()}.`;
          document.getElementById('inDieuKhoan').value = termStr;
          if (typeof window.dongBoPortVaoNoteGiaCuoc === 'function') window.dongBoPortVaoNoteGiaCuoc(false);
          window.doiCheDo(window.cheDoHienTai === 'BG_CN' ? 'BG_CN' : 'BG_EN');
        }
        updatePreview();
        jouleAppendMsg("✅ Đã tự động điền thông tin <b>Khách hàng & Điều khoản cảng giao hàng</b> lên tờ A4!");
        return;
      }

      const foundSP = Object.values(window.masterCache.sp || {}).filter(s =>
        s.tenSP.toLowerCase().includes(lower) || s.maSP.toLowerCase().includes(lower)
      );
      if (foundSP.length > 0 && lower.length >= 2) {
        let html = `🔎 Tìm thấy <b>${foundSP.length} sản phẩm</b> trong Database khớp với "${escapeHtml(txt)}":<br>`;
        foundSP.slice(0, 3).forEach(s => {
          html += `<button class="joule-chip" style="margin-top:4px;" onclick="document.getElementById('spSelect').value='${escapeHtml(s.docId)}';chonSPDatabase();themVaoGio();">+ Đưa [${escapeHtml(s.maSP)}] ${escapeHtml(s.tenSP)} (${s.gia.toLocaleString()}) vào đơn</button><br>`;
        });
        jouleAppendMsg(html);
        return;
      }

      const apiKey = localStorage.getItem('argon_gemini_api_key');
      if (apiKey) {
        try {
          jouleAppendMsg("⏳ <i>Joule đang phân tích...</i>");
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{
                parts: [{
                  text: `Bạn là trợ lý xuất nhập khẩu nông sản của Công ty Cổ phần Goods Link (Việt Nam - www.golifresh.com). Trả lời ngắn gọn, súc tích, thực tế cho câu hỏi: ${txt}`
                }]
              }]
            })
          });
          const data = await res.json();
          const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (reply) {
            jouleAppendMsg(reply.replace(/\n/g, '<br>'));
            return;
          }
        } catch (e) {}
      }

      window.jouleThucThiLenh('AUDIT_ORDER');
    };

    window.caiDatGeminiKeyJoule = function() {
      let modal = document.getElementById('sapGeminiKeyModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'sapGeminiKeyModal';
        modal.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(15,23,42,0.5);backdrop-filter:blur(2px);z-index:999997;align-items:center;justify-content:center;padding:16px;';
        modal.innerHTML = `
          <div style="background:#ffffff;width:100%;max-width:400px;border-radius:14px;border:1px solid var(--sap-border);box-shadow:var(--sap-shadow-modal);overflow:hidden;">
            <div style="padding:14px 18px;background:var(--sap-joule-bg);border-bottom:1px solid var(--sap-joule-border);font-weight:800;font-size:14px;color:var(--sap-joule);display:flex;justify-content:space-between;align-items:center;">
              <span>Cấu hình Gemini AI Key cho Joule</span>
              <button type="button" id="btnCloseGeminiKeyModal" style="border:none;background:transparent;font-size:18px;cursor:pointer;color:var(--sap-text-secondary);">✕</button>
            </div>
            <div style="padding:16px 18px;">
              <label style="font-size:12px;font-weight:700;color:var(--sap-text-secondary);display:block;margin-bottom:6px;">Nhập Google Gemini API Key (tùy chọn) để Joule hỗ trợ dịch thuật, HS Code &amp; hỏi đáp XNK tự do:</label>
              <input type="password" id="inpSapGeminiKey" placeholder="AIzaSy..." style="width:100%;padding:8px 11px;border:1px solid var(--sap-border-strong);border-radius:8px;font-size:13px;">
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
                <button type="button" id="btnCancelGeminiKeyModal" class="sap-btn">Hủy</button>
                <button type="button" id="btnSaveGeminiKeyModal" class="sap-btn sap-btn-emphasized">Lưu khóa AI</button>
              </div>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
        document.getElementById('btnCloseGeminiKeyModal').onclick = () => { modal.style.display = 'none'; };
        document.getElementById('btnCancelGeminiKeyModal').onclick = () => { modal.style.display = 'none'; };
        document.getElementById('btnSaveGeminiKeyModal').onclick = () => {
          const val = document.getElementById('inpSapGeminiKey')?.value.trim() || '';
          localStorage.setItem('argon_gemini_api_key', val);
          modal.style.display = 'none';
          hienToast(val ? "Đã lưu khóa Gemini AI cho trợ lý Joule!" : "Đã xóa khóa Gemini AI!");
        };
      }
      const inp = document.getElementById('inpSapGeminiKey');
      if (inp) inp.value = localStorage.getItem('argon_gemini_api_key') || '';
      modal.style.display = 'flex';
      setTimeout(() => inp?.focus(), 60);
    };

    window.copyTextToClipboard = async function(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (e) {}
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try {
        document.execCommand('copy');
        document.body.removeChild(ta);
        return true;
      } catch (err) {
        document.body.removeChild(ta);
        return false;
      }
    };

    // =====================================================
    // 1. XỬ LÝ ẢNH NÉN TỐI ƯU BĂNG THÔNG CHO ĐA NGƯỜI DÙNG
    // =====================================================
    function docFileAnhSangBase64(file, maxWidth, keepPng, callback) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
          const canvas = document.createElement('canvas');
          let w = img.width;
          let h = img.height;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const mime = (keepPng || file.type === 'image/png') ? 'image/png' : 'image/jpeg';
          callback(canvas.toDataURL(mime, 0.86));
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    }

    function taoWatermarkTachNenTrang(srcDataUrl, opacityPercent, callback) {
      if (!srcDataUrl) return;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function() {
        const canvas = document.createElement('canvas');
        let w = img.width || 500;
        let h = img.height || 500;
        const maxW = 650;
        if (w > maxW) {
          h = Math.round((h * maxW) / w);
          w = maxW;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        const targetAlpha = Math.round(255 * (opacityPercent / 100));

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];

          if (a < 10 || (r > 238 && g > 238 && b > 238)) {
            data[i + 3] = 0;
          } else {
            data[i + 3] = targetAlpha;
          }
        }

        ctx.putImageData(imgData, 0, 0);
        callback(canvas.toDataURL('image/png'));
      };
      img.src = srcDataUrl;
    }

    // Nén ảnh thông minh dưới ngưỡng 750KB để lưu ổn định lên Firestore Master Data
    function docFileAnhMasterAnToan(file, maxWidth, keepPng, callback) {
      docFileAnhSangBase64(file, maxWidth, keepPng, function(dataUrl) {
        if (dataUrl.length <= 750000) {
          callback(dataUrl);
          return;
        }
        // Tự động thu nhỏ thêm nếu ảnh PNG quá nặng so với giới hạn 1MB của Firestore
        const img = new Image();
        img.onload = function() {
          const canvas = document.createElement('canvas');
          const ratio = Math.min(0.68, 400 / (img.width || 400));
          canvas.width = Math.max(120, Math.round(img.width * ratio));
          canvas.height = Math.max(120, Math.round(img.height * ratio));
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          let out = canvas.toDataURL('image/png');
          if (out.length > 780000) {
            out = canvas.toDataURL('image/jpeg', 0.82);
          }
          callback(out);
        };
        img.src = dataUrl;
      });
    }

    window.locDanhMucMaster = function(tab = 'ALL') {
      const coreSec = document.getElementById('masterCoreSection');
      const matSec = document.getElementById('masterMaterialSection');
      const logSec = document.getElementById('masterLogisticsSection');
      const brandSec = document.getElementById('masterBrandImagesSection');
      ['btnMasterTabAll', 'btnMasterTabCore', 'btnMasterTabMaterial', 'btnMasterTabLogistics', 'btnMasterTabBrand'].forEach(id => {
        document.getElementById(id)?.classList.remove('active');
      });
      if (tab === 'CORE') {
        if (coreSec) coreSec.style.display = 'block';
        if (matSec) matSec.style.display = 'none';
        if (logSec) logSec.style.display = 'none';
        if (brandSec) brandSec.style.display = 'none';
        document.getElementById('btnMasterTabCore')?.classList.add('active');
      } else if (tab === 'MATERIAL') {
        if (coreSec) coreSec.style.display = 'none';
        if (matSec) { matSec.style.display = 'block'; matSec.style.borderTop = 'none'; matSec.style.paddingTop = '4px'; }
        if (logSec) logSec.style.display = 'none';
        if (brandSec) brandSec.style.display = 'none';
        document.getElementById('btnMasterTabMaterial')?.classList.add('active');
      } else if (tab === 'LOGISTICS') {
        if (coreSec) coreSec.style.display = 'none';
        if (matSec) matSec.style.display = 'none';
        if (logSec) { logSec.style.display = 'block'; logSec.style.borderTop = 'none'; logSec.style.paddingTop = '4px'; }
        if (brandSec) brandSec.style.display = 'none';
        document.getElementById('btnMasterTabLogistics')?.classList.add('active');
      } else if (tab === 'BRAND') {
        if (coreSec) coreSec.style.display = 'none';
        if (matSec) matSec.style.display = 'none';
        if (logSec) logSec.style.display = 'none';
        if (brandSec) { brandSec.style.display = 'block'; brandSec.style.borderTop = 'none'; brandSec.style.paddingTop = '4px'; }
        document.getElementById('btnMasterTabBrand')?.classList.add('active');
      } else {
        if (coreSec) coreSec.style.display = 'block';
        if (matSec) { matSec.style.display = 'block'; matSec.style.borderTop = '1px solid var(--sap-border)'; matSec.style.paddingTop = '22px'; }
        if (logSec) { logSec.style.display = 'block'; logSec.style.borderTop = '1px solid var(--sap-border)'; logSec.style.paddingTop = '22px'; }
        if (brandSec) { brandSec.style.display = 'block'; brandSec.style.borderTop = '1px solid var(--sap-border)'; brandSec.style.paddingTop = '22px'; }
        document.getElementById('btnMasterTabAll')?.classList.add('active');
      }
    };

    window.moQuanLyNguyenLieuMaster = function() {
      window.chuyenManHinhKapella('MASTER');
      window.locDanhMucMaster('MATERIAL');
      const masterEl = document.getElementById('manHinhQuanLyMaster');
      if (masterEl) masterEl.scrollTop = 0;
      setTimeout(() => {
        document.getElementById('btnMasterTabMaterial')?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        if (window.innerWidth > 768) {
          document.getElementById('qtTenNL')?.focus();
        }
      }, 100);
    };

    window.moQuanLyChiPhiChungMaster = function() {
      window.chuyenManHinhKapella('MASTER');
      window.locDanhMucMaster('LOGISTICS');
      const masterEl = document.getElementById('manHinhQuanLyMaster');
      if (masterEl) masterEl.scrollTop = 0;
      setTimeout(() => {
        document.getElementById('btnMasterTabLogistics')?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        if (window.innerWidth > 768) {
          document.getElementById('qtTenCP')?.focus();
        }
      }, 100);
    };

    window.locBangMasterNoiBo = function(tableId, keyword = '') {
      const rows = document.querySelectorAll(`#${tableId} tbody tr`);
      const kw = String(keyword || '').trim().toLowerCase();
      rows.forEach(tr => {
        if (!kw || tr.querySelector('td[colspan]')) {
          tr.style.display = '';
          return;
        }
        const txt = (tr.innerText || '').toLowerCase();
        tr.style.display = txt.includes(kw) ? '' : 'none';
      });
    };

    window.moQuanLyAnhMaster = function() {
      window.chuyenManHinhKapella('MASTER');
      window.locDanhMucMaster('ALL');
      setTimeout(() => {
        document.getElementById('masterBrandImagesSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    };

    window.loadLogo = function(input) {
      const file = input?.files?.[0];
      if (!file) return;
      docFileAnhMasterAnToan(file, 550, true, function(dataUrl) {
        window.selectedLogoMasterId = '';
        const sel = document.getElementById('logoMasterSelect');
        if (sel) sel.value = '';
        apDungLogo(dataUrl, file.name + ' (Ảnh tạm)');
        try {
          localStorage.removeItem('argon_selected_logo_id');
          localStorage.setItem('argon_saved_logo', dataUrl);
          localStorage.setItem('argon_saved_logo_name', file.name + ' (Ảnh tạm)');
        } catch (e) {}
        hienToast("✅ Đã áp dụng Logo tạm từ máy!");
      });
    };

    function capNhatKichThuocDomLogo(sizePx) {
      const clamped = Math.max(48, Math.min(220, Math.round(Number(sizePx) || 100)));
      window.logoSizePx = clamped;
      document.documentElement.style.setProperty('--logo-size', clamped + 'px');

      const slider = document.getElementById('logoSizeSlider');
      if (slider && document.activeElement !== slider) slider.value = String(clamped);
      else if (slider && slider.value !== String(clamped)) slider.value = String(clamped);

      const lbl = document.getElementById('logoSizeLabel');
      if (lbl) lbl.innerText = clamped + 'px';
      const badge = document.getElementById('a4LogoSizeBadge');
      if (badge) badge.innerText = clamped + 'px';

      const logoEl = document.getElementById('sysLogo');
      if (logoEl && logoEl.src && logoEl.style.display !== 'none') {
        if (logoEl.naturalWidth > 0 && logoEl.naturalHeight > 0) {
          const maxW = 380;
          const scale = Math.min(maxW / logoEl.naturalWidth, clamped / logoEl.naturalHeight);
          const finalW = Math.max(1, Math.round(logoEl.naturalWidth * scale));
          const finalH = Math.max(1, Math.round(logoEl.naturalHeight * scale));
          logoEl.style.setProperty('width', finalW + 'px', 'important');
          logoEl.style.setProperty('height', finalH + 'px', 'important');
        } else {
          logoEl.style.removeProperty('width');
          logoEl.style.setProperty('height', clamped + 'px', 'important');
        }
      }
    }

    window.doiKichThuocLogo = function(val, silent = false) {
      const clamped = Math.max(48, Math.min(220, Math.round(Number(val) || 100)));
      capNhatKichThuocDomLogo(clamped);
      try { localStorage.setItem('argon_logo_size_px', String(clamped)); } catch (e) {}
      if (window.innerWidth <= 768 && typeof window.tuDongZoomA4TrenMobile === 'function') {
        window.tuDongZoomA4TrenMobile();
      }
      if (!silent && !dangNapDuLieuDon) {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.tuDongLuuLenCloud(380);
      }
    };

    function kichHoatKeoThaKichThuocLogoA4() {
      const wrap = document.getElementById('a4LogoWrap');
      if (!wrap || wrap.dataset.resizeBound === '1') return;
      wrap.dataset.resizeBound = '1';

      wrap.addEventListener('click', (e) => {
        if (!wrap.classList.contains('has-logo')) return;
        e.stopPropagation();
        wrap.classList.add('is-selected');
      });

      document.addEventListener('click', (e) => {
        if (!wrap.contains(e.target)) {
          wrap.classList.remove('is-selected');
        }
      });

      const handles = wrap.querySelectorAll('.a4-logo-handle');
      handles.forEach(handle => {
        handle.addEventListener('pointerdown', (e) => {
          const logoEl = document.getElementById('sysLogo');
          if (!logoEl || logoEl.style.display === 'none') return;
          e.preventDefault();
          e.stopPropagation();
          try { handle.setPointerCapture(e.pointerId); } catch (err) {}

          const paper = document.getElementById('a4Paper');
          const zoom = (paper ? (paper.getBoundingClientRect().width / 794) : 1) || 1;
          const startX = e.clientX;
          const startY = e.clientY;
          const startSize = Number(window.logoSizePx) || logoEl.offsetHeight || 100;
          const dir = handle.getAttribute('data-dir') || 'se';
          const natRatio = (logoEl.naturalWidth > 0 && logoEl.naturalHeight > 0)
            ? (logoEl.naturalWidth / logoEl.naturalHeight)
            : 1.35;

          wrap.classList.add('is-resizing', 'is-selected');

          const onMove = (ev) => {
            ev.preventDefault();
            const dx = (ev.clientX - startX) / zoom;
            const dy = (ev.clientY - startY) / zoom;
            const hFromX = (dir === 'sw' ? -dx : dx) / natRatio;
            const deltaH = Math.abs(hFromX) >= Math.abs(dy) ? hFromX : dy;
            const nextSize = Math.max(48, Math.min(220, Math.round(startSize + deltaH)));
            capNhatKichThuocDomLogo(nextSize);
          };

          const onUp = (ev) => {
            handle.removeEventListener('pointermove', onMove);
            handle.removeEventListener('pointerup', onUp);
            handle.removeEventListener('pointercancel', onUp);
            try { handle.releasePointerCapture(ev.pointerId); } catch (err) {}
            wrap.classList.remove('is-resizing');
            try { localStorage.setItem('argon_logo_size_px', String(window.logoSizePx || 100)); } catch (err) {}
            if (window.innerWidth <= 768 && typeof window.tuDongZoomA4TrenMobile === 'function') {
              window.tuDongZoomA4TrenMobile();
            }
            if (!dangNapDuLieuDon) {
              duLieuDaThayDoiBoiNguoiDung = true;
              window.tuDongLuuLenCloud(350);
            }
          };

          handle.addEventListener('pointermove', onMove);
          handle.addEventListener('pointerup', onUp);
          handle.addEventListener('pointercancel', onUp);
        });
      });
    }

    function apDungLogo(dataUrl, labelName = '') {
      const logoEl = document.getElementById('sysLogo');
      const logoWrap = document.getElementById('a4LogoWrap');
      const btnXoa = document.getElementById('btnXoaLogo');
      const wrap = document.getElementById('studioLogoPreviewWrap');
      const prevImg = document.getElementById('studioLogoPreviewImg');
      const prevName = document.getElementById('studioLogoPreviewName');
      if (!logoEl) return;

      kichHoatKeoThaKichThuocLogoA4();

      if (dataUrl) {
        logoEl.onload = function() {
          capNhatKichThuocDomLogo(window.logoSizePx || 100);
        };
        logoEl.src = dataUrl;
        logoEl.style.setProperty('display', 'block', 'important');
        if (logoWrap) logoWrap.classList.add('has-logo');
        capNhatKichThuocDomLogo(window.logoSizePx || 100);
        if (btnXoa) btnXoa.style.display = 'inline-block';
        if (wrap && prevImg) {
          prevImg.src = dataUrl;
          if (prevName) prevName.innerText = labelName || 'Logo đang áp dụng';
          wrap.style.display = 'flex';
        }
      } else {
        logoEl.onload = null;
        logoEl.src = '';
        logoEl.style.setProperty('display', 'none', 'important');
        logoEl.style.removeProperty('width');
        logoEl.style.removeProperty('height');
        if (logoWrap) logoWrap.classList.remove('has-logo', 'is-selected', 'is-resizing');
        if (btnXoa) btnXoa.style.display = 'none';
        if (wrap) wrap.style.display = 'none';
      }
    }

    window.chonLogoTuMaster = function(silent = false) {
      const sel = document.getElementById('logoMasterSelect');
      const docId = sel ? sel.value : '';
      if (!docId) {
        window.xoaLogo(silent);
        return;
      }
      const item = window.masterCache.logo?.[docId];
      if (!item || !item.anhBase64) return;

      duLieuDaThayDoiBoiNguoiDung = true;
      window.selectedLogoMasterId = docId;
      apDungLogo(item.anhBase64, item.tenAnh);
      try {
        localStorage.setItem('argon_selected_logo_id', docId);
        localStorage.setItem('argon_saved_logo', item.anhBase64);
        localStorage.setItem('argon_saved_logo_name', item.tenAnh || '');
      } catch (e) {}
      if (!silent) {
        hienToast(`🏢 Đã chọn Logo: ${item.tenAnh}`);
        window.tuDongLuuLenCloud();
      }
    };

    window.xoaLogo = function(silent = false) {
      window.selectedLogoMasterId = '';
      apDungLogo('');
      if (document.getElementById('logoMasterSelect')) document.getElementById('logoMasterSelect').value = '';
      if (document.getElementById('inLogoFile')) document.getElementById('inLogoFile').value = '';
      try {
        localStorage.removeItem('argon_selected_logo_id');
        localStorage.removeItem('argon_saved_logo');
        localStorage.removeItem('argon_saved_logo_name');
      } catch (e) {}
      if (!silent) {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.tuDongLuuLenCloud();
        hienToast("🗑️ Đã gỡ Logo khỏi tờ báo giá!");
      }
    };

    window.loadWatermark = function(input) {
      const file = input?.files?.[0];
      if (!file) return;
      docFileAnhMasterAnToan(file, 650, true, function(rawDataUrl) {
        window.selectedWmMasterId = '';
        const sel = document.getElementById('wmMasterSelect');
        if (sel) sel.value = '';
        window.rawWatermarkBase64 = rawDataUrl;
        const pct = parseInt(document.getElementById('wmOpacitySlider')?.value || '20', 10);
        window.wmOpacityPercent = pct;
        try {
          localStorage.removeItem('argon_selected_wm_id');
          localStorage.setItem('argon_raw_wm', rawDataUrl);
          localStorage.setItem('argon_saved_wm_name', file.name + ' (Ảnh tạm)');
        } catch (e) {}

        taoWatermarkTachNenTrang(rawDataUrl, pct, function(processedPng) {
          apDungWatermark(processedPng, file.name + ' (Ảnh tạm)', rawDataUrl);
          try { localStorage.setItem('argon_saved_wm', processedPng); } catch (e) {}
          hienToast("✅ Đã chèn Watermark tạm từ máy!");
        });
      });
    };

    window.chonWatermarkTuMaster = function(silent = false) {
      const sel = document.getElementById('wmMasterSelect');
      const docId = sel ? sel.value : '';
      if (!docId) {
        window.xoaWatermark(silent);
        return;
      }
      const item = window.masterCache.watermark?.[docId];
      if (!item || !item.anhBase64) return;

      duLieuDaThayDoiBoiNguoiDung = true;
      window.selectedWmMasterId = docId;
      window.rawWatermarkBase64 = item.anhBase64;
      const pct = parseInt(document.getElementById('wmOpacitySlider')?.value || window.wmOpacityPercent || '20', 10);
      window.wmOpacityPercent = pct;

      try {
        localStorage.setItem('argon_selected_wm_id', docId);
        localStorage.setItem('argon_raw_wm', item.anhBase64);
        localStorage.setItem('argon_saved_wm_name', item.tenAnh || '');
      } catch (e) {}

      taoWatermarkTachNenTrang(item.anhBase64, pct, function(processedPng) {
        apDungWatermark(processedPng, item.tenAnh, item.anhBase64);
        try { localStorage.setItem('argon_saved_wm', processedPng); } catch (e) {}
      });

      if (!silent) {
        hienToast(`💧 Đã chọn Watermark: ${item.tenAnh}`);
        window.tuDongLuuLenCloud();
      }
    };

    window.doiDoDamWatermark = function(val) {
      const pct = parseInt(val || '20', 10);
      window.wmOpacityPercent = pct;
      const lbl = document.getElementById('wmOpacityLabel');
      if (lbl) lbl.innerText = pct + '%';
      try { localStorage.setItem('argon_wm_opacity', String(pct)); } catch (e) {}

      // Chỉ xử lý từ ảnh Watermark riêng biệt (tuyệt đối không lấy nhầm Logo)
      const rawSrc = window.rawWatermarkBase64 || localStorage.getItem('argon_raw_wm');
      if (rawSrc) {
        const curName = (window.selectedWmMasterId && window.masterCache.watermark?.[window.selectedWmMasterId]?.tenAnh)
          || localStorage.getItem('argon_saved_wm_name') || 'Watermark đang áp dụng';
        taoWatermarkTachNenTrang(rawSrc, pct, function(processedPng) {
          apDungWatermark(processedPng, curName, rawSrc);
          try { localStorage.setItem('argon_saved_wm', processedPng); } catch (e) {}
        });
      }
    };

    function apDungWatermark(dataUrl, labelName = '', thumbSrc = '') {
      const wmEl = document.getElementById('watermarkImg');
      const btnXoa = document.getElementById('btnXoaWm');
      const wrap = document.getElementById('studioWmPreviewWrap');
      const prevImg = document.getElementById('studioWmPreviewImg');
      const prevName = document.getElementById('studioWmPreviewName');
      if (!wmEl) return;

      if (dataUrl) {
        window.processedWatermarkBase64 = dataUrl;
        wmEl.src = dataUrl;
        wmEl.style.setProperty('display', 'block', 'important');
        wmEl.style.setProperty('opacity', '1', 'important');
        if (btnXoa) btnXoa.style.display = 'inline-block';
        if (wrap && prevImg) {
          prevImg.src = thumbSrc || dataUrl;
          if (prevName) prevName.innerText = labelName || 'Watermark đang áp dụng';
          wrap.style.display = 'flex';
        }
      } else {
        window.processedWatermarkBase64 = '';
        wmEl.src = '';
        wmEl.style.setProperty('display', 'none', 'important');
        if (btnXoa) btnXoa.style.display = 'none';
        if (wrap) wrap.style.display = 'none';
      }
    }

    window.xoaWatermark = function(silent = false) {
      window.selectedWmMasterId = '';
      window.rawWatermarkBase64 = '';
      apDungWatermark('');
      if (document.getElementById('wmMasterSelect')) document.getElementById('wmMasterSelect').value = '';
      if (document.getElementById('inWmFile')) document.getElementById('inWmFile').value = '';
      try {
        localStorage.removeItem('argon_selected_wm_id');
        localStorage.removeItem('argon_raw_wm');
        localStorage.removeItem('argon_saved_wm');
        localStorage.removeItem('argon_saved_wm_name');
      } catch (e) {}
      if (!silent) {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.tuDongLuuLenCloud();
        hienToast("🗑️ Đã gỡ Watermark khỏi tờ báo giá!");
      }
    };

    window.loadSpImage = function(input) {
      const file = input?.files?.[0];
      if (!file) return;
      docFileAnhSangBase64(file, 550, false, function(dataUrl) {
        window.currentSpImageBase64 = dataUrl;
        const preview = document.getElementById('spPreviewLeft');
        const btnClear = document.getElementById('btnClearSpImg');
        if (preview) {
          preview.src = dataUrl;
          preview.style.display = 'inline-block';
        }
        if (btnClear) btnClear.style.display = 'inline-block';

        if (dangSuaGioIndex >= 0 && window.gioHang[dangSuaGioIndex]) {
          duLieuDaThayDoiBoiNguoiDung = true;
          window.gioHang[dangSuaGioIndex].anh = dataUrl;
          renderTable();
          hienToast("📸 Đã cập nhật ảnh vào dòng #" + (dangSuaGioIndex + 1));
        } else if (window.gioHang.length > 0 && !document.getElementById('inTenSP')?.value.trim()) {
          duLieuDaThayDoiBoiNguoiDung = true;
          const lastIdx = window.gioHang.length - 1;
          window.gioHang[lastIdx].anh = dataUrl;
          renderTable();
          hienToast("📸 Đã gắn ảnh vào sản phẩm vừa thêm!");
        } else {
          hienToast("📸 Đã nạp ảnh SP! Bấm '+ Thêm Sản Phẩm Vào Đơn'.");
        }
      });
    };

    window.xoaAnhSpTam = function() {
      window.currentSpImageBase64 = '';
      const preview = document.getElementById('spPreviewLeft');
      const btnClear = document.getElementById('btnClearSpImg');
      if (preview) { preview.src = ''; preview.style.display = 'none'; }
      if (btnClear) btnClear.style.display = 'none';
      if (document.getElementById('inSpFile')) document.getElementById('inSpFile').value = '';
    };

    window.loadMasterSpImage = function(input) {
      const file = input?.files?.[0];
      if (!file) return;
      docFileAnhSangBase64(file, 550, false, function(dataUrl) {
        window.currentMasterSpImageBase64 = dataUrl;
        const img = document.getElementById('qtPreviewSP');
        if (img) { img.src = dataUrl; img.style.display = 'block'; }
      });
    };

    // =====================================================
    // 2. ĐIỀU HƯỚNG MÀN HÌNH
    // =====================================================
    const THEME_PRESET_COLORS = {
      'theme-executive': '#007a3d',
      'theme-dark-banner': '#007a3d',
      'theme-split-pro': '#007a3d',
      'theme-luxury-grid': '#0f5132',
      'theme-minimal': '#007a3d',
      'theme-classic': '#007a3d',
      'theme-canva-mono': '#111111',
      'theme-canva-blush': '#6e3431',
      'theme-canva-ivory': '#7c4a27',
      'theme-canva-sage': '#1e6b4b',
      'theme-canva-navy-gold': '#16355d',
      'theme-canva-geometric': '#0b5cab',
      'theme-canva-bento': '#0f766e'
    };
    const KNOWN_PRESET_HEX = new Set(Object.values(THEME_PRESET_COLORS).map(c => c.toLowerCase()));

    function chuanHoaHex6(rawHex, fallback = '#007a3d') {
      let h = String(rawHex || '').trim();
      if (!h.startsWith('#')) h = '#' + h;
      if (/^#[0-9a-fA-F]{3}$/.test(h)) {
        h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
      }
      return /^#[0-9a-fA-F]{6}$/.test(h) ? h.toLowerCase() : fallback;
    }

    function phaMauHex(r1, g1, b1, r2, g2, b2, ratio1) {
      const w1 = Math.max(0, Math.min(1, ratio1));
      const w2 = 1 - w1;
      const r = Math.round(r1 * w1 + r2 * w2);
      const g = Math.round(g1 * w1 + g2 * w2);
      const b = Math.round(b1 * w1 + b2 * w2);
      return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
    }

    // Tính sẵn dải biến màu phụ dạng #RRGGBB thuần túy để html2canvas xuất PDF 100% không lỗi parser
    window.capNhatBienMauPhuA4 = function(hexColor) {
      const hex = chuanHoaHex6(hexColor, '#007a3d');
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      const root = document.documentElement;
      root.style.setProperty('--doc-primary', hex);
      root.style.setProperty('--doc-primary-soft', phaMauHex(r, g, b, 255, 255, 255, 0.07));
      root.style.setProperty('--doc-primary-12', phaMauHex(r, g, b, 255, 255, 255, 0.13));
      root.style.setProperty('--doc-primary-border', phaMauHex(r, g, b, 255, 255, 255, 0.28));
      root.style.setProperty('--doc-primary-dark', phaMauHex(r, g, b, 15, 23, 42, 0.74));
      root.style.setProperty('--doc-paper-tint', phaMauHex(r, g, b, 252, 252, 251, 0.075));
      root.style.setProperty('--doc-paper-blush', phaMauHex(r, g, b, 253, 246, 244, 0.085));
      try { localStorage.setItem('argon_pdf_color', hex); } catch (e) {}
    };

    window.doiGiaoDienPDF = function(themeClass, applyPresetColor = false) {
      const paper = document.getElementById('a4Paper');
      if (paper && themeClass) {
        paper.className = 'a4-paper ' + themeClass;
        try { localStorage.setItem('argon_pdf_theme', themeClass); } catch (e) {}

        if (applyPresetColor && THEME_PRESET_COLORS[themeClass]) {
          const picker = document.getElementById('liveColorPicker');
          const hexTxt = document.getElementById('liveColorHex');
          const nextHex = THEME_PRESET_COLORS[themeClass];
          if (picker) picker.value = nextHex;
          if (hexTxt) hexTxt.value = nextHex.toUpperCase();
          window.capNhatBienMauPhuA4(nextHex);
        } else {
          const curHex = chuanHoaHex6(document.getElementById('liveColorPicker')?.value || '#007a3d');
          window.capNhatBienMauPhuA4(curHex);
        }

        if (window.innerWidth <= 768 && typeof window.tuDongZoomA4TrenMobile === 'function') {
          setTimeout(window.tuDongZoomA4TrenMobile, 40);
        }
        if (!dangNapDuLieuDon && duLieuDaThayDoiBoiNguoiDung) {
          window.tuDongLuuLenCloud(420);
        }
      }
    };

    window.doiTyLeZoom = function(scaleVal) {
      const wrapper = document.getElementById('a4Wrapper');
      if (!wrapper) return;
      if (window.innerWidth <= 768) {
        window.tuDongZoomA4TrenMobile();
        return;
      }
      const num = parseFloat(scaleVal) || 1;
      wrapper.style.transform = `scale(${num.toFixed(4)})`;
      wrapper.style.transformOrigin = 'top center';
    };

    window.tuDongZoomA4TrenMobile = function() {
      const wrapper = document.getElementById('a4Wrapper');
      const paper = document.getElementById('a4Paper');
      const rightPanel = document.getElementById('panelRightScroll');
      if (!wrapper || !paper) return;

      if (window.innerWidth <= 768) {
        wrapper.style.transform = 'none';
        const availWidth = Math.max(280, window.innerWidth - 16);
        const scale = availWidth / 794;
        paper.style.transform = `scale(${scale.toFixed(4)})`;
        paper.style.transformOrigin = 'top left';

        const actualHeight = Math.max(1123, paper.scrollHeight);
        wrapper.style.width = `${availWidth}px`;
        wrapper.style.height = `${Math.ceil(actualHeight * scale) + 20}px`;
      } else {
        paper.style.transform = 'none';
        wrapper.style.width = '';
        wrapper.style.height = '';

        const zoomSelect = document.getElementById('zoomSelectBox');
        const userZoom = parseFloat(zoomSelect ? zoomSelect.value : '1') || 1;
        const availDesktopWidth = rightPanel ? (rightPanel.clientWidth - 44) : 820;
        const autoFitScale = availDesktopWidth < 794 ? Math.max(0.62, availDesktopWidth / 794) : 1;
        const finalScale = Math.min(userZoom, autoFitScale);

        wrapper.style.transform = `scale(${finalScale.toFixed(4)})`;
        wrapper.style.transformOrigin = 'top center';
      }
    };

    window.chuyenTabMobile = function(subTab) {
      currentMobileSubTab = subTab;
      const panelLeft = document.querySelector('#viewStudio .panel-left');
      const panelRight = document.querySelector('#viewStudio .panel-right');
      const btnForm = document.getElementById('mobBtnForm');
      const btnPreview = document.getElementById('mobBtnPreview');

      if (!panelLeft || !panelRight) return;
      if (window.innerWidth > 768) {
        panelLeft.style.display = '';
        panelRight.style.display = '';
        window.tuDongZoomA4TrenMobile();
        return;
      }

      if (subTab === 'PREVIEW') {
        panelLeft.style.display = 'none';
        panelRight.style.display = 'flex';
        btnForm?.classList.remove('active');
        btnPreview?.classList.add('active');
        setTimeout(window.tuDongZoomA4TrenMobile, 50);
      } else {
        panelLeft.style.display = 'flex';
        panelRight.style.display = 'none';
        btnForm?.classList.add('active');
        btnPreview?.classList.remove('active');
      }
    };

    window.addEventListener('resize', () => {
      if (currentMainTab === 'STUDIO') window.chuyenTabMobile(currentMobileSubTab);
    });

    window.chuyenManHinhKapella = function(tab) {
      currentMainTab = tab;
      const dashScreen = document.getElementById('viewDashboard');
      const studioScreen = document.getElementById('viewStudio');
      const masterScreen = document.getElementById('manHinhQuanLyMaster');
      const mobNav = document.getElementById('mobileBottomNav');
      const subMenuStudio = document.getElementById('subMenuStudio');
      const iconChevronStudio = document.getElementById('iconChevronStudio');

      [dashScreen, studioScreen, masterScreen].forEach(s => { if (s) s.style.setProperty('display', 'none', 'important'); });
      ['tabBtnDash', 'tabBtnStudio', 'tabBtnMaster', 'segBtnDash', 'segBtnStudio', 'segBtnMaster'].forEach(id => {
        document.getElementById(id)?.classList.remove('active');
      });

      if (subMenuStudio) {
        if (tab === 'STUDIO') {
          subMenuStudio.classList.add('open');
          if (iconChevronStudio) iconChevronStudio.className = 'mdi mdi-chevron-down';
        } else {
          subMenuStudio.classList.remove('open');
          if (iconChevronStudio) iconChevronStudio.className = 'mdi mdi-chevron-right';
        }
      }

      if (tab === 'DASH' && dashScreen) {
        dashScreen.style.setProperty('display', 'block', 'important');
        document.getElementById('tabBtnDash')?.classList.add('active');
        document.getElementById('segBtnDash')?.classList.add('active');
        if (mobNav) mobNav.style.setProperty('display', 'none', 'important');
        renderKapellaDashboard();
      } else if (tab === 'STUDIO' && studioScreen) {
        studioScreen.style.setProperty('display', 'flex', 'important');
        document.getElementById('tabBtnStudio')?.classList.add('active');
        document.getElementById('segBtnStudio')?.classList.add('active');
        if (mobNav) mobNav.style.display = '';
        window.chuyenTabMobile(currentMobileSubTab);
      } else if (tab === 'MASTER' && masterScreen) {
        masterScreen.style.setProperty('display', 'block', 'important');
        document.getElementById('tabBtnMaster')?.classList.add('active');
        document.getElementById('segBtnMaster')?.classList.add('active');
        if (mobNav) mobNav.style.setProperty('display', 'none', 'important');
      }

      if (window.innerWidth <= 1024) {
        document.getElementById('sapSideNav')?.classList.add('collapsed');
        document.getElementById('sapMobileBackdrop')?.classList.remove('show');
      }
    };

    // =====================================================
    // 3. CHUYỂN ĐỔI 4 CHẾ ĐỘ (VN / EN / EN-中文 / XK) & CÔNG TẮC BANK / VOLUME
    // =====================================================
    window.batTatHienThiBankInfo = function() {
      duLieuDaThayDoiBoiNguoiDung = true;
      const showBank = document.getElementById('chkShowBankInfo')?.checked ?? false;
      const bankInputBox = document.getElementById('divBankInfoInput');
      if (bankInputBox) bankInputBox.style.display = showBank ? 'block' : 'none';
      updatePreview();
    };

    window.capNhatTrangThaiCotVolume = function(silent = false) {
      if (!silent) duLieuDaThayDoiBoiNguoiDung = true;
      const showVol = document.getElementById('chkShowVolume')?.checked ?? true;
      const volGrp = document.getElementById('colVolumeTypeGroup');
      if (volGrp) {
        volGrp.style.opacity = showVol ? '1' : '0.45';
        const sel = document.getElementById('inVolumeType');
        if (sel) sel.disabled = !showVol;
      }
    };

    window.doiCheDo = function(mode) {
      window.cheDoHienTai = mode;
      ['btnBG_VN', 'btnBG_EN', 'btnBG_CN', 'btnXK', 'sideModeVN', 'sideModeEN', 'sideModeCN', 'sideModeXK'].forEach(id => {
        document.getElementById(id)?.classList.remove('active');
      });
      if (mode === 'BG_VN') {
        document.getElementById('btnBG_VN')?.classList.add('active');
        document.getElementById('sideModeVN')?.classList.add('active');
      }
      if (mode === 'BG_EN') {
        document.getElementById('btnBG_EN')?.classList.add('active');
        document.getElementById('sideModeEN')?.classList.add('active');
      }
      if (mode === 'BG_CN') {
        document.getElementById('btnBG_CN')?.classList.add('active');
        document.getElementById('sideModeCN')?.classList.add('active');
      }
      if (mode === 'XK') {
        document.getElementById('btnXK')?.classList.add('active');
        document.getElementById('sideModeXK')?.classList.add('active');
      }

      const isCN = (mode === 'BG_CN');
      const isExport = (mode === 'BG_EN' || isCN);
      const isXK = (mode === 'XK');
      const isPI = isExport && (document.getElementById('chkIsPI')?.checked ?? false);
      const showBank = !isXK && (document.getElementById('chkShowBankInfo')?.checked ?? false);

      document.getElementById('divTitleENSelect').style.display = isExport ? 'block' : 'none';
      document.getElementById('rowEnExtra').style.display = isExport ? 'flex' : 'none';
      document.getElementById('divIncotermBuilder').style.display = isExport ? 'block' : 'none';
      document.getElementById('divEnNoteGroup').style.display = isExport ? 'block' : 'none';
      document.getElementById('rowEnOptions').style.display = isExport ? 'flex' : 'none';
      document.getElementById('divQuoteTitleDropdown').style.display = (isExport && !isPI) ? 'block' : 'none';

      const bankWrap = document.getElementById('divBankSectionWrap');
      if (bankWrap) bankWrap.style.display = isXK ? 'none' : 'block';
      document.getElementById('divBankInfoInput').style.display = showBank ? 'block' : 'none';

      document.querySelectorAll('.preset-cn-chip').forEach(chip => {
        chip.style.display = isCN ? 'inline-flex' : 'none';
      });
      window.capNhatTrangThaiCotVolume(true);

      document.getElementById('rowXkExtraFields').style.display = isXK ? 'block' : 'none';
      document.getElementById('divPaymentTermInput').style.display = isXK ? 'none' : 'block';
      document.getElementById('rowPriceAndVat').style.display = isXK ? 'none' : 'flex';
      document.getElementById('divVATGroup').style.display = (mode === 'BG_VN') ? 'block' : 'none';

      document.getElementById('lblToggleTotal').style.display = (!isXK && (!isExport || isPI)) ? 'flex' : 'none';
      document.getElementById('lblToggleWords').style.display = (!isXK && (!isExport || isPI)) ? 'flex' : 'none';

      document.getElementById('sigXKContainer').style.display = isXK ? 'flex' : 'none';
      document.getElementById('sigSingleContainer').style.display = isXK ? 'none' : 'flex';

      const sysTen = document.getElementById('sysTen');
      if (sysTen) sysTen.innerText = isExport ? 'GOODS LINK JOINT STOCK COMPANY' : 'CÔNG TY CỔ PHẦN GOODS LINK';
      const sysDiaChi = document.getElementById('sysDiaChi');
      if (sysDiaChi) {
        sysDiaChi.innerText = isExport
          ? '157/59/2T2 Duong Ba Trac Street, Chanh Hung Ward, Ho Chi Minh City, Viet Nam'
          : 'Số 157/59/2T2 Dương Bá Trạc, Phường Chánh Hưng, TP. Hồ Chí Minh, Việt Nam';
      }
      damBaoHienThiWebsiteCongTy();

      const signTitle = document.getElementById('signTitleName');
      const signSub = document.getElementById('signSubText');
      if (signTitle) {
        signTitle.innerText = isCN ? 'AUTHORIZED SIGNATURE\n授权签章' : (isExport ? 'AUTHORIZED SIGNATURE' : 'ĐẠI DIỆN CÔNG TY');
      }
      if (signSub) {
        signSub.innerText = isCN ? '(Signed & Stamped / 签字盖章)' : (isExport ? '(Signed & Stamped)' : '(Ký, đóng dấu & ghi rõ họ tên)');
      }

      renderTable();
      updatePreview();
      if (typeof window.tinhGiaThanhNguyenLieu === 'function') window.tinhGiaThanhNguyenLieu(false);
    };

    window.batTatCheDoPI = function() {
      duLieuDaThayDoiBoiNguoiDung = true;
      const isPiChecked = document.getElementById('chkIsPI')?.checked ?? false;
      if (isPiChecked && document.getElementById('chkShowBankInfo')) {
        document.getElementById('chkShowBankInfo').checked = true;
      }
      const nextMode = (window.cheDoHienTai === 'BG_CN') ? 'BG_CN' : 'BG_EN';
      window.doiCheDo(nextMode);
    };

    window.datLaiNoiDungMacDinh = function(showAlert) {
      const mode = window.cheDoHienTai || 'BG_VN';
      const isCN = (mode === 'BG_CN');
      const isExport = (mode === 'BG_EN' || isCN);
      const isXK = (mode === 'XK');
      const isPI = isExport && (document.getElementById('chkIsPI')?.checked ?? false);

      const khach = document.getElementById('inKhach')?.value.trim() || (isCN ? 'Valued Partner / 尊敬的合作伙伴' : (isExport ? 'Valued Customer / Partner' : 'Quý Khách hàng / Đối tác'));
      const ma = document.getElementById('inMa')?.value.trim() || 'QUO-2026-001';
      const ngay = document.getElementById('inNgay')?.value.trim() || new Date().toLocaleDateString('vi-VN');
      const lienHe = document.getElementById('inThongTinLienHeMail')?.value.trim() || '';

      const subEl = document.getElementById('inEmailSubject');
      const bodyEl = document.getElementById('inEmailBody');
      if (!subEl || !bodyEl) return;

      if (isCN) {
        const docTypeEN = isPI ? 'Proforma Invoice' : 'Official Quotation';
        const docTypeCN = isPI ? '形式发票' : '正式报价单';
        subEl.value = `[GOODS LINK JSC] ${docTypeEN} / ${docTypeCN} — Ref No: ${ma}`;
        bodyEl.value = `Dear ${khach},\n\nWarm greetings from Goods Link Joint Stock Company! Please find attached our ${docTypeEN} (Ref No: ${ma}, Date: ${ngay}) in the PDF file for your review.\n\n尊敬的 ${khach} 您好：\n感谢贵司对越南 Goods Link 股份公司产品的关注！现随函附上我司${docTypeCN}（单号：${ma}，日期：${ngay}），敬请查收审阅。如对产品规格、包装或船期条款有任何疑问，欢迎随时与我们联系${lienHe ? ' (' + lienHe + ')' : ''}。\n\nBest regards / 顺颂商祺,\nGOODS LINK JOINT STOCK COMPANY\nWebsite: www.golifresh.com`;
      } else if (isExport) {
        const docTypeEN = isPI ? 'Proforma Invoice' : 'Official Quotation';
        subEl.value = `[GOODS LINK JSC] ${docTypeEN} — Ref No: ${ma}`;
        bodyEl.value = `Dear ${khach},\n\nWarm greetings from Goods Link Joint Stock Company! Thank you very much for your interest in our products.\n\nWe are pleased to send you our ${docTypeEN} (Ref No: ${ma}, Date: ${ngay}) in the attached PDF file for your review.\n\nShould you have any questions or require any further discussion regarding specifications, packing, or shipment terms, please feel free to contact us${lienHe ? ' via: ' + lienHe : ''}.\n\nWe look forward to hearing from you and establishing a long-term business relationship with your esteemed company.\n\nBest regards,\nGOODS LINK JOINT STOCK COMPANY\nWebsite: www.golifresh.com`;
      } else if (isXK) {
        subEl.value = `[GOODS LINK JSC] Phiếu Xuất Kho Kiêm Vận Chuyển — Số phiếu: ${ma}`;
        bodyEl.value = `Kính gửi: ${khach},\n\nCông ty Cổ phần Goods Link xin gửi kèm theo email này Phiếu Xuất Kho chi tiết (Số phiếu: ${ma}, ngày xuất: ${ngay}).\n\nQuý đối tác vui lòng kiểm tra thông tin hàng hóa và số lượng trong tệp PDF đính kèm${lienHe ? '.\nMọi thông tin xin liên hệ: ' + lienHe : ''}.\n\nTrân trọng cảm ơn!\nCÔNG TY CỔ PHẦN GOODS LINK\nWebsite: www.golifresh.com`;
      } else {
        subEl.value = `[GOODS LINK JSC] Bảng Báo Giá Sản Phẩm — Mã số: ${ma}`;
        bodyEl.value = `Kính gửi: ${khach},\n\nCông ty Cổ phần Goods Link xin gửi lời chào trân trọng và cảm ơn sự quan tâm của Quý khách hàng / Đối tác.\n\nChúng tôi xin gửi kèm theo email này Bảng Báo Giá chi tiết (Mã chứng từ: ${ma}, ngày lập: ${ngay}) trong tệp PDF đính kèm.\n\nNếu cần trao đổi thêm về quy cách, số lượng hoặc điều khoản giao hàng, Quý khách vui lòng phản hồi lại email này${lienHe ? ' hoặc liên hệ trực tiếp: ' + lienHe : ''}.\n\nTrân trọng cảm ơn và rất mong được hợp tác!\nCÔNG TY CỔ PHẦN GOODS LINK\nWebsite: www.golifresh.com`;
      }

      if (showAlert) {
        hienToast(isCN ? "🇨🇳 Đã cập nhật mẫu Email Song ngữ Anh - Trung!" : (isExport ? "🇬🇧 Đã cập nhật mẫu Email Tiếng Anh!" : "🇻🇳 Đã cập nhật mẫu Email Tiếng Việt!"));
      }
    };

    window.capNhatLienHeVaoA4 = function() {
      duLieuDaThayDoiBoiNguoiDung = true;
      const info = document.getElementById('inThongTinLienHeMail')?.value.trim() || '';
      const sysLienHe = document.getElementById('sysLienHeCty');
      if (sysLienHe) sysLienHe.innerText = info;

      const enNote = document.getElementById('inEnNote');
      if (enNote) {
        if (!info) {
          enNote.value = '';
        } else if (window.cheDoHienTai === 'BG_CN') {
          enNote.value = `Please contact us via information: ${info} for further discussion.\n如需进一步沟通洽谈，欢迎随时联系我们：${info}。`;
        } else {
          enNote.value = `Please contact us via information: ${info} for further discussion and information.`;
        }
      }
      updatePreview();
    };

    // =====================================================
    // 4. GIỎ HÀNG & BẢNG A4 (BATCH RENDER SIÊU MƯỢT)
    // =====================================================
    window.khiSuaTayDonGiaSP = function() {
      window.draftGiaAppliedOrderCostCur = 0;
      window.draftBaseGoodsPriceCur = undefined;
      if (typeof window.tinhChiPhiLogisticsCaDon === 'function') window.tinhChiPhiLogisticsCaDon(false);
    };

    window.themVaoGio = function() {
      const maSP = document.getElementById('inMaSPMoi')?.value.trim() || ('SP' + (window.gioHang.length + 1));
      const tenSP = document.getElementById('inTenSP')?.value.trim();
      const dvt = document.getElementById('inDVT')?.value.trim() || 'CTN';
      const sl = parseFloat(document.getElementById('inSL')?.value) || 1;
      const soContRaw = parseFloat(document.getElementById('inSoCont')?.value);
      const soCont = (soContRaw && soContRaw > 0) ? soContRaw : 1;
      const gia = parseFloat(document.getElementById('inGia')?.value) || 0;
      const vat = document.getElementById('inVAT')?.value || '8';
      const anh = window.currentSpImageBase64 || '';

      if (!tenSP) {
        hienToast("⚠️ Vui lòng chọn sản phẩm hoặc nhập Tên / Mô tả quy cách!");
        return;
      }

      duLieuDaThayDoiBoiNguoiDung = true;
      const bomSnap = (window.bomMaterialsList && window.bomMaterialsList.length > 0 && typeof window.thuThapDuLieuBomHienTai === 'function')
        ? window.thuThapDuLieuBomHienTai()
        : null;
      const appliedOrdCur = Number(window.draftGiaAppliedOrderCostCur) || 0;
      const baseGoodsCur = (appliedOrdCur > 0 && window.draftBaseGoodsPriceCur !== undefined)
        ? Number(window.draftBaseGoodsPriceCur)
        : undefined;
      const itemObj = {
        id: Date.now(),
        maSP,
        tenSP,
        dvt,
        sl,
        soCont,
        gia,
        vat,
        anh,
        bomSnapshot: bomSnap,
        appliedOrderCostInCur: appliedOrdCur,
        ...(baseGoodsCur !== undefined ? { baseGoodsPriceCur: baseGoodsCur } : {})
      };

      if (dangSuaGioIndex >= 0 && dangSuaGioIndex < window.gioHang.length) {
        if (!itemObj.anh && window.gioHang[dangSuaGioIndex].anh) {
          itemObj.anh = window.gioHang[dangSuaGioIndex].anh;
        }
        if (!itemObj.bomSnapshot && window.gioHang[dangSuaGioIndex].bomSnapshot) {
          itemObj.bomSnapshot = window.gioHang[dangSuaGioIndex].bomSnapshot;
        }
        window.gioHang[dangSuaGioIndex] = itemObj;
        dangSuaGioIndex = -1;
        const btnAdd = document.getElementById('btnAddCartMain');
        if (btnAdd) btnAdd.innerText = '+ Thêm Sản Phẩm Vào Đơn';
        hienToast("✅ Đã cập nhật sản phẩm trong đơn thành công!");
      } else {
        window.gioHang.push(itemObj);
        hienToast("✅ Đã thêm sản phẩm vào đơn thành công!");
      }

      window.draftGiaAppliedOrderCostCur = 0;
      window.draftBaseGoodsPriceCur = undefined;
      document.getElementById('inTenSP').value = '';
      document.getElementById('inSL').value = '1';
      if (document.getElementById('inSoCont')) document.getElementById('inSoCont').value = '1';
      dongBoTrangThaiNutChonCont(1);
      dongBoTongSoContGioHangXuongLogistics();
      xoaAnhSpTam();

      renderTable();
      updatePreview();
      if (typeof window.tinhGiaThanhNguyenLieu === 'function') window.tinhGiaThanhNguyenLieu(false);
    };

    window.suaSanPhamTrongGio = function(idx) {
      const item = window.gioHang[idx];
      if (!item) return;
      dangSuaGioIndex = idx;
      window.draftGiaAppliedOrderCostCur = Number(item.appliedOrderCostInCur) || 0;
      window.draftBaseGoodsPriceCur = item.baseGoodsPriceCur;
      document.getElementById('inMaSPMoi').value = item.maSP || '';
      document.getElementById('inTenSP').value = item.tenSP || '';
      document.getElementById('inDVT').value = item.dvt || 'CTN';
      document.getElementById('inSL').value = item.sl || 1;
      const itemCont = Math.max(0.1, Number(item.soCont) || 1);
      if (document.getElementById('inSoCont')) document.getElementById('inSoCont').value = itemCont;
      dongBoTrangThaiNutChonCont(itemCont);
      document.getElementById('inGia').value = item.gia || 0;
      if (document.getElementById('inVAT')) document.getElementById('inVAT').value = item.vat || '8';

      if (item.anh) {
        window.currentSpImageBase64 = item.anh;
        const preview = document.getElementById('spPreviewLeft');
        const btnClear = document.getElementById('btnClearSpImg');
        if (preview) { preview.src = item.anh; preview.style.display = 'inline-block'; }
        if (btnClear) btnClear.style.display = 'inline-block';
      } else {
        xoaAnhSpTam();
      }

      if (item.bomSnapshot && typeof window.khoiPhucDuLieuBomTuObject === 'function') {
        window.khoiPhucDuLieuBomTuObject(item.bomSnapshot, true);
      } else if (typeof window.tinhGiaThanhNguyenLieu === 'function') {
        window.tinhGiaThanhNguyenLieu(false);
      }

      const btnAdd = document.getElementById('btnAddCartMain');
      if (btnAdd) btnAdd.innerText = '💾 Lưu Cập Nhật Dòng #' + (idx + 1);
      document.getElementById('inTenSP').focus();
    };

    window.diChuyenGio = function(idx, dir) {
      const target = idx + dir;
      if (target < 0 || target >= window.gioHang.length) return;
      duLieuDaThayDoiBoiNguoiDung = true;
      const temp = window.gioHang[idx];
      window.gioHang[idx] = window.gioHang[target];
      window.gioHang[target] = temp;
      renderTable();
      updatePreview();
      if (typeof window.tinhGiaThanhNguyenLieu === 'function') window.tinhGiaThanhNguyenLieu(false);
    };

    window.xoaKhoiGio = function(idx) {
      duLieuDaThayDoiBoiNguoiDung = true;
      window.gioHang.splice(idx, 1);
      if (dangSuaGioIndex === idx) {
        dangSuaGioIndex = -1;
        const btnAdd = document.getElementById('btnAddCartMain');
        if (btnAdd) btnAdd.innerText = '+ Thêm Sản Phẩm Vào Đơn';
      }
      dongBoTongSoContGioHangXuongLogistics();
      renderTable();
      updatePreview();
      hienToast("🗑️ Đã xóa dòng sản phẩm khỏi bảng báo giá!");
    };

    window.renderTable = function() {
      const miniBody = document.getElementById('cartMiniBody');
      const preTable = document.getElementById('preTable');
      const headerRow = document.getElementById('tableHeaderRow');
      const boxWords = document.getElementById('boxAmountInWords');
      const preWords = document.getElementById('preAmountInWords');
      const lblWordsPrefix = document.getElementById('lblAmountInWordsPrefix');

      if (!miniBody || !preTable || !headerRow) return;

      const mode = window.cheDoHienTai || 'BG_VN';
      const isCN = (mode === 'BG_CN');
      const isExport = (mode === 'BG_EN' || isCN);
      const isXK = (mode === 'XK');
      const isPI = isExport && (document.getElementById('chkIsPI')?.checked ?? false);

      const cartBadge = document.getElementById('cartCountBadge');
      if (cartBadge) {
        cartBadge.innerText = window.gioHang.length > 0 ? `(${window.gioHang.length})` : '';
      }

      if (window.gioHang.length === 0) {
        miniBody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--sap-muted);padding:14px;">Chưa có sản phẩm trong đơn</td></tr>';
      } else {
        const miniRows = [];
        window.gioHang.forEach((item, idx) => {
          const tenNgan = (item.tenSP || '').split('\n')[0];
          const itemCont = Math.max(0.1, Number(item.soCont) || 1);
          const itemTotalQty = (Number(item.sl) || 0) * itemCont;
          const bomCount = item.bomSnapshot?.items?.length || 0;
          const bomPcs = item.bomSnapshot?.pcsPerCarton || 9;
          const hasOrdFreight = (Number(item.appliedOrderCostInCur) || 0) > 0;
          const metaTags = [];
          if (bomCount > 0) metaTags.push(`<span style="color:#047857;">BOM: ${bomCount} NL (${bomPcs} trái)</span>`);
          if (hasOrdFreight) metaTags.push(`<span style="color:#0369a1;">+Đã gồm cước</span>`);
          const bomMiniBadge = metaTags.length > 0
            ? `<div style="font-size:10px;font-weight:700;margin-top:2px;">${metaTags.join(' • ')}</div>`
            : '';
          miniRows.push(`
            <tr>
              <td>
                <div style="font-weight:700;color:var(--sap-text);">${escapeHtml(item.maSP)}</div>
                <div style="font-size:11px;color:var(--sap-text-secondary);max-width:136px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(tenNgan)}">${escapeHtml(tenNgan)}</div>
                ${bomMiniBadge}
              </td>
              <td style="font-weight:700;white-space:nowrap;">
                <div>${(Number(item.sl) || 0).toLocaleString('vi-VN')} <span style="font-size:10px;color:var(--sap-muted);">${escapeHtml(item.dvt)}/cont</span></div>
                <div style="display:inline-flex;align-items:center;gap:3px;margin-top:3px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:1px 3px;">
                  <button type="button" onclick="doiSoContTrongGio(${idx}, -1)" title="Giảm 1 Cont" style="border:none;background:#ffffff;color:#1d4ed8;font-weight:800;font-size:11px;width:17px;height:17px;border-radius:4px;cursor:pointer;line-height:1;padding:0;">−</button>
                  <span style="font-size:10.5px;font-weight:800;color:#1d4ed8;min-width:38px;text-align:center;">${itemCont} Cont</span>
                  <button type="button" onclick="doiSoContTrongGio(${idx}, 1)" title="Tăng 1 Cont" style="border:none;background:#ffffff;color:#1d4ed8;font-weight:800;font-size:11px;width:17px;height:17px;border-radius:4px;cursor:pointer;line-height:1;padding:0;">+</button>
                </div>
                ${itemCont !== 1 ? `<div style="font-size:10px;color:#047857;font-weight:800;margin-top:1px;">= ${Math.round(itemTotalQty).toLocaleString('vi-VN')} ${escapeHtml(item.dvt)}</div>` : ''}
              </td>
              <td>${item.anh ? `<img src="${item.anh}" style="height:38px;width:44px;object-fit:cover;border-radius:5px;border:1px solid #cbd5e1;background:#fff;">` : '<span style="color:#94a3b8;font-size:10.5px;">—</span>'}</td>
              <td style="text-align:right; white-space:nowrap;">
                <button type="button" onclick="diChuyenGio(${idx}, -1)" title="Đưa lên" style="background:#f1f5f9; color:var(--sap-text-secondary); border:1px solid #cbd5e1; padding:3px 6px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;">↑</button>
                <button type="button" onclick="diChuyenGio(${idx}, 1)" title="Đưa xuống" style="background:#f1f5f9; color:var(--sap-text-secondary); border:1px solid #cbd5e1; padding:3px 6px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;">↓</button>
                <button type="button" onclick="suaSanPhamTrongGio(${idx})" title="Sửa dòng này" style="background:var(--sap-brand-light); color:var(--sap-brand); border:1px solid var(--sap-brand-border); padding:3px 7px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;">Sửa</button>
                <button type="button" onclick="xoaKhoiGio(${idx})" title="Xóa dòng này" style="background:var(--sap-error-bg); color:var(--sap-error); border:1px solid var(--sap-error-border); padding:3px 7px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer;">Xóa</button>
              </td>
            </tr>`);
        });
        miniBody.innerHTML = miniRows.join('');
      }

      const showImage = document.getElementById('chkShowImage')?.checked ?? true;
      const showVolume = document.getElementById('chkShowVolume')?.checked ?? true;
      const showTotal = document.getElementById('chkShowTotal')?.checked ?? true;
      const showWords = document.getElementById('chkShowWords')?.checked ?? true;
      const currency = document.getElementById('inCurrency')?.value || 'USD';
      const volType = document.getElementById('inVolumeType')?.value || '(CTNS/40RF)';

      const tableRows = [];
      let tongTien = 0;

      const renderMoTaHangHoaA4 = (rawTen) => {
        const lines = String(rawTen || '')
          .replace(/\r\n/g, '\n')
          .trim()
          .split('\n')
          .map(l => l.trim());
        if (lines.length === 0 || (lines.length === 1 && !lines[0])) return '';
        return '<div class="a4-desc-list">' + lines.map((line, i) =>
          `<div class="${i === 0 ? 'a4-desc-title' : 'a4-desc-spec'}">${line ? escapeHtml(line) : '&nbsp;'}</div>`
        ).join('') + '</div>';
      };

      if (mode === 'BG_VN') {
        headerRow.innerHTML = `
          <th width="42">STT</th>
          <th>TÊN SẢN PHẨM / QUY CÁCH</th>
          <th width="48">ĐVT</th>
          ${showVolume ? '<th width="52">SL</th>' : ''}
          <th width="86">ĐƠN GIÁ</th>
          <th width="48">VAT</th>
          <th width="96">THÀNH TIỀN</th>
          ${showImage ? '<th width="174">HÌNH ẢNH</th>' : ''}
        `;

        const colSpanEmpty = 6 + (showVolume ? 1 : 0) + (showImage ? 1 : 0);
        if (window.gioHang.length === 0) {
          tableRows.push(`<tr class="a4-empty-row"><td colspan="${colSpanEmpty}" style="text-align:center;color:#94a3b8;padding:20px;font-style:italic;">Chưa có sản phẩm trong bảng báo giá</td></tr>`);
        } else {
          window.gioHang.forEach((item, idx) => {
            const slPerCont = Number(item.sl) || 0;
            const soCont = Math.max(0.1, Number(item.soCont) || 1);
            const tongSlDong = slPerCont * soCont;
            const tienTruocThue = tongSlDong * item.gia;
            const vatNum = (item.vat === 'KKKNT') ? 0 : (parseFloat(item.vat) || 0);
            const thanhTien = tienTruocThue + (tienTruocThue * vatNum / 100);
            tongTien += thanhTien;
            const itemRowCls = idx === window.gioHang.length - 1 ? 'a4-item-row a4-last-item-row' : 'a4-item-row';
            const slCellVn = soCont !== 1
              ? `<div class="a4-cell-val">${slPerCont.toLocaleString('vi-VN')}</div><div style="font-size:10px;font-weight:800;color:var(--doc-primary);margin-top:2px;">× ${soCont} Cont (${Math.round(tongSlDong).toLocaleString('vi-VN')})</div>`
              : `<div class="a4-cell-val">${slPerCont.toLocaleString('vi-VN')}</div>`;

            tableRows.push(`
              <tr class="${itemRowCls}">
                <td style="text-align:center;font-weight:700;"><div class="a4-cell-val">${idx + 1}</div></td>
                <td style="text-align:left;">${renderMoTaHangHoaA4(item.tenSP)}</td>
                <td style="text-align:center;"><div class="a4-cell-val">${escapeHtml(item.dvt)}</div></td>
                ${showVolume ? `<td style="text-align:center;font-weight:700;">${slCellVn}</td>` : ''}
                <td style="text-align:right;"><div class="a4-cell-val">${item.gia.toLocaleString('vi-VN')}</div></td>
                <td style="text-align:center;"><div class="a4-cell-val">${item.vat === 'KKKNT' ? 'KKKNT' : item.vat + '%'}</div></td>
                <td style="text-align:right;font-weight:700;"><div class="a4-cell-val">${Math.round(thanhTien).toLocaleString('vi-VN')}</div></td>
                ${showImage ? `<td style="text-align:center;padding:8px;">${item.anh ? `<img src="${item.anh}" class="pdf-product-img">` : ''}</td>` : ''}
              </tr>`);
          });

          if (showTotal) {
            tableRows.push(`
              <tr class="a4-total-row" style="background:#f8fafc; font-weight:800;">
                <td class="a4-total-lbl" colspan="${showVolume ? 6 : 5}" style="text-align:right; padding-right:12px;"><div class="a4-cell-val">TỔNG CỘNG THANH TOÁN (ĐÃ GỒM VAT):</div></td>
                <td class="a4-total-val" colspan="${showImage ? 2 : 1}" style="text-align:right; color:var(--doc-primary); font-size:13.5px;"><div class="a4-cell-val">${Math.round(tongTien).toLocaleString('vi-VN')} VNĐ</div></td>
              </tr>`);
          }
        }

        if (boxWords) {
          if (showWords && tongTien > 0) {
            boxWords.style.display = 'block';
            if (lblWordsPrefix) lblWordsPrefix.innerText = 'Số tiền bằng chữ: ';
            if (preWords) {
              preWords.innerText = (typeof docSoThanhChu === 'function')
                ? (docSoThanhChu(Math.round(tongTien)) + ' đồng chẵn.')
                : (Math.round(tongTien).toLocaleString('vi-VN') + ' đồng.');
            }
          } else {
            boxWords.style.display = 'none';
          }
        }
      } else if (isExport) {
        const contTypeShort = volType.includes('20RF') ? "20'RF" : "40'RF";
        const fmtContNum = (n) => Number.isInteger(n) ? String(n).padStart(2, '0') : String(n);
        const hasMultiCont = (window.gioHang || []).some(it => Math.abs((Math.max(0.1, Number(it.soCont) || 1)) - 1) > 0.001);
        const showPiContCol = Boolean(isPI && showVolume && hasMultiCont);

        if (isPI) {
          headerRow.innerHTML = isCN ? `
            <th width="38"><span class="th-en">NO.</span><span class="th-sub-cn">序号</span></th>
            <th><span class="th-en">DESCRIPTION OF GOODS</span><span class="th-sub-cn">货物名称及规格</span></th>
            ${showVolume ? (showPiContCol
              ? `<th width="76"><span class="th-en">CTNS/CONT</span><span class="th-sub-cn">单柜箱数</span></th><th width="72"><span class="th-en">CONTS</span><span class="th-sub-cn">柜数 (${contTypeShort})</span></th>`
              : `<th width="86"><span class="th-en">QTY (CTN)</span><span class="th-sub-cn">数量 (箱)</span></th>`) : ''}
            <th width="106"><span class="th-en">UNIT PRICE (${currency})</span><span class="th-sub-cn">单价 (${currency}/箱)</span></th>
            <th width="108"><span class="th-en">AMOUNT (${currency})</span><span class="th-sub-cn">金额 (${currency})</span></th>
            ${showImage ? '<th width="164"><span class="th-en">PHOTO</span><span class="th-sub-cn">产品图片</span></th>' : ''}
          ` : `
            <th width="36">NO.</th>
            <th>DESCRIPTION OF GOODS</th>
            ${showVolume ? (showPiContCol
              ? `<th width="74">CTNS /<br>CONT</th><th width="68">CONTS<br>(${contTypeShort})</th>`
              : `<th width="78">QTY (CTN)</th>`) : ''}
            <th width="96">UNIT PRICE<br>(${currency}/CTN)</th>
            <th width="106">AMOUNT<br>(${currency})</th>
            ${showImage ? '<th width="166">PHOTO</th>' : ''}
          `;
        } else {
          headerRow.innerHTML = isCN ? `
            <th width="44"><span class="th-en">NO.</span><span class="th-sub-cn">序号</span></th>
            <th><span class="th-en">DESCRIPTION</span><span class="th-sub-cn">产品名称及规格</span></th>
            ${showVolume ? `<th width="130"><span class="th-en">VOLUME ${escapeHtml(volType)}</span><span class="th-sub-cn">数量 / 柜量</span></th>` : ''}
            <th width="118"><span class="th-en">PRICE (${currency}/CTN)</span><span class="th-sub-cn">单价 (${currency}/箱)</span></th>
            ${showImage ? '<th width="174"><span class="th-en">PHOTO</span><span class="th-sub-cn">产品图片</span></th>' : ''}
          ` : `
            <th width="40">NO.</th>
            <th>DESCRIPTION</th>
            ${showVolume ? `<th width="108">VOLUME<br>${escapeHtml(volType)}</th>` : ''}
            <th width="108">PRICE<br>(${currency}/CTN)</th>
            ${showImage ? '<th width="174">PHOTO</th>' : ''}
          `;
        }

        const colSpanEmpty = (isPI ? (showVolume ? (showPiContCol ? 6 : 5) : 3) : (3 + (showVolume ? 1 : 0))) + (showImage ? 1 : 0);
        if (window.gioHang.length === 0) {
          tableRows.push(`<tr class="a4-empty-row"><td colspan="${colSpanEmpty}" style="text-align:center;color:#94a3b8;padding:20px;font-style:italic;">${isCN ? 'No items added yet / 暂无产品明细' : 'No items added yet'}</td></tr>`);
        } else {
          let tongSoContPI = 0;
          let tongThungPI = 0;

          window.gioHang.forEach((item, idx) => {
            const slPerCont = Number(item.sl) || 0;
            const soCont = Math.max(0.1, Number(item.soCont) || 1);
            const tongSlDong = slPerCont * soCont;
            const amount = tongSlDong * item.gia;
            tongTien += amount;
            tongSoContPI += soCont;
            tongThungPI += tongSlDong;
            const itemRowCls = idx === window.gioHang.length - 1 ? 'a4-item-row a4-last-item-row' : 'a4-item-row';

            if (isPI) {
              const contSubLine = soCont !== 1
                ? `<div style="font-size:10px;font-weight:700;color:#475569;margin-top:2px;">(${Math.round(tongSlDong).toLocaleString('en-US')} ${isCN ? '箱' : 'CTNS'})</div>`
                : '';
              const piQtyCells = showVolume
                ? (showPiContCol
                  ? `<td style="text-align:center;font-weight:700;"><div class="a4-cell-val">${slPerCont.toLocaleString('en-US')}</div></td>
                     <td style="text-align:center;font-weight:800;color:var(--doc-primary);"><div class="a4-cell-val">${fmtContNum(soCont)}</div>${contSubLine}</td>`
                  : `<td style="text-align:center;font-weight:700;"><div class="a4-cell-val">${slPerCont.toLocaleString('en-US')}</div></td>`)
                : '';
              tableRows.push(`
                <tr class="${itemRowCls}">
                  <td style="text-align:center;font-weight:700;"><div class="a4-cell-val">${idx + 1}</div></td>
                  <td style="text-align:left;">${renderMoTaHangHoaA4(item.tenSP)}</td>
                  ${piQtyCells}
                  <td style="text-align:center;font-weight:700;"><div class="a4-cell-val">${item.gia.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></td>
                  <td style="text-align:right;font-weight:700;"><div class="a4-cell-val">${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></td>
                  ${showImage ? `<td style="text-align:center;padding:8px;">${item.anh ? `<img src="${item.anh}" class="pdf-product-img">` : ''}</td>` : ''}
                </tr>`);
            } else {
              const quoteMultiContSub = soCont !== 1
                ? `<div style="font-size:10px;font-weight:800;color:var(--doc-primary);margin-top:2px;">${isCN ? `× ${fmtContNum(soCont)}柜 (共 ${Math.round(tongSlDong).toLocaleString('en-US')} 箱)` : `× ${fmtContNum(soCont)} x ${contTypeShort} (${Math.round(tongSlDong).toLocaleString('en-US')} CTNS)`}</div>`
                : '';
              tableRows.push(`
                <tr class="${itemRowCls}">
                  <td style="text-align:center;font-weight:700;"><div class="a4-cell-val">${idx + 1}</div></td>
                  <td style="text-align:left;">${renderMoTaHangHoaA4(item.tenSP)}</td>
                  ${showVolume ? `<td style="text-align:center;font-weight:700;"><div class="a4-cell-val">${slPerCont.toLocaleString('en-US')}</div>${quoteMultiContSub}</td>` : ''}
                  <td style="text-align:center;font-weight:700;font-size:13px;"><div class="a4-cell-val">${item.gia.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div></td>
                  ${showImage ? `<td style="text-align:center;padding:8px;">${item.anh ? `<img src="${item.anh}" class="pdf-product-img">` : ''}</td>` : ''}
                </tr>`);
            }
          });

          if (isPI && showTotal) {
            const totalSummaryTag = showPiContCol
              ? (isCN
                ? `TOTAL AMOUNT / 总金额 (${fmtContNum(tongSoContPI)}x${contTypeShort} • ${Math.round(tongThungPI).toLocaleString('en-US')}箱):`
                : `TOTAL AMOUNT (${fmtContNum(tongSoContPI)} x ${contTypeShort} — ${Math.round(tongThungPI).toLocaleString('en-US')} CTNS):`)
              : (isCN ? `TOTAL AMOUNT / 总金额 (${currency}):` : `TOTAL AMOUNT (${currency}):`);
            const totalLblColSpan = showVolume ? (showPiContCol ? 5 : 4) : 3;
            tableRows.push(`
              <tr class="a4-total-row" style="background:#f8fafc; font-weight:800;">
                <td class="a4-total-lbl" colspan="${totalLblColSpan}" style="text-align:right; padding-right:12px;"><div class="a4-cell-val">${totalSummaryTag}</div></td>
                <td class="a4-total-val" colspan="${showImage ? 2 : 1}" style="text-align:right; color:var(--doc-primary); font-size:14px;"><div class="a4-cell-val">${tongTien.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}</div></td>
              </tr>`);
          }
        }

        if (boxWords) {
          if (isPI && showWords && tongTien > 0) {
            boxWords.style.display = 'block';
            if (lblWordsPrefix) lblWordsPrefix.innerText = isCN ? 'Say Total / 大写金额: ' : 'Say total: ';
            if (preWords) {
              preWords.innerText = (typeof docSoTiengAnh === 'function')
                ? docSoTiengAnh(tongTien, currency)
                : `${currency} ${tongTien.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Only.`;
            }
          } else {
            boxWords.style.display = 'none';
          }
        }
      } else if (mode === 'XK') {
        headerRow.innerHTML = `
          <th width="42">STT</th>
          <th>TÊN HÀNG HÓA / QUY CÁCH BAO BÌ</th>
          <th width="68">ĐVT</th>
          ${showVolume ? '<th width="90">SỐ LƯỢNG</th>' : ''}
          ${showImage ? '<th width="174">HÌNH ẢNH</th>' : ''}
        `;

        const colSpanEmpty = 3 + (showVolume ? 1 : 0) + (showImage ? 1 : 0);
        if (window.gioHang.length === 0) {
          tableRows.push(`<tr class="a4-empty-row"><td colspan="${colSpanEmpty}" style="text-align:center;color:#94a3b8;padding:20px;font-style:italic;">Chưa có hàng hóa xuất kho</td></tr>`);
        } else {
          let tongSL = 0;
          window.gioHang.forEach((item, idx) => {
            const slPerCont = Number(item.sl) || 0;
            const soCont = Math.max(0.1, Number(item.soCont) || 1);
            const tongSlDong = slPerCont * soCont;
            tongSL += tongSlDong;
            const itemRowCls = idx === window.gioHang.length - 1 ? 'a4-item-row a4-last-item-row' : 'a4-item-row';
            const xkSlCell = soCont !== 1
              ? `<div class="a4-cell-val">${slPerCont.toLocaleString('vi-VN')}</div><div style="font-size:10px;font-weight:800;color:var(--doc-primary);margin-top:2px;">× ${soCont} Cont (${Math.round(tongSlDong).toLocaleString('vi-VN')})</div>`
              : `<div class="a4-cell-val">${slPerCont.toLocaleString('vi-VN')}</div>`;
            tableRows.push(`
              <tr class="${itemRowCls}">
                <td style="text-align:center;font-weight:700;"><div class="a4-cell-val">${idx + 1}</div></td>
                <td style="text-align:left;">${renderMoTaHangHoaA4(item.tenSP)}</td>
                <td style="text-align:center;"><div class="a4-cell-val">${escapeHtml(item.dvt)}</div></td>
                ${showVolume ? `<td style="text-align:center;font-weight:700;">${xkSlCell}</td>` : ''}
                ${showImage ? `<td style="text-align:center;padding:8px;">${item.anh ? `<img src="${item.anh}" class="pdf-product-img">` : ''}</td>` : ''}
              </tr>`);
          });
          if (showVolume) {
            tableRows.push(`
              <tr class="a4-total-row" style="background:#f8fafc; font-weight:800;">
                <td class="a4-total-lbl" colspan="3" style="text-align:right; padding-right:12px;"><div class="a4-cell-val">TỔNG SỐ LƯỢNG XUẤT:</div></td>
                <td class="a4-total-val" colspan="${showImage ? 2 : 1}" style="text-align:center; color:var(--doc-primary); font-size:14px;"><div class="a4-cell-val">${tongSL.toLocaleString('vi-VN')}</div></td>
              </tr>`);
          }
        }
        if (boxWords) boxWords.style.display = 'none';
      }

      preTable.innerHTML = tableRows.join('');

      if (window.innerWidth <= 768) {
        setTimeout(window.tuDongZoomA4TrenMobile, 60);
      }
      if (typeof window.tinhChiPhiLogisticsCaDon === 'function') window.tinhChiPhiLogisticsCaDon(false);
      window.tuDongLuuLenCloud();
    };

    window.updatePreview = function() {
      const mode = window.cheDoHienTai || 'BG_VN';
      const isCN = (mode === 'BG_CN');
      const isExport = (mode === 'BG_EN' || isCN);
      const isXK = (mode === 'XK');
      const isPI = isExport && (document.getElementById('chkIsPI')?.checked ?? false);
      const showBank = !isXK && (document.getElementById('chkShowBankInfo')?.checked ?? false);

      damBaoHienThiWebsiteCongTy();

      const docTitle = document.getElementById('docTitleMain');
      if (docTitle) {
        if (isXK) {
          docTitle.innerText = 'PHIẾU XUẤT KHO';
        } else if (isCN) {
          if (isPI) {
            docTitle.innerText = 'PROFORMA INVOICE\n形式发票';
          } else {
            const rawEnTitle = document.getElementById('inTitleEN')?.value || 'COCONUT QUOTATION';
            docTitle.innerText = (rawEnTitle === 'COCONUT QUOTATION')
              ? 'COCONUT QUOTATION\n椰子报价单'
              : 'QUOTATION\n报价单';
          }
        } else if (isExport) {
          docTitle.innerText = isPI ? 'PROFORMA INVOICE' : (document.getElementById('inTitleEN')?.value || 'COCONUT QUOTATION');
        } else {
          docTitle.innerText = 'BẢNG BÁO GIÁ';
        }
      }

      document.getElementById('lblKhachTitle').innerText = isCN ? 'TO / 致客户:' : (isExport ? 'TO:' : (isXK ? 'ĐƠN VỊ / NGƯỜI NHẬN HÀNG:' : 'KÍNH GỬI KHÁCH HÀNG:'));
      document.getElementById('lblTelPrefix').innerText = isCN ? 'ATTN / 联系人: ' : (isExport ? 'ATTN / TEL: ' : 'LIÊN HỆ: ');
      document.getElementById('lblMaType').innerText = isCN
        ? (isPI ? 'PI No. / 发票号:' : 'Quote No. / 单号:')
        : (isExport ? (isPI ? 'PI No:' : 'Quote No:') : (isXK ? 'Số phiếu:' : 'Mã số:'));
      document.getElementById('lblNgayType').innerText = isCN ? 'Date / 日期:' : (isExport ? 'Date:' : (isXK ? 'Ngày xuất:' : 'Ngày lập:'));

      const lblValidMeta = document.getElementById('lblValidUntilMeta');
      if (lblValidMeta) lblValidMeta.innerText = isCN ? 'Valid until / 有效期:' : 'Valid until:';
      const lblPrepMeta = document.getElementById('lblPreparedByMeta');
      if (lblPrepMeta) lblPrepMeta.innerText = isCN ? 'Prepared by / 制单人:' : 'Prepared by:';

      const preGreeting = document.getElementById('preGreeting');
      if (preGreeting) {
        preGreeting.style.display = isExport ? 'block' : 'none';
        preGreeting.innerText = isCN ? 'We are pleased to quote as follows / 兹荣幸报价如下:' : 'We are pleased to quote as follows:';
      }

      capNhatTextGiuDinhDang('preKhach', document.getElementById('inKhach')?.value || '...');
      const lienHeVal = document.getElementById('inLienHe')?.value.trim() || '';
      document.getElementById('boxClientTel').style.display = lienHeVal ? 'block' : 'none';
      capNhatTextGiuDinhDang('preLienHe', lienHeVal);

      const boxXkDetails = document.getElementById('boxXkDetails');
      const diaDiemXK = document.getElementById('inDiaDiemXK')?.value.trim() || '';
      const bienSoXe = document.getElementById('inBienSoXe')?.value.trim() || '';
      if (boxXkDetails) {
        if (isXK && (diaDiemXK || bienSoXe)) {
          boxXkDetails.style.display = 'block';
          document.getElementById('boxDiaDiemXK').style.display = diaDiemXK ? 'block' : 'none';
          document.getElementById('preDiaDiemXK').innerText = diaDiemXK;
          document.getElementById('boxBienSoXe').style.display = bienSoXe ? 'block' : 'none';
          document.getElementById('preBienSoXe').innerText = bienSoXe;
        } else {
          boxXkDetails.style.display = 'none';
        }
      }

      const maVal = document.getElementById('inMa')?.value || 'QUO-2026-001';
      document.getElementById('preMa').innerText = maVal;
      document.getElementById('preNgay').innerText = document.getElementById('inNgay')?.value || new Date().toLocaleDateString('vi-VN');

      const validVal = document.getElementById('inValidUntil')?.value.trim() || '';
      const prepVal = document.getElementById('inPreparedBy')?.value.trim() || '';
      document.getElementById('boxValidUntil').style.display = (isExport && validVal) ? 'table-row' : 'none';
      document.getElementById('preValidUntil').innerText = validVal;
      document.getElementById('boxPreparedBy').style.display = (isExport && prepVal) ? 'table-row' : 'none';
      document.getElementById('prePreparedBy').innerText = prepVal;

      const dieuKhoanVal = document.getElementById('inDieuKhoan')?.value.trim() || '';
      const notesVal = document.getElementById('inNotesRieng')?.value.trim() || '';
      const payVal = (!isXK) ? (document.getElementById('inPaymentTerm')?.value.trim() || '') : '';
      const bankVal = showBank ? (document.getElementById('inBankInfo')?.value.trim() || '') : '';

      document.getElementById('lblNotesHeader').innerText = isCN ? 'TERMS / 贸易条款:' : (isExport ? 'TERMS:' : (isXK ? 'ĐIỀU KHOẢN XUẤT KHO:' : 'ĐIỀU KHOẢN THƯƠNG MẠI:'));
      const lblSeparateNotes = document.getElementById('lblSeparateNotesHeader');
      if (lblSeparateNotes) lblSeparateNotes.innerText = isCN ? 'NOTES / 备注:' : (isExport ? 'NOTES:' : 'GHI CHÚ:');
      document.getElementById('lblPaymentHeader').innerText = isCN ? 'PAYMENT TERMS / 付款方式:' : (isExport ? 'PAYMENT TERMS:' : 'PHƯƠNG THỨC THANH TOÁN:');
      const lblBankHdr = document.getElementById('lblBankHeader');
      if (lblBankHdr) {
        lblBankHdr.innerText = isCN
          ? 'BANKING INFORMATION / 银行账户信息:'
          : (isExport ? 'BANKING INFORMATION FOR T/T:' : 'THÔNG TIN TÀI KHOẢN NGÂN HÀNG:');
      }

      const termsBox = document.getElementById('termsSectionBox');
      if (dieuKhoanVal || notesVal || payVal || bankVal) {
        termsBox.style.display = 'block';

        // 1. Hiển thị mục TERMS
        document.getElementById('boxNotesSection').style.display = dieuKhoanVal ? 'block' : 'none';
        capNhatTextGiuDinhDang('preDieuKhoan', dieuKhoanVal);

        // 2. Hiển thị mục NOTES riêng
        const boxNotesRieng = document.getElementById('boxSeparateNotesSection');
        const preNotesRieng = document.getElementById('preNotesRieng');
        if (boxNotesRieng) {
          boxNotesRieng.style.display = notesVal ? 'block' : 'none';
          boxNotesRieng.style.borderTop = dieuKhoanVal ? '1px dashed #cbd5e1' : 'none';
          boxNotesRieng.style.paddingTop = dieuKhoanVal ? '8px' : '0';
          boxNotesRieng.style.marginTop = dieuKhoanVal ? '8px' : '0';
        }
        if (preNotesRieng) capNhatTextGiuDinhDang(preNotesRieng, notesVal);

        // 3. Hiển thị mục PAYMENT TERMS
        const boxPayEl = document.getElementById('boxPaymentTermPre');
        if (boxPayEl) {
          const hasAbovePay = Boolean(dieuKhoanVal || notesVal);
          boxPayEl.style.display = payVal ? 'block' : 'none';
          boxPayEl.style.borderTop = hasAbovePay ? '1px dashed #cbd5e1' : 'none';
          boxPayEl.style.paddingTop = hasAbovePay ? '8px' : '0';
          boxPayEl.style.marginTop = hasAbovePay ? '8px' : '0';
        }
        capNhatTextGiuDinhDang('prePaymentTerm', payVal);

        // 4. Hiển thị mục BANKING INFO (Cho cả Quote lẫn PI khi bật công tắc)
        const boxBankEl = document.getElementById('boxBankInfoPre');
        if (boxBankEl) {
          const hasAboveBank = Boolean(dieuKhoanVal || notesVal || payVal);
          boxBankEl.style.display = bankVal ? 'block' : 'none';
          boxBankEl.style.borderTop = hasAboveBank ? '1px dashed #cbd5e1' : 'none';
          boxBankEl.style.paddingTop = hasAboveBank ? '8px' : '0';
          boxBankEl.style.marginTop = hasAboveBank ? '8px' : '0';
        }
        capNhatTextGiuDinhDang('preBankInfo', bankVal);
      } else {
        termsBox.style.display = 'none';
      }

      const enNoteVal = document.getElementById('inEnNote')?.value.trim() || '';
      document.getElementById('boxEnNotePre').style.display = (isExport && enNoteVal) ? 'block' : 'none';
      capNhatTextGiuDinhDang('preEnNote', enNoteVal);

      window.datLaiNoiDungMacDinh(false);
      window.tuDongLuuLenCloud();
    };

    const PORT_CN_MAP = {
      'SHANGHAI': '上海港',
      'TIANJIN': '天津港',
      'XINGANG': '天津新港',
      'TIANJIN XINGANG': '天津新港',
      'QINGDAO': '青岛港',
      'NINGBO': '宁波港',
      'XIAMEN': '厦门港',
      'SHENZHEN': '深圳港',
      'SHEKOU': '蛇口港',
      'YANTIAN': '盐田港',
      'CHIWAN': '赤湾港',
      'GUANGZHOU': '广州港',
      'NANSHA': '南沙港',
      'HUANGPU': '黄埔港',
      'DALIAN': '大连港',
      'QINZHOU': '钦州港',
      'FANGCHENGGANG': '防城港',
      'ZHANJIANG': '湛江港',
      'HAIKOU': '海口港',
      'FUZHOU': '福州港',
      'LIANYUNGANG': '连云港',
      'YANTAI': '烟台港',
      'RIZHAO': '日照港',
      'NANJING': '南京港',
      'WUHAN': '武汉港',
      'CHONGQING': '重庆港',
      'HONG KONG': '香港港',
      'HONGKONG': '香港港',
      'KAOHSIUNG': '高雄港',
      'KEELUNG': '基隆港',
      'TAICHUNG': '台中港',
      'SINGAPORE': '新加坡港',
      'PORT KLANG': '巴生港',
      'BUSAN': '釜山港',
      'INCHEON': '仁川港',
      'TOKYO': '东京港',
      'YOKOHAMA': '横滨港',
      'OSAKA': '大阪港',
      'KOBE': '神户港',
      'BANGKOK': '曼谷港',
      'LAEM CHABANG': '林查班港',
      'JAKARTA': '雅加达港',
      'MANILA': '马尼拉港'
    };

    function chuanHoaTenCangDich(rawPort) {
      let clean = String(rawPort || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/\s*\([^)]*\)/g, '')
        .split(',')[0]
        .replace(/[.;:!?]+$/g, '')
        .trim();
      clean = clean.replace(/\s+(?:SEA\s*)?PORT$/i, '').trim();
      if (!clean) return null;

      const upper = clean.toUpperCase().replace(/\s+/g, ' ');
      const portEn = upper
        .toLowerCase()
        .replace(/(?:^|[\s.\-])([a-z])/g, (m, c) => m.slice(0, -1) + c.toUpperCase());
      const portCn = PORT_CN_MAP[upper] || `${upper} 港`;
      return { upper, portEn, portCn };
    }

    function layThongTinCangDichTuTerms() {
      const termsTxt = document.getElementById('inDieuKhoan')?.value || '';
      const portInputTxt = document.getElementById('inPortName')?.value || '';
      const originSet = new Set(['HO CHI MINH CITY', 'HO CHI MINH', 'HCMC', 'CAT LAI', 'SAI GON', 'SAIGON', 'VIET NAM', 'VIETNAM']);

      // 1. Ưu tiên bóc tách cảng đích từ mục TERMS (#inDieuKhoan)
      const incoRegex = /\b(CNF|CFR|CIF|CIP|CPT|DAP|DPU|DDP|FCA|FOB|EXW)[ \t]*:?[ \t]*([A-Za-z][A-Za-z \t.\-]{0,38})/gi;
      let match;
      let foundFromTerms = null;
      while ((match = incoRegex.exec(termsTxt)) !== null) {
        const inco = match[1].toUpperCase();
        const parsed = chuanHoaTenCangDich(match[2]);
        if (!parsed) continue;
        if ((inco === 'FOB' || inco === 'EXW' || inco === 'FCA') && originSet.has(parsed.upper)) {
          continue; // Cảng xuất tại VN, chưa phải cảng đích tính cước biển
        }
        foundFromTerms = parsed;
      }
      if (foundFromTerms) return foundFromTerms;

      // 2. Dự phòng lấy từ ô Cảng đích (#inPortName) trên khung tạo nhanh Incoterms
      const parsedFromInput = chuanHoaTenCangDich(portInputTxt);
      if (parsedFromInput && !originSet.has(parsedFromInput.upper)) {
        return parsedFromInput;
      }

      return { upper: '', portEn: '.....', portCn: '.....港' };
    }

    window.dongBoPortVaoNoteGiaCuoc = function(goiUpdatePreview = true) {
      const notesEl = document.getElementById('inNotesRieng');
      if (!notesEl || !notesEl.value) return;

      const { portEn, portCn } = layThongTinCangDichTuTerms();
      const enPattern = /(Price includes cartons, labels, straws, trucking & export customs clearance at (?:Ho Chi Minh City|HCMC) port, and freight to )([^\r\n]+?)( Port\.)/gi;
      const cnPattern = /(价格已包含纸箱、标签、吸管、至胡志明港的内陆运费、胡志明港出口报关费以及至)([^\r\n]+?)(的海运费。)/g;

      let nextVal = notesEl.value;
      let changed = false;

      if (enPattern.test(nextVal)) {
        nextVal = nextVal.replace(enPattern, `$1${portEn}$3`);
        changed = true;
      }
      if (cnPattern.test(nextVal)) {
        nextVal = nextVal.replace(cnPattern, `$1${portCn}$3`);
        changed = true;
      }

      if (changed && nextVal !== notesEl.value) {
        notesEl.value = nextVal;
        if (goiUpdatePreview) updatePreview();
      }
    };

    window.chenNoteGiaGomCuocCang = function(langMode) {
      const notesEl = document.getElementById('inNotesRieng');
      if (!notesEl) return;

      duLieuDaThayDoiBoiNguoiDung = true;
      window.currentActiveFieldId = 'inNotesRieng';
      window.currentActiveFieldLabel = FIELD_LABELS_VI.inNotesRieng || 'Ghi chú (NOTES)';

      const isCN = (langMode === 'CN') || (!langMode && window.cheDoHienTai === 'BG_CN');
      const { portEn, portCn } = layThongTinCangDichTuTerms();
      const lineEn = `Price includes cartons, labels, straws, trucking & export customs clearance at Ho Chi Minh City port, and freight to ${portEn} Port.`;
      const lineCn = `价格已包含纸箱、标签、吸管、至胡志明港的内陆运费、胡志明港出口报关费以及至${portCn}的海运费。`;
      const fullBlock = isCN ? `${lineEn}\n${lineCn}` : lineEn;

      const enRegex = /Price includes cartons, labels, straws, trucking & export customs clearance at (?:Ho Chi Minh City|HCMC) port, and freight to [^\r\n]+? Port\./i;
      const cnRegex = /\n?价格已包含纸箱、标签、吸管、至胡志明港的内陆运费、胡志明港出口报关费以及至[^\r\n]+?的海运费。/;

      let cur = notesEl.value.trim();
      if (enRegex.test(cur)) {
        cur = cur.replace(cnRegex, '').replace(enRegex, fullBlock);
        notesEl.value = cur;
      } else {
        notesEl.value = cur ? `${cur}\n${fullBlock}` : fullBlock;
      }

      notesEl.dispatchEvent(new Event('input', { bubbles: true }));
      updatePreview();
      hienToast(portEn === '.....'
        ? "📌 Đã chèn Note cước cảng (Tên cảng sẽ tự nhảy ngay khi bạn chọn Port ở TERMS)!"
        : `🚢 Đã chèn Note giá gồm cước đi cảng ${portEn} Port!`);
    };

    window.chenIncotermThongMinh = function() {
      duLieuDaThayDoiBoiNguoiDung = true;
      const inc = document.getElementById('selIncoterm')?.value || 'FOB';
      const port = (document.getElementById('inPortName')?.value.trim() || 'HO CHI MINH CITY').toUpperCase();
      const contSpec = document.getElementById('selContShipment')?.value || '';
      const lead = document.getElementById('inLeadTime')?.value.trim();
      const isCN = (window.cheDoHienTai === 'BG_CN');
      let line = isCN
        ? `The above rates are ${inc} ${port}.\n以上报价贸易条款为：${inc} ${port}。`
        : `The above rates are ${inc} ${port}.`;
      if (contSpec) {
        const m = contSpec.match(/^(\d+)x(20|40)RF$/i);
        if (m) {
          const nCont = parseInt(m[1], 10);
          const ft = m[2];
          const unitsPerCont = Math.max(1, parseFloat(document.getElementById('ordUnitsPerCont')?.value) || (ft === '20' ? 1000 : 1980));
          const totalCtns = Math.round(nCont * unitsPerCont);
          const padCont = String(nCont).padStart(2, '0');
          line += isCN
            ? `\nShipment Volume: ${padCont} x ${ft}'RF Container${nCont > 1 ? 's' : ''} (Approx. ${totalCtns.toLocaleString('en-US')} Cartons).\n装柜规模：${padCont} x ${ft}尺冷藏柜（约 ${totalCtns.toLocaleString('en-US')} 箱）。`
            : `\nShipment Volume: ${padCont} x ${ft}'RF Container${nCont > 1 ? 's' : ''} (Approx. ${totalCtns.toLocaleString('en-US')} Cartons).`;
        }
      }
      if (lead) {
        line += isCN
          ? `\nEstimated Lead Time: ${lead}.\n预计交货期：${lead}。`
          : `\nEstimated Lead Time: ${lead}.`;
      }
      const area = document.getElementById('inDieuKhoan');
      if (area) {
        area.value = area.value ? (area.value + '\n' + line) : line;
        window.dongBoPortVaoNoteGiaCuoc(false);
        updatePreview();
      }
    };

    function dongBoTrangThaiNutChonCont(activeCont) {
      document.querySelectorAll('.sp-preset-cont').forEach(btn => {
        const m = (btn.getAttribute('onclick') || '').match(/\((\d+)\)/);
        if (m) btn.classList.toggle('active', Number(m[1]) === Number(activeCont));
      });
    }

    function dongBoTongSoContGioHangXuongLogistics() {
      const ordContEl = document.getElementById('ordContCount');
      if (!ordContEl) return;
      if (window.gioHang && window.gioHang.length > 0) {
        const sumCont = window.gioHang.reduce((acc, it) => acc + Math.max(0.1, Number(it.soCont) || 1), 0);
        ordContEl.value = String(Number(sumCont.toFixed(2)));
      } else {
        const draftCont = Math.max(0.1, parseFloat(document.getElementById('inSoCont')?.value) || 1);
        ordContEl.value = String(draftCont);
      }
    }

    window.khiSuaTaySoContSP = function() {
      const n = Math.max(0.1, parseFloat(document.getElementById('inSoCont')?.value) || 1);
      dongBoTrangThaiNutChonCont(n);
      if (!window.gioHang || window.gioHang.length === 0) {
        const ordContEl = document.getElementById('ordContCount');
        if (ordContEl) ordContEl.value = String(n);
      }
      if (typeof window.tinhChiPhiLogisticsCaDon === 'function') window.tinhChiPhiLogisticsCaDon(true);
      if (typeof window.tinhGiaThanhNguyenLieu === 'function') window.tinhGiaThanhNguyenLieu(false);
    };

    window.doiSoContTrongGio = function(idx, delta) {
      const item = window.gioHang?.[idx];
      if (!item) return;
      const cur = Math.max(1, Math.round(Number(item.soCont) || 1));
      const next = Math.max(1, cur + delta);
      if (next === cur) return;
      item.soCont = next;
      duLieuDaThayDoiBoiNguoiDung = true;
      dongBoTongSoContGioHangXuongLogistics();
      if (typeof window.tinhChiPhiLogisticsCaDon === 'function') window.tinhChiPhiLogisticsCaDon(false);
      renderTable();
      updatePreview();
      const totalCtn = Math.round((Number(item.sl) || 0) * next);
      hienToast(`📦 Dòng #${idx + 1}: ${(Number(item.sl) || 0).toLocaleString('vi-VN')} × ${next} Cont = ${totalCtn.toLocaleString('vi-VN')} ${item.dvt}`);
    };

    window.chonNhanhSoContSanPham = function(numCont) {
      const n = Math.max(1, Number(numCont) || 1);
      const soContEl = document.getElementById('inSoCont');
      if (soContEl) soContEl.value = String(n);
      dongBoTrangThaiNutChonCont(n);

      const is20 = (document.getElementById('inVolumeType')?.value || '').includes('20RF');
      const shipSel = document.getElementById('selContShipment');
      if (shipSel) {
        const shipKey = `${n}x${is20 ? '20' : '40'}RF`;
        if (Array.from(shipSel.options).some(o => o.value === shipKey)) {
          shipSel.value = shipKey;
        }
      }

      // Nếu giỏ hàng đang có sẵn 1 sản phẩm và người dùng chưa gõ thêm SP mới -> cập nhật trực tiếp Số Cont cho SP trong giỏ để nhảy tiền PI ngay!
      const isTypingNewSp = Boolean(document.getElementById('inTenSP')?.value.trim()) && dangSuaGioIndex === -1;
      if (!isTypingNewSp && dangSuaGioIndex === -1 && window.gioHang && window.gioHang.length === 1) {
        window.gioHang[0].soCont = n;
        duLieuDaThayDoiBoiNguoiDung = true;
        dongBoTongSoContGioHangXuongLogistics();
        if (typeof window.tinhChiPhiLogisticsCaDon === 'function') window.tinhChiPhiLogisticsCaDon(true);
        renderTable();
        updatePreview();
        const sl1 = Number(window.gioHang[0].sl) || 0;
        hienToast(`📦 Đã đặt ${n} Cont (${sl1.toLocaleString('vi-VN')} × ${n} = ${Math.round(sl1 * n).toLocaleString('vi-VN')} ${window.gioHang[0].dvt})!`);
        return;
      }

      duLieuDaThayDoiBoiNguoiDung = true;
      dongBoTongSoContGioHangXuongLogistics();
      if (typeof window.tinhChiPhiLogisticsCaDon === 'function') window.tinhChiPhiLogisticsCaDon(true);
      if (typeof window.tinhGiaThanhNguyenLieu === 'function') window.tinhGiaThanhNguyenLieu(false);
      hienToast(`📦 Đã chọn ${n} Cont (SL 1 Cont giữ nguyên, tổng tiền PI sẽ tự nhân × ${n} Cont)!`);
    };

    window.taoDonMoi = function() {
      dangNapDuLieuDon = true;
      duLieuDaThayDoiBoiNguoiDung = false;
      window.gioHang = [];
      window.bomMaterialsList = [];
      window.orderLogisticsList = [];
      window.ordLogisticsEnabled = false;
      window.draftGiaAppliedOrderCostCur = 0;
      window.draftBaseGoodsPriceCur = undefined;
      window.savedA4CustomHtml = {};
      window.anCanhBaoXungDotDon();
      dangSuaGioIndex = -1;
      const maMoi = taoMaDonNgauNhienKhongTrung();
      sessionStorage.setItem('argon_active_ma_don', maMoi);

      document.getElementById('inKhach').value = '';
      document.getElementById('inLienHe').value = '';
      document.getElementById('inMa').value = maMoi;
      document.getElementById('inNgay').value = new Date().toLocaleDateString('vi-VN');
      if (document.getElementById('inDieuKhoan')) document.getElementById('inDieuKhoan').value = '';
      if (document.getElementById('inNotesRieng')) document.getElementById('inNotesRieng').value = '';
      if (document.getElementById('inSoCont')) document.getElementById('inSoCont').value = '1';
      if (document.getElementById('ordContCount')) document.getElementById('ordContCount').value = '1';
      dongBoTrangThaiNutChonCont(1);
      xoaAnhSpTam();
      xoaHieuUngConTroDongNghiep();
      if (typeof window.batTatKhungChiPhiCaDon === 'function') window.batTatKhungChiPhiCaDon(false, true);
      if (typeof window.renderDanhSachNguyenLieuBom === 'function') window.renderDanhSachNguyenLieuBom();
      if (typeof window.renderDanhSachChiPhiLogisticsDon === 'function') window.renderDanhSachChiPhiLogisticsDon();
      renderTable();
      updatePreview();
      dangNapDuLieuDon = false;
      dangKyLangNgheDonDangMoLive(maMoi);
      capNhatTrangThaiNutAutoCloud('Tự động lưu Cloud: BẬT', false);
      capNhatPresenceLenCloud(true);
      renderGiaoDienCongTacLive();
      hienToast(`✨ Đã tạo đơn mới [${maMoi}]!`);
    };

    // =====================================================
    // 5. LƯU ĐƠN HÀNG LÊN CLOUD FIRESTORE & ĐỒNG BỘ REALTIME 4-5 NGƯỜI
    // =====================================================
    window.luuVaoAppSheet = async function() {
      const maDon = document.getElementById('inMa')?.value.trim();
      if (!maDon) {
        hienToast("⚠️ Vui lòng nhập Số chứng từ (Mã đơn) trước khi lưu lên Cloud!");
        return;
      }

      const overlay = document.getElementById('loading-overlay');
      if (overlay) overlay.style.display = 'flex';

      const orderData = thuThapDuLieuDonHangHienTai();
      sessionStorage.setItem('argon_active_ma_don', maDon);

      try {
        await db.collection("DonHang").doc(maDon).set(orderData, { merge: true });
        const timeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        capNhatTrangThaiNutAutoCloud(`Đã lưu Cloud (${timeStr})`, false);
        hienToast(`✅ Đã lưu đơn [${maDon}] lên Cloud thành công!`);
      } catch (err) {
        console.error("Lỗi lưu Cloud:", err);
        hienToast("❌ Không thể lưu đơn lên Cloud: " + err.message);
      } finally {
        if (overlay) overlay.style.display = 'none';
      }
    };

    function capNhatGiaoDienDanhSachDon(arr) {
      const sel = document.getElementById('savedOrdersSelect');
      const peers = layDanhSachDongNghiepDangHoatDong();
      const liveOrderMap = {};
      peers.forEach(p => {
        if (p.activeOrderId && !liveOrderMap[p.activeOrderId]) liveOrderMap[p.activeOrderId] = p;
      });

      if (sel) {
        const curVal = sel.value;
        const opts = ['<option value="">-- Chọn đơn hàng lưu trên Cloud --</option>'];
        arr.forEach(item => {
          const labelMode = item.cheDo === 'BG_CN'
            ? (item.isPI ? 'PI EN-中文' : 'Quote EN-中文')
            : (item.cheDo === 'BG_EN' ? (item.isPI ? 'PI-EN' : 'Quote-EN') : (item.cheDo === 'XK' ? 'Xuất Kho' : 'BG-VN'));
          const livePeer = liveOrderMap[item.id];
          const livePrefix = livePeer ? `🟢 [ĐANG NHẬP: ${livePeer.displayName}] ` : '';
          opts.push(`<option value="${escapeHtml(item.id)}" ${item.id === curVal ? 'selected' : ''}>${escapeHtml(livePrefix)}[${escapeHtml(item.id)}] ${escapeHtml(item.tenKhach || '...')} (${labelMode})</option>`);
        });
        sel.innerHTML = opts.join('');
      }
      renderGiaoDienCongTacLive();
      renderKapellaDashboard();
    }

    window.taiDanhSachDonLuuApp = async function() {
      try {
        const snap = await db.collection("DonHang").get();
        window.masterCache.orders = {};
        const arr = [];
        snap.forEach(doc => {
          const d = doc.data();
          const id = doc.id;
          window.masterCache.orders[id] = d;
          arr.push({ id, ...d });
        });
        arr.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
        capNhatGiaoDienDanhSachDon(arr);
        return arr;
      } catch (err) {
        console.error("Lỗi tải danh sách đơn Cloud:", err);
        return [];
      }
    };

    window.currentDashboardModeFilter = 'ALL';
    window.locDonDashboardTheoLoai = function(mode = 'ALL') {
      window.currentDashboardModeFilter = mode;
      ['ALL', 'BG_VN', 'BG_EN', 'BG_CN', 'XK'].forEach(k => {
        document.getElementById('kpFilter_' + k)?.classList.toggle('active', k === mode);
      });
      window.renderKapellaDashboard();
    };

    window.renderKapellaDashboard = function() {
      const ordersObj = window.masterCache.orders || {};
      const allOrders = Object.values(ordersObj);
      allOrders.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

      const total = allOrders.length;
      const countOnlyEN = allOrders.filter(o => o.cheDo === 'BG_EN').length;
      const countCN = allOrders.filter(o => o.cheDo === 'BG_CN').length;
      const countEN = countOnlyEN + countCN;
      const countVN = allOrders.filter(o => o.cheDo !== 'BG_EN' && o.cheDo !== 'BG_CN').length;
      const countXK = allOrders.filter(o => o.cheDo === 'XK').length;
      const countBGVN = allOrders.filter(o => o.cheDo === 'BG_VN' || !o.cheDo).length;

      if (document.getElementById('kpTotalOrders')) document.getElementById('kpTotalOrders').innerText = total;
      if (document.getElementById('kpCountEN')) document.getElementById('kpCountEN').innerText = countEN;
      if (document.getElementById('kpCountVN')) document.getElementById('kpCountVN').innerText = countVN;

      const pctEN = total > 0 ? Math.round((countEN / total) * 100) : 0;
      const pctVN = total > 0 ? Math.round((countVN / total) * 100) : 0;
      if (document.getElementById('kpBarEN')) document.getElementById('kpBarEN').style.width = pctEN + '%';
      if (document.getElementById('kpBarVN')) document.getElementById('kpBarVN').style.width = pctVN + '%';

      const tbody = document.getElementById('kpRecentOrdersBody');
      const kw = (document.getElementById('kpSearchOrder')?.value || '').trim().toLowerCase();
      const modeFilter = window.currentDashboardModeFilter || 'ALL';

      if (tbody) {
        const filtered = allOrders.filter(o => {
          const oMode = o.cheDo || 'BG_VN';
          if (modeFilter !== 'ALL' && oMode !== modeFilter) return false;
          if (!kw) return true;
          return String(o.maDon || '').toLowerCase().includes(kw) || String(o.tenKhach || '').toLowerCase().includes(kw);
        });

        if (filtered.length === 0) {
          tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#94a3b8;padding:24px;">Không có chứng từ nào khớp điều kiện lọc</td></tr>';
        } else {
          const activePeers = layDanhSachDongNghiepDangHoatDong();
          const liveOrderPeers = {};
          activePeers.forEach(p => {
            if (p.activeOrderId && !liveOrderPeers[p.activeOrderId]) liveOrderPeers[p.activeOrderId] = p;
          });

          const rowsHtml = [];
          filtered.forEach(o => {
            const ma = o.maDon || '';
            const livePeer = liveOrderPeers[ma];
            const liveTag = livePeer
              ? `<div style="margin-top:4px;"><span style="display:inline-flex;align-items:center;gap:5px;background:#ecfdf5;color:#047857;border:1px solid #6ee7b7;padding:2px 7px;border-radius:99px;font-size:10.5px;font-weight:800;"><span class="sap-online-dot" style="width:6px;height:6px;"></span>${escapeHtml(livePeer.displayName)} đang nhập</span></div>`
              : '';

            let badge = `<span class="sap-status-badge sap-status-vn">${taoSapSvgIcon(SAP_PATHS.salesDoc, 'currentColor', '12px')} Báo Giá VN</span>`;
            if (o.cheDo === 'BG_CN') {
              badge = `<span class="sap-status-badge sap-status-cn">${taoSapSvgIcon(SAP_PATHS.translate, 'currentColor', '12px')} ${o.isPI ? 'PI (EN-中文)' : 'Quote (EN-中文)'}</span>`;
            } else if (o.cheDo === 'BG_EN') {
              badge = o.isPI
                ? `<span class="sap-status-badge sap-status-pi">${taoSapSvgIcon(SAP_PATHS.globe, 'currentColor', '12px')} Proforma Invoice</span>`
                : `<span class="sap-status-badge sap-status-en">${taoSapSvgIcon(SAP_PATHS.globe, 'currentColor', '12px')} Quotation EN</span>`;
            } else if (o.cheDo === 'XK') {
              badge = `<span class="sap-status-badge sap-status-xk">${taoSapSvgIcon(SAP_PATHS.shipping, 'currentColor', '12px')} Xuất Kho</span>`;
            }

            rowsHtml.push(`
              <tr>
                <td style="font-weight:800;color:var(--sap-brand);font-family:'72Mono','72',sans-serif;font-size:12.5px;">${escapeHtml(ma)}${liveTag}</td>
                <td>${badge}</td>
                <td>
                  <div style="font-weight:700;color:var(--sap-text);">${escapeHtml(o.tenKhach || '...')}</div>
                  <div style="color:var(--sap-muted);font-size:11px;">${(o.gioHang || []).length} mặt hàng</div>
                </td>
                <td style="color:var(--sap-text-secondary);font-weight:600;">${escapeHtml(o.ngayLap || '')}</td>
                <td style="text-align:right;white-space:nowrap;">
                  <button onclick="${livePeer ? `xemTrucTiepDonDangNhap('${escapeHtml(ma)}')` : `taiDonTuApp('${escapeHtml(ma)}')`}" class="sap-btn ${livePeer ? 'sap-btn-accept' : 'sap-btn-emphasized'}" style="height:29px;padding:0 11px;font-size:11.5px;margin-right:4px;">
                    ${taoSapSvgIcon(SAP_PATHS.openFolder, '#ffffff', '12px')} <span>${livePeer ? 'Xem Live' : 'Mở đơn'}</span>
                  </button>
                  <button onclick="xoaDonTrongApp('${escapeHtml(ma)}')" class="sap-btn sap-btn-reject" style="height:29px;padding:0 10px;font-size:11.5px;">
                    ${taoSapSvgIcon(SAP_PATHS.delete, 'currentColor', '12px')} <span>Xóa</span>
                  </button>
                </td>
              </tr>`);
          });
          tbody.innerHTML = rowsHtml.join('');
        }
      }

      if (currentMainTab === 'DASH') {
        const ctx = document.getElementById('kpOrderChart');
        if (ctx && typeof Chart !== 'undefined') {
          if (window.kpChartInstance) window.kpChartInstance.destroy();
          window.kpChartInstance = new Chart(ctx, {
            type: 'doughnut',
            data: {
              labels: ['Quote/PI (EN)', 'Quote/PI (EN-中文)', 'Báo Giá Nội Địa (VN)', 'Phiếu Xuất Kho'],
              datasets: [{
                data: (total === 0) ? [1, 1, 1, 1] : [countOnlyEN, countCN, countBGVN, countXK],
                backgroundColor: ['#256f3a', '#be123c', '#0070f2', '#e76500'],
                borderWidth: 2,
                borderColor: '#ffffff'
              }]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              cutout: '65%',
              plugins: {
                legend: {
                  position: 'bottom',
                  labels: { boxWidth: 12, padding: 14, font: { family: "'72', 'Plus Jakarta Sans', sans-serif", size: 11.5, weight: '600' } }
                }
              }
            }
          });
        }
      }
    };

    window.taiDonTuApp = function(maDonParam, imLang = false) {
      const maDon = maDonParam || document.getElementById('savedOrdersSelect')?.value;
      if (!maDon) {
        if (!imLang) hienToast("⚠️ Vui lòng chọn một đơn hàng trong danh sách Cloud!");
        return;
      }
      const d = window.masterCache.orders[maDon];
      if (!d) {
        if (!imLang) hienToast("❌ Không tìm thấy dữ liệu của đơn hàng này!");
        return;
      }

      dangNapDuLieuDon = true;
      duLieuDaThayDoiBoiNguoiDung = false;
      sessionStorage.setItem('argon_active_ma_don', d.maDon || maDon);

      if (document.getElementById('chkIsPI')) document.getElementById('chkIsPI').checked = !!d.isPI;
      if (document.getElementById('inTitleEN') && d.titleEN) document.getElementById('inTitleEN').value = d.titleEN;
      if (document.getElementById('inMa')) document.getElementById('inMa').value = d.maDon || maDon;
      const rawKhachLoad = (d.tenKhachRaw !== undefined) ? d.tenKhachRaw : (d.tenKhach === 'Khách hàng lẻ' ? '' : (d.tenKhach || ''));
      if (document.getElementById('inKhach')) document.getElementById('inKhach').value = rawKhachLoad;
      if (document.getElementById('inLienHe')) document.getElementById('inLienHe').value = d.lienHe || '';
      if (document.getElementById('inNgay')) document.getElementById('inNgay').value = d.ngayLap || '';
      if (document.getElementById('inPreparedBy')) document.getElementById('inPreparedBy').value = d.preparedBy || '';
      if (document.getElementById('inValidUntil')) document.getElementById('inValidUntil').value = d.validUntil || '';
      if (document.getElementById('inDiaDiemXK')) document.getElementById('inDiaDiemXK').value = d.diaDiemXK || '';
      if (document.getElementById('inBienSoXe')) document.getElementById('inBienSoXe').value = d.bienSoXe || '';
      if (document.getElementById('inDieuKhoan')) document.getElementById('inDieuKhoan').value = d.dieuKhoan || '';
      if (document.getElementById('inNotesRieng')) document.getElementById('inNotesRieng').value = d.notesRieng || '';
      if (document.getElementById('inEnNote')) document.getElementById('inEnNote').value = d.enNote || '';
      if (document.getElementById('inPaymentTerm')) document.getElementById('inPaymentTerm').value = d.paymentTerm || '';
      if (document.getElementById('inBankInfo')) document.getElementById('inBankInfo').value = d.bankInfo || '';
      if (document.getElementById('inCurrency') && d.currency) {
        document.getElementById('inCurrency').value = d.currency;
        window.lastSelectedCurrency = d.currency;
      }
      if (document.getElementById('inVolumeType') && d.volumeType) document.getElementById('inVolumeType').value = d.volumeType;
      if (document.getElementById('inEmailKhach')) document.getElementById('inEmailKhach').value = d.emailKhach || '';
      if (document.getElementById('inThongTinLienHeMail')) document.getElementById('inThongTinLienHeMail').value = d.thongTinLienHeMail || '';
      if (document.getElementById('inEmailSubject') && d.emailSubject !== undefined) document.getElementById('inEmailSubject').value = d.emailSubject;
      if (document.getElementById('inEmailBody') && d.emailBody !== undefined) document.getElementById('inEmailBody').value = d.emailBody;
      if (typeof d.showTotal === 'boolean' && document.getElementById('chkShowTotal')) document.getElementById('chkShowTotal').checked = d.showTotal;
      if (typeof d.showWords === 'boolean' && document.getElementById('chkShowWords')) document.getElementById('chkShowWords').checked = d.showWords;
      if (document.getElementById('chkShowVolume')) {
        document.getElementById('chkShowVolume').checked = (typeof d.showVolume === 'boolean') ? d.showVolume : true;
      }
      if (typeof d.showImage === 'boolean' && document.getElementById('chkShowImage')) document.getElementById('chkShowImage').checked = d.showImage;
      if (document.getElementById('chkShowBankInfo')) {
        document.getElementById('chkShowBankInfo').checked = (typeof d.showBankInfo === 'boolean') ? d.showBankInfo : Boolean(d.isPI && d.bankInfo);
      }
      if (d.pdfTheme && document.getElementById('pdfThemeSelect')) {
        document.getElementById('pdfThemeSelect').value = d.pdfTheme;
        window.doiGiaoDienPDF(d.pdfTheme, false);
      }
      if (d.docColor && /^#([0-9A-F]{3}){1,2}$/i.test(d.docColor)) {
        if (document.getElementById('liveColorPicker')) document.getElementById('liveColorPicker').value = d.docColor;
        if (document.getElementById('liveColorHex')) document.getElementById('liveColorHex').value = d.docColor.toUpperCase();
        if (typeof window.capNhatBienMauPhuA4 === 'function') {
          window.capNhatBienMauPhuA4(d.docColor);
        } else {
          document.documentElement.style.setProperty('--doc-primary', d.docColor);
        }
      }
      if (d.draftSp) {
        if (document.getElementById('inMaSPMoi')) document.getElementById('inMaSPMoi').value = d.draftSp.maSP || '';
        if (document.getElementById('inTenSP')) document.getElementById('inTenSP').value = d.draftSp.tenSP || '';
        if (document.getElementById('inDVT')) document.getElementById('inDVT').value = d.draftSp.dvt || 'CTN';
        if (document.getElementById('inSL')) document.getElementById('inSL').value = d.draftSp.sl || '1';
        if (document.getElementById('inSoCont')) document.getElementById('inSoCont').value = d.draftSp.soCont || '1';
        dongBoTrangThaiNutChonCont(parseFloat(d.draftSp.soCont) || 1);
        if (document.getElementById('inGia')) document.getElementById('inGia').value = d.draftSp.gia || '0';
        if (document.getElementById('inVAT') && d.draftSp.vat) document.getElementById('inVAT').value = d.draftSp.vat;
      }

      window.draftGiaAppliedOrderCostCur = Number(d.draftGiaAppliedOrderCostCur) || 0;
      window.gioHang = Array.isArray(d.gioHang) ? JSON.parse(JSON.stringify(d.gioHang)) : [];

      if (d.orderLogistics && typeof window.khoiPhucDuLieuLogisticsDonTuObject === 'function') {
        window.khoiPhucDuLieuLogisticsDonTuObject(d.orderLogistics, false);
      } else {
        window.orderLogisticsList = [];
        if (typeof window.batTatKhungChiPhiCaDon === 'function') window.batTatKhungChiPhiCaDon(false, true);
        if (typeof window.renderDanhSachChiPhiLogisticsDon === 'function') window.renderDanhSachChiPhiLogisticsDon();
      }

      if (d.bomCosting && typeof window.khoiPhucDuLieuBomTuObject === 'function') {
        window.khoiPhucDuLieuBomTuObject(d.bomCosting, false);
      } else {
        window.bomMaterialsList = [];
        if (typeof window.renderDanhSachNguyenLieuBom === 'function') window.renderDanhSachNguyenLieuBom();
      }

      // Khôi phục Logo & Watermark từ Master Data gắn với đơn hàng (nếu có)
      if (typeof d.logoSize === 'number') {
        window.doiKichThuocLogo(d.logoSize, true);
      }
      if (typeof d.wmOpacity === 'number') {
        window.wmOpacityPercent = d.wmOpacity;
        if (document.getElementById('wmOpacitySlider')) document.getElementById('wmOpacitySlider').value = d.wmOpacity;
        if (document.getElementById('wmOpacityLabel')) document.getElementById('wmOpacityLabel').innerText = d.wmOpacity + '%';
      }
      if (d.logoMasterId && window.masterCache.logo?.[d.logoMasterId]) {
        const logoSel = document.getElementById('logoMasterSelect');
        if (logoSel) logoSel.value = d.logoMasterId;
        window.chonLogoTuMaster(true);
      }
      if (d.wmMasterId && window.masterCache.watermark?.[d.wmMasterId]) {
        const wmSel = document.getElementById('wmMasterSelect');
        if (wmSel) wmSel.value = d.wmMasterId;
        window.chonWatermarkTuMaster(true);
      }

      window.anCanhBaoXungDotDon();
      window.savedA4CustomHtml = d.a4CustomHtml || {};
      window.chuyenManHinhKapella('STUDIO');
      window.doiCheDo(d.cheDo || 'BG_VN');

      // Khôi phục lại định dạng bôi đen (Font/Cỡ/Màu/In đậm) đã lưu trên Cloud
      if (d.a4CustomHtml) {
        window.apDungDinhDangA4TuyChinh(d.a4CustomHtml);
      }

      dangNapDuLieuDon = false;
      dangKyLangNgheDonDangMoLive(d.maDon || maDon);
      capNhatTrangThaiNutAutoCloud('Tự động lưu Cloud: BẬT', false);
      capNhatPresenceLenCloud(true);
      renderGiaoDienCongTacLive();

      // Nhắc nhẹ nếu đơn hàng vừa được phiên khác chỉnh sửa trong vòng 5 phút gần đây
      if (d.lastEditorSession && d.lastEditorSession !== window.currentClientSessionId && d.updatedAt) {
        const diffMs = Date.now() - new Date(d.updatedAt).getTime();
        if (diffMs >= 0 && diffMs < 5 * 60 * 1000 && !imLang) {
          hienToast(`ℹ️ Đơn [${maDon}] vừa được ${d.lastEditorSession} cập nhật cách đây ít phút.`);
          return;
        }
      }

      if (!imLang) hienToast(`📂 Đã mở đơn hàng [${maDon}] từ Cloud thành công!`);
    };

    window.xoaDonTrongApp = function(maDonParam) {
      const maDon = maDonParam || document.getElementById('savedOrdersSelect')?.value;
      if (!maDon) {
        hienToast("⚠️ Vui lòng chọn đơn hàng cần xóa!");
        return;
      }
      window.hienHopThoaiXacNhan(`Bạn có chắc chắn muốn xóa đơn hàng [${maDon}] khỏi Cloud không?`, async function() {
        try {
          await db.collection("DonHang").doc(maDon).delete();
          hienToast(`✅ Đã xóa đơn hàng [${maDon}] khỏi Cloud thành công!`);
        } catch (e) {
          hienToast("❌ Lỗi khi xóa đơn: " + e.message);
        }
      });
    };

    // =====================================================
    // 6. XUẤT FULL A4 PDF & GỬI MAIL KÈM PDF
    // =====================================================
    // =====================================================
    // CHUẨN HÓA ẢNH SẢN PHẨM & LOGO TRƯỚC KHI XUẤT PDF (KHÔNG BAO GIỜ BỊ MÉO ẢNH)
    // =====================================================
    async function chuanHoaAnhKhongMeoChoPDF(cloneRoot) {
      const waitImg = (imgEl) => new Promise(resolve => {
        if (!imgEl || !imgEl.src) return resolve();
        if (imgEl.complete && imgEl.naturalWidth > 0) return resolve();
        imgEl.onload = () => resolve();
        imgEl.onerror = () => resolve();
        setTimeout(resolve, 1500);
      });

      // 1. Cắt ảnh sản phẩm đúng chuẩn object-fit: cover ở độ phân giải 3x (160x145 -> 480x435)
      const prodImgs = Array.from(cloneRoot.querySelectorAll('img.pdf-product-img'));
      for (const img of prodImgs) {
        await waitImg(img);
        const natW = img.naturalWidth;
        const natH = img.naturalHeight;
        if (!natW || !natH) continue;

        const targetW = img.clientWidth || 160;
        const targetH = img.clientHeight || 145;
        const dpr = 3;

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(targetW * dpr);
        canvas.height = Math.round(targetH * dpr);
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Nền trắng sạch & tính tỷ lệ cắt giữa chuẩn object-fit: cover
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const srcRatio = natW / natH;
        const dstRatio = targetW / targetH;
        let sx = 0, sy = 0, sw = natW, sh = natH;
        if (srcRatio > dstRatio) {
          sw = natH * dstRatio;
          sx = (natW - sw) / 2;
        } else {
          sh = natW / dstRatio;
          sy = (natH - sh) / 2;
        }

        try {
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          img.src = canvas.toDataURL('image/jpeg', 0.96);
          img.style.setProperty('width', targetW + 'px', 'important');
          img.style.setProperty('height', targetH + 'px', 'important');
          img.style.setProperty('object-fit', 'fill', 'important');
        } catch (e) {
          console.warn('Không thể chuẩn hóa ảnh SP cho PDF:', e);
        }
      }

      // 2. Giữ nguyên tỷ lệ gốc & đúng kích thước người dùng đã chỉnh cho Logo Công ty khi xuất PDF
      const logoImg = cloneRoot.querySelector('#sysLogo');
      const liveLogo = document.getElementById('sysLogo');
      if (logoImg && logoImg.src && logoImg.style.display !== 'none') {
        await waitImg(logoImg);
        const natW = logoImg.naturalWidth;
        const natH = logoImg.naturalHeight;
        if (natW > 0 && natH > 0) {
          const desiredH = Math.max(48, Math.min(220, Number(window.logoSizePx) || (liveLogo && liveLogo.offsetHeight) || 100));
          const maxW = 380;
          const scale = Math.min(maxW / natW, desiredH / natH);
          const finalW = Math.max(1, Math.round(natW * scale));
          const finalH = Math.max(1, Math.round(natH * scale));
          logoImg.style.setProperty('width', finalW + 'px', 'important');
          logoImg.style.setProperty('height', finalH + 'px', 'important');
          logoImg.style.setProperty('max-width', 'none', 'important');
          logoImg.style.setProperty('max-height', 'none', 'important');
          logoImg.style.setProperty('object-fit', 'fill', 'important');
        }
      }
    }

    window.luuCheDoTrangPDF = function(modeVal) {
      try { localStorage.setItem('argon_pdf_page_fit', modeVal || 'fit-1-page'); } catch (e) {}
    };

    window.xuatPDF = async function(khongTaiXuong = false) {
      damBaoHienThiWebsiteCongTy();
      const paper = document.getElementById('a4Paper');
      const wmImg = document.getElementById('watermarkImg');
      const overlay = document.getElementById('loading-overlay');

      if (!paper) {
        hienToast("❌ Không tìm thấy khung giấy A4!");
        return null;
      }

      if (overlay) {
        overlay.style.display = 'flex';
        overlay.style.background = 'rgba(15, 23, 42, 0.92)';
        overlay.style.zIndex = '99999';
      }

      const maDon = document.getElementById('inMa')?.value.trim() || 'BAO-GIA';
      const safeFileBase = maDon.replace(/[\\/:*?"<>|]+/g, '_');
      const fileName = `${safeFileBase}.pdf`;
      const fitMode = document.getElementById('pdfPageFitSelect')?.value || 'fit-1-page';
      const isFitOnePage = (fitMode !== 'multi-page');
      const pdfScale = 2;

      const compPaper = window.getComputedStyle(paper);
      let paperBgHex = '#ffffff';
      const rawBg = compPaper.backgroundColor || '';
      const rgbMatch = rawBg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (rgbMatch && (rgbMatch[4] === undefined || parseFloat(rgbMatch[4]) > 0.05)) {
        paperBgHex = '#' + [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
          .map(n => Math.max(0, Math.min(255, parseInt(n, 10) || 0)).toString(16).padStart(2, '0'))
          .join('');
      }
      const paperBgImg = compPaper.backgroundImage || 'none';

      document.body.classList.add('pdf-fontmetrics-fix');
      const tempStage = document.createElement('div');
      tempStage.id = 'sapPdfExportTempStage';
      tempStage.style.cssText = `position:fixed; top:0; left:0; width:794px; background:${paperBgHex}; z-index:99990; margin:0; padding:0; overflow:visible; pointer-events:none; line-height:normal;`;

      const clonePaper = paper.cloneNode(true);
      clonePaper.removeAttribute('contenteditable');
      clonePaper.classList.add('pdf-exporting-mode');
      clonePaper.style.cssText = `width:794px !important; min-width:794px !important; max-width:794px !important; min-height:0px !important; height:auto !important; overflow:visible !important; margin:0 !important; transform:none !important; box-shadow:none !important; border-radius:0 !important; position:relative !important; left:0 !important; top:0 !important; background-color:${paperBgHex} !important; background-image:${paperBgImg} !important;`;

      // Gỡ bỏ vật lý 100% nút kéo xanh & nhãn 100px của Logo trên bản clone trước khi chụp PDF
      clonePaper.querySelectorAll('.a4-logo-handle, .a4-logo-size-badge').forEach(el => el.remove());
      const cloneLogoWrap = clonePaper.querySelector('#a4LogoWrap');
      if (cloneLogoWrap) {
        cloneLogoWrap.classList.remove('is-selected', 'is-resizing', 'has-logo');
        cloneLogoWrap.style.setProperty('outline', 'none', 'important');
      }

      const cloneWm = clonePaper.querySelector('#watermarkImg');
      if (cloneWm) cloneWm.style.setProperty('display', 'none', 'important');

      tempStage.appendChild(clonePaper);
      document.body.appendChild(tempStage);

      if (document.fonts && document.fonts.ready) {
        try { await document.fonts.ready; } catch (e) {}
      }

      // Chiều cao chuẩn 1 trang A4 tại khổ cố định 794px (= 210mm của html2pdf, tuyệt đối không lệch lề trái/phải)
      const baseMaxH = Math.floor(((794 * pdfScale * 297) / 210) / pdfScale) - 1; // 1121px
      let lockedSinglePageH = 0;

      let naturalH = Math.ceil(clonePaper.getBoundingClientRect().height || clonePaper.scrollHeight);
      if (isFitOnePage && naturalH > baseMaxH) {
        clonePaper.classList.add('pdf-compact-fit');
      }

      // Chuẩn hóa ảnh SP & Logo sắc nét 3x trước khi tính tỷ lệ khung cuối
      await chuanHoaAnhKhongMeoChoPDF(clonePaper);
      naturalH = Math.ceil(clonePaper.getBoundingClientRect().height || clonePaper.scrollHeight);

      if (isFitOnePage) {
        if (naturalH > baseMaxH) {
          // Giữ nguyên clonePaper = 794px x 1121px (khớp 100% khung 210mm của html2pdf không bao giờ lệch trang),
          // thu phóng đồng tỷ lệ lớp nội dung bên trong (width = innerW / s, scale = s) để vừa khít 100% không mất chữ cuối trang
          const innerW = clonePaper.clientWidth || 794;
          const footerBarReserve = clonePaper.classList.contains('theme-dark-banner') ? 28 : 0;
          const availH = baseMaxH - footerBarReserve;

          const scaleWrap = document.createElement('div');
          scaleWrap.className = 'pdf-inner-scale-wrap';
          const topAccentEl = clonePaper.querySelector('.a4-top-accent');
          const contentBodyEl = clonePaper.querySelector('.a4-content-body');
          if (topAccentEl) scaleWrap.appendChild(topAccentEl);
          if (contentBodyEl) scaleWrap.appendChild(contentBodyEl);
          clonePaper.insertBefore(scaleWrap, clonePaper.firstChild);

          let s = Math.min(1, (availH - 2) / Math.max(1, naturalH));
          for (let i = 0; i < 5; i++) {
            const preW = Math.round(innerW / s);
            scaleWrap.style.cssText = `width:${preW}px !important; min-height:0px !important; height:auto !important; display:flex !important; flex-direction:column !important; margin:0 !important; padding:0 !important; transform:none !important;`;
            const preH = Math.ceil(scaleWrap.getBoundingClientRect().height || scaleWrap.scrollHeight);
            if (preH * s <= availH) {
              const idealS = Math.min(1, (availH - 2) / Math.max(1, preH));
              if (idealS > s + 0.012) {
                s = idealS;
                continue;
              }
              break;
            }
            s = Math.max(0.54, (availH - 3) / Math.max(1, preH));
          }

          const finalPreW = Math.round(innerW / s);
          const finalPreMinH = Math.floor((availH - 2) / s);
          scaleWrap.style.cssText = `width:${finalPreW}px !important; min-height:${finalPreMinH}px !important; display:flex !important; flex-direction:column !important; margin:0 !important; padding:0 !important; transform:scale(${s.toFixed(4)}) !important; transform-origin:top left !important;`;
        }

        lockedSinglePageH = baseMaxH;
        clonePaper.style.setProperty('min-height', baseMaxH + 'px', 'important');
        clonePaper.style.setProperty('height', baseMaxH + 'px', 'important');
        clonePaper.style.setProperty('max-height', baseMaxH + 'px', 'important');
        clonePaper.style.setProperty('overflow', 'hidden', 'important');
      } else {
        if (naturalH <= baseMaxH + 11) {
          lockedSinglePageH = baseMaxH;
          clonePaper.style.setProperty('min-height', baseMaxH + 'px', 'important');
          clonePaper.style.setProperty('height', baseMaxH + 'px', 'important');
          clonePaper.style.setProperty('max-height', baseMaxH + 'px', 'important');
          clonePaper.style.setProperty('overflow', 'hidden', 'important');
        } else {
          clonePaper.style.setProperty('min-height', baseMaxH + 'px', 'important');
        }
      }

      await new Promise(r => setTimeout(r, 80));

      try {
        const opt = {
          margin: 0,
          filename: fileName,
          image: { type: 'jpeg', quality: 0.98 },
          pagebreak: isFitOnePage
            ? { mode: [] }
            : {
                mode: ['css', 'legacy'],
                avoid: ['tr', '.terms-block', '.signatures-single-container', '.signatures-xk-container', '.amount-in-words-box']
              },
          html2canvas: {
            scale: pdfScale,
            useCORS: true,
            allowTaint: true,
            backgroundColor: paperBgHex,
            scrollX: 0,
            scrollY: 0,
            width: 794,
            windowWidth: 794,
            ...(lockedSinglePageH > 0 ? { height: lockedSinglePageH } : {}),
            onclone: function(clonedDoc) {
              if (clonedDoc && clonedDoc.documentElement) {
                clonedDoc.documentElement.style.setProperty('height', 'auto', 'important');
                clonedDoc.documentElement.style.setProperty('overflow', 'visible', 'important');
                clonedDoc.documentElement.style.setProperty('line-height', 'normal', 'important');
              }
              if (clonedDoc && clonedDoc.body) {
                clonedDoc.body.style.setProperty('display', 'block', 'important');
                clonedDoc.body.style.setProperty('height', 'auto', 'important');
                clonedDoc.body.style.setProperty('overflow', 'visible', 'important');
                clonedDoc.body.style.setProperty('line-height', 'normal', 'important');
                clonedDoc.body.style.setProperty('background', paperBgHex, 'important');
              }
            }
          },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };

        const worker = html2pdf().set(opt).from(clonePaper).toPdf();
        const pdf = await worker.get('pdf');

        // Khóa cứng đúng 1 trang tuyệt đối khi đang bật chế độ Gọn 1 trang A4
        if (lockedSinglePageH > 0 && pdf.internal.getNumberOfPages() > 1) {
          while (pdf.internal.getNumberOfPages() > 1) {
            pdf.deletePage(pdf.internal.getNumberOfPages());
          }
        }

        const wmSrc = window.processedWatermarkBase64 || (wmImg && wmImg.src && wmImg.src.startsWith('data:image') ? wmImg.src : '');
        if (wmSrc) {
          const totalPages = pdf.internal.getNumberOfPages();
          const pageW = pdf.internal.pageSize.getWidth();
          const pageH = pdf.internal.pageSize.getHeight();
          const tempImg = new Image();
          await new Promise(res => { tempImg.onload = res; tempImg.onerror = res; tempImg.src = wmSrc; });
          const wmW = 125;
          const ratio = (tempImg.width && tempImg.height) ? (tempImg.height / tempImg.width) : 1;
          const wmH = Math.min(160, Math.round(wmW * ratio));
          const xPos = (pageW - wmW) / 2;
          const yPos = (pageH - wmH) / 2;

          for (let i = 1; i <= totalPages; i++) {
            pdf.setPage(i);
            pdf.addImage(wmSrc, 'PNG', xPos, yPos, wmW, wmH, undefined, 'FAST');
          }
        }

        const pdfBlob = pdf.output('blob');

        if (!khongTaiXuong) {
          const blobUrl = URL.createObjectURL(pdfBlob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);
          hienToast("✅ Đã tải xuống file PDF: " + fileName);
        }

        return pdfBlob;
      } catch (err) {
        hienToast("❌ Lỗi khi tải PDF: " + err.message);
        return null;
      } finally {
        document.body.classList.remove('pdf-fontmetrics-fix');
        if (tempStage && tempStage.parentNode) {
          tempStage.parentNode.removeChild(tempStage);
        }
        if (overlay) overlay.style.display = 'none';
      }
    };

    window.guiEmailChoKhachHang = async function() {
      const email = document.getElementById('inEmailKhach')?.value.trim();
      if (!email) {
        hienToast("⚠️ Vui lòng nhập địa chỉ Email khách hàng ở mục số 4!");
        document.getElementById('inEmailKhach')?.focus();
        return;
      }

      if (!document.getElementById('inEmailSubject')?.value.trim() || !document.getElementById('inEmailBody')?.value.trim()) {
        window.datLaiNoiDungMacDinh(false);
      }

      const subject = document.getElementById('inEmailSubject')?.value.trim() || 'Official Quotation';
      const bodyMsg = document.getElementById('inEmailBody')?.value.trim() || '';
      const maDon = document.getElementById('inMa')?.value.trim() || 'BAO-GIA';
      const fileName = `${maDon.replace(/[\\/:*?"<>|]+/g, '_')}.pdf`;
      const selectedApp = document.getElementById('inMailAppSelect')?.value || 'SHARE_PDF';

      await window.copyTextToClipboard(email);

      if (selectedApp === 'SHARE_PDF') {
        const pdfBlob = await window.xuatPDF(true);
        if (!pdfBlob) return;

        await window.copyTextToClipboard(email);

        const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });
        const canShareFile = !!(navigator.canShare && navigator.canShare({ files: [pdfFile] }));

        if (canShareFile) {
          const fullTextForIOS = `${subject}\n\n${bodyMsg}`;
          const shareData = {
            files: [pdfFile],
            title: subject,
            text: fullTextForIOS
          };

          try {
            hienToast(`📋 Đã Copy sẵn người nhận: ${email} — Chạm ô "Tới:" và bấm Dán!`);
            await navigator.share(shareData);
            return;
          } catch (err) {
            if (err.name === 'AbortError') return;
            const modal = document.getElementById('quickShareConfirmModal');
            const infoText = document.getElementById('quickShareInfoText');
            const btnNow = document.getElementById('btnTriggerNativeShareNow');
            if (modal && btnNow) {
              if (infoText) {
                infoText.innerHTML = `Đã đính kèm <b>${escapeHtml(fileName)}</b> &amp; Chủ đề chuẩn.<br>📋 Đã Copy sẵn Email: <b style="color:#0064d9;">${escapeHtml(email)}</b><br><span style="font-size:11px;color:#d97706;">(Khi cửa sổ Thư Mới hiện lên, bạn chỉ cần chạm ô <b>Tới:</b> rồi bấm <b>Dán / Paste</b>)</span>`;
              }
              btnNow.onclick = async function() {
                modal.style.display = 'none';
                await window.copyTextToClipboard(email);
                try {
                  await navigator.share(shareData);
                } catch (e) {}
              };
              modal.style.display = 'flex';
              return;
            }
          }
        } else {
          const blobUrl = URL.createObjectURL(pdfBlob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyMsg)}`;
          return;
        }
      }

      await window.xuatPDF(false);

      if (selectedApp === 'OUTLOOK_APP') {
        window.location.href = `ms-outlook://compose?to=${encodeURIComponent(email)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyMsg)}`;
      } else if (selectedApp === 'GMAIL_APP') {
        window.location.href = `googlegmail:///co?to=${encodeURIComponent(email)}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyMsg)}`;
      } else if (selectedApp === 'MAILTO_DEFAULT') {
        window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyMsg)}`;
      } else {
        const gmailWebUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyMsg)}`;
        window.open(gmailWebUrl, '_blank');
      }
    };

    // =====================================================
    // 7. QUẢN LÝ MASTER DATA (BATCH RENDER & REALTIME SYNC)
    // =====================================================
    window.themSanPhamNhanh = async function() {
      const maSP = document.getElementById('qtMaSP')?.value.trim();
      const tenSP = document.getElementById('qtTenSP')?.value.trim();
      const moTaSP = document.getElementById('qtMoTaSP')?.value.trim() || '';
      const dvt = document.getElementById('qtDVT')?.value.trim() || 'CTN';
      const gia = parseFloat(document.getElementById('qtGia')?.value) || 0;
      const anhSP = window.currentMasterSpImageBase64 || (dangSuaSPId && window.masterCache.sp[dangSuaSPId]?.anhSP) || '';

      if (!maSP || !tenSP) {
        hienToast("⚠️ Vui lòng nhập đầy đủ Mã SP và Tên Sản Phẩm!");
        return;
      }

      try {
        const isEdit = !!dangSuaSPId;
        if (dangSuaSPId && dangSuaSPId !== maSP) {
          await db.collection("Database").doc(dangSuaSPId).delete();
        }
        await db.collection("Database").doc(maSP).set({
          maSP, tenSP, moTaSP, dvt, gia, anhSP,
          updatedAt: new Date().toISOString()
        }, { merge: true });

        huySuaSP();
        hienToast(isEdit ? `✅ Đã cập nhật sản phẩm [${maSP}] thành công!` : `✅ Đã thêm sản phẩm [${maSP}] thành công!`);
      } catch (err) {
        hienToast("❌ Lỗi: " + err.message);
      }
    };

    window.suaSanPham = function(docId) {
      const d = window.masterCache.sp[docId];
      if (!d) return;
      dangSuaSPId = docId;
      document.getElementById('qtMaSP').value = d.maSP || docId;
      document.getElementById('qtTenSP').value = d.tenSP || '';
      document.getElementById('qtMoTaSP').value = d.moTaSP || '';
      document.getElementById('qtDVT').value = d.dvt || 'CTN';
      document.getElementById('qtGia').value = d.gia || 0;
      window.currentMasterSpImageBase64 = d.anhSP || '';

      const img = document.getElementById('qtPreviewSP');
      if (img) {
        if (d.anhSP) { img.src = d.anhSP; img.style.display = 'block'; }
        else { img.src = ''; img.style.display = 'none'; }
      }

      document.getElementById('titleFormSP').innerText = "Đang Sửa SP: " + (d.maSP || docId);
      document.getElementById('btnSaveSP').innerText = "Cập Nhật Sản Phẩm";
      document.getElementById('btnCancelSP').style.display = 'inline-flex';
      document.getElementById('qtTenSP').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    window.huySuaSP = function() {
      dangSuaSPId = null;
      window.currentMasterSpImageBase64 = '';
      document.getElementById('qtMaSP').value = '';
      document.getElementById('qtTenSP').value = '';
      document.getElementById('qtMoTaSP').value = '';
      document.getElementById('qtDVT').value = 'CTN';
      document.getElementById('qtGia').value = '0';
      if (document.getElementById('qtFileSP')) document.getElementById('qtFileSP').value = '';
      if (document.getElementById('qtPreviewSP')) {
        document.getElementById('qtPreviewSP').src = '';
        document.getElementById('qtPreviewSP').style.display = 'none';
      }
      document.getElementById('titleFormSP').innerText = "Thêm Sản Phẩm Mới";
      document.getElementById('btnSaveSP').innerText = "Lưu Sản Phẩm";
      document.getElementById('btnCancelSP').style.display = 'none';
    };

    window.themKhachHangNhanh = async function() {
      const tenKH = document.getElementById('qtTenKH')?.value.trim();
      const infoKH = document.getElementById('qtInfoKH')?.value.trim() || '';
      if (!tenKH) { hienToast("⚠️ Vui lòng nhập Tên Khách Hàng!"); return; }

      try {
        const isEdit = !!dangSuaKHId;
        if (dangSuaKHId) {
          await db.collection("KhachHang").doc(dangSuaKHId).set({ tenKH, infoKH, updatedAt: new Date().toISOString() }, { merge: true });
        } else {
          await db.collection("KhachHang").add({ tenKH, infoKH, createdAt: new Date().toISOString() });
        }
        huySuaKH();
        hienToast(isEdit ? `✅ Đã cập nhật khách hàng [${tenKH}] thành công!` : `✅ Đã thêm khách hàng [${tenKH}] thành công!`);
      } catch (e) { hienToast("❌ Lỗi: " + e.message); }
    };

    window.suaKhachHang = function(docId) {
      const d = window.masterCache.kh[docId];
      if (!d) return;
      dangSuaKHId = docId;
      document.getElementById('qtTenKH').value = d.tenKH || '';
      document.getElementById('qtInfoKH').value = d.infoKH || '';
      document.getElementById('titleFormKH').innerText = "Đang Sửa Khách Hàng";
      document.getElementById('btnSaveKH').innerText = "Cập Nhật Khách Hàng";
      document.getElementById('btnCancelKH').style.display = 'inline-flex';
      document.getElementById('qtTenKH').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    window.huySuaKH = function() {
      dangSuaKHId = null;
      document.getElementById('qtTenKH').value = '';
      document.getElementById('qtInfoKH').value = '';
      document.getElementById('titleFormKH').innerText = "Thêm Khách Hàng (CRM)";
      document.getElementById('btnSaveKH').innerText = "Lưu Khách Hàng";
      document.getElementById('btnCancelKH').style.display = 'none';
    };

    window.themBankNhanh = async function() {
      const bankName = document.getElementById('qtBankName')?.value.trim();
      const accName = document.getElementById('qtAccName')?.value.trim() || '';
      const accNo = document.getElementById('qtAccNo')?.value.trim();
      const swift = document.getElementById('qtSwift')?.value.trim() || '';
      if (!bankName || !accNo) { hienToast("⚠️ Vui lòng nhập Tên ngân hàng và Số tài khoản!"); return; }

      try {
        const isEdit = !!dangSuaBankId;
        if (dangSuaBankId) {
          await db.collection("DM_Bank").doc(dangSuaBankId).set({ bankName, accName, accNo, swift, updatedAt: new Date().toISOString() }, { merge: true });
        } else {
          await db.collection("DM_Bank").add({ bankName, accName, accNo, swift, createdAt: new Date().toISOString() });
        }
        huySuaBank();
        hienToast(isEdit ? `✅ Đã cập nhật ngân hàng [${bankName}] thành công!` : `✅ Đã thêm ngân hàng [${bankName}] thành công!`);
      } catch (e) { hienToast("❌ Lỗi: " + e.message); }
    };

    window.suaBank = function(docId) {
      const d = window.masterCache.bank[docId];
      if (!d) return;
      dangSuaBankId = docId;
      document.getElementById('qtBankName').value = d.bankName || '';
      document.getElementById('qtAccName').value = d.accName || '';
      document.getElementById('qtAccNo').value = d.accNo || '';
      document.getElementById('qtSwift').value = d.swift || '';
      document.getElementById('titleFormBank').innerText = "Đang Sửa Ngân Hàng";
      document.getElementById('btnSaveBank').innerText = "Cập Nhật Ngân Hàng";
      document.getElementById('btnCancelBank').style.display = 'inline-flex';
      document.getElementById('qtBankName').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    window.huySuaBank = function() {
      dangSuaBankId = null;
      document.getElementById('qtBankName').value = '';
      document.getElementById('qtAccName').value = '';
      document.getElementById('qtAccNo').value = '';
      document.getElementById('qtSwift').value = '';
      document.getElementById('titleFormBank').innerText = "Thêm Ngân Hàng T/T";
      document.getElementById('btnSaveBank').innerText = "Lưu Ngân Hàng";
      document.getElementById('btnCancelBank').style.display = 'none';
    };

    // Các hàm kết xuất Batch DOM cho từng bảng Master (không làm giật giao diện khi 4-5 người cùng thao tác)
    function renderBangSanPhamMaster(spSnap) {
      window.masterCache.sp = {};
      const spSelect = document.getElementById('spSelect');
      const tableSP = document.querySelector('#tableHistorySP tbody');
      const curSpVal = spSelect?.value || '';

      const opts = ['<option value="">-- Chọn sản phẩm từ Database --</option>'];
      const rows = [];

      spSnap.forEach(doc => {
        const d = doc.data();
        const docId = doc.id;
        const ma = d.maSP || docId;
        const ten = d.tenSP || '';
        const moTa = d.moTaSP || d.moTa || d.chiTiet || '';
        const dvt = d.dvt || 'CTN';
        const gia = Number(d.gia) || 0;
        const anhSP = d.anhSP || '';

        window.masterCache.sp[docId] = { docId, maSP: ma, tenSP: ten, moTaSP: moTa, dvt, gia, anhSP };

        opts.push(`<option value="${escapeHtml(docId)}" ${docId === curSpVal ? 'selected' : ''}>[${escapeHtml(ma)}] ${escapeHtml(ten)} — ${gia.toLocaleString('vi-VN')} (${escapeHtml(dvt)})</option>`);
        rows.push(`
          <tr>
            <td>
              <div style="display:flex;gap:9px;align-items:flex-start;">
                ${anhSP ? `<img src="${anhSP}" loading="lazy" style="width:46px;height:46px;object-fit:cover;border-radius:6px;border:1px solid #cbd5e1;background:#fff;flex-shrink:0;">` : ''}
                <div>
                  <div style="font-weight:700; color:var(--sap-text);">[${escapeHtml(ma)}] ${escapeHtml(ten)}</div>
                  ${moTa ? `<div style="color:var(--sap-text-secondary); font-size:11px; white-space:pre-line; margin-top:3px;">${escapeHtml(moTa)}</div>` : `<div style="color:#94a3b8; font-size:11px; font-style:italic;">Chưa có mô tả chi tiết</div>`}
                </div>
              </div>
            </td>
            <td style="font-weight:700; color:var(--sap-success); white-space:nowrap;">
              ${gia.toLocaleString('vi-VN')}<br><span style="font-size:11px; color:var(--sap-muted); font-weight:600;">ĐVT: ${escapeHtml(dvt)}</span>
            </td>
            <td style="text-align:right; white-space:nowrap;">
              <button onclick="suaSanPham('${escapeHtml(docId)}')" style="background:var(--sap-brand-light); color:var(--sap-brand); border:1px solid var(--sap-brand-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; margin-right:3px;">Sửa</button>
              <button onclick="xoaFirestore('Database', '${escapeHtml(docId)}', 'sản phẩm')" style="background:var(--sap-error-bg); color:var(--sap-error); border:1px solid var(--sap-error-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">Xóa</button>
            </td>
          </tr>`);
      });

      if (rows.length === 0) {
        rows.push('<tr><td colspan="3" style="text-align:center;color:#94a3b8;padding:18px;">Chưa có sản phẩm nào trong Database</td></tr>');
      }

      if (spSelect) spSelect.innerHTML = opts.join('');
      if (tableSP) tableSP.innerHTML = rows.join('');
      const kwSP = document.getElementById('searchMasterSP')?.value || '';
      if (kwSP) window.locBangMasterNoiBo('tableHistorySP', kwSP);
      capNhatChiSoMasterCount();
    }

    function renderBangKhachHangMaster(khSnap) {
      window.masterCache.kh = {};
      const khSelect = document.getElementById('khSelect');
      const tableKH = document.querySelector('#tableHistoryKH tbody');
      const curKhVal = khSelect?.value || '';

      const opts = ['<option value="">-- Chọn khách hàng lưu sẵn --</option>'];
      const rows = [];

      khSnap.forEach(doc => {
        const d = doc.data();
        const docId = doc.id;
        const ten = d.tenKH || d.tenKhachHang || d.name || docId;
        const info = d.infoKH || d.lienHe || d.thongTin || '';

        window.masterCache.kh[docId] = { docId, tenKH: ten, infoKH: info };

        opts.push(`<option value="${escapeHtml(docId)}" ${docId === curKhVal ? 'selected' : ''}>${escapeHtml(ten)}</option>`);
        rows.push(`
          <tr>
            <td>
              <div style="font-weight:700; color:var(--sap-brand);">${escapeHtml(ten)}</div>
              ${info ? `<div style="color:var(--sap-text-secondary); font-size:11px; white-space:pre-line; margin-top:3px;">${escapeHtml(info)}</div>` : `<div style="color:#94a3b8; font-size:11px; font-style:italic;">Chưa có thông tin liên hệ</div>`}
            </td>
            <td style="text-align:right; white-space:nowrap;">
              <button onclick="suaKhachHang('${escapeHtml(docId)}')" style="background:var(--sap-brand-light); color:var(--sap-brand); border:1px solid var(--sap-brand-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; margin-right:3px;">Sửa</button>
              <button onclick="xoaFirestore('KhachHang', '${escapeHtml(docId)}', 'khách hàng')" style="background:var(--sap-error-bg); color:var(--sap-error); border:1px solid var(--sap-error-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">Xóa</button>
            </td>
          </tr>`);
      });

      if (rows.length === 0) {
        rows.push('<tr><td colspan="2" style="text-align:center;color:#94a3b8;padding:18px;">Chưa có khách hàng nào trong CRM</td></tr>');
      }

      if (khSelect) khSelect.innerHTML = opts.join('');
      if (tableKH) tableKH.innerHTML = rows.join('');
      const kwKH = document.getElementById('searchMasterKH')?.value || '';
      if (kwKH) window.locBangMasterNoiBo('tableHistoryKH', kwKH);
      capNhatChiSoMasterCount();
    }

    function renderBangBankMaster(bankSnap) {
      window.masterCache.bank = {};
      const bankSelect = document.getElementById('bankSelect');
      const tableBank = document.querySelector('#tableHistoryBank tbody');
      const curBankVal = bankSelect?.value || '';

      const opts = ['<option value="">-- Chọn Bank từ Database --</option>'];
      const rows = [];

      bankSnap.forEach(doc => {
        const d = doc.data();
        const docId = doc.id;
        const bName = d.bankName || d.tenBank || '';
        const accName = d.accName || d.tenTaiKhoan || '';
        const accNo = d.accNo || d.soTaiKhoan || '';
        const swift = d.swift || d.swiftCode || '';

        window.masterCache.bank[docId] = { docId, bankName: bName, accName, accNo, swift };

        opts.push(`<option value="${escapeHtml(docId)}" ${docId === curBankVal ? 'selected' : ''}>${escapeHtml(bName)} — A/C: ${escapeHtml(accNo)}</option>`);
        rows.push(`
          <tr>
            <td>
              <div style="font-weight:700; color:var(--sap-warning);">${escapeHtml(bName)}</div>
              <div style="color:var(--sap-text); font-size:11.5px; margin-top:2px;"><b>Chủ TK:</b> ${escapeHtml(accName || '---')}</div>
              <div style="color:var(--sap-text); font-size:11.5px;"><b>Số TK:</b> ${escapeHtml(accNo)}</div>
              <div style="color:var(--sap-text-secondary); font-size:11px;"><b>Swift:</b> ${escapeHtml(swift || '---')}</div>
            </td>
            <td style="text-align:right; white-space:nowrap;">
              <button onclick="suaBank('${escapeHtml(docId)}')" style="background:var(--sap-brand-light); color:var(--sap-brand); border:1px solid var(--sap-brand-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; margin-right:3px;">Sửa</button>
              <button onclick="xoaFirestore('DM_Bank', '${escapeHtml(docId)}', 'ngân hàng')" style="background:var(--sap-error-bg); color:var(--sap-error); border:1px solid var(--sap-error-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">Xóa</button>
            </td>
          </tr>`);
      });

      if (rows.length === 0) {
        rows.push('<tr><td colspan="2" style="text-align:center;color:#94a3b8;padding:18px;">Chưa có tài khoản ngân hàng nào</td></tr>');
      }

      if (bankSelect) bankSelect.innerHTML = opts.join('');
      if (tableBank) tableBank.innerHTML = rows.join('');
      const kwBank = document.getElementById('searchMasterBank')?.value || '';
      if (kwBank) window.locBangMasterNoiBo('tableHistoryBank', kwBank);
      capNhatChiSoMasterCount();
    }

    // =====================================================
    // 7B. MASTER DATA HÌNH ẢNH: LOGO CÔNG TY & WATERMARK RIÊNG BIỆT
    // =====================================================
    window.loadMasterLogoImage = function(input) {
      const file = input?.files?.[0];
      if (!file) return;
      docFileAnhMasterAnToan(file, 550, true, function(dataUrl) {
        window.currentMasterLogoBase64 = dataUrl;
        const img = document.getElementById('qtPreviewLogo');
        if (img) { img.src = dataUrl; img.style.display = 'block'; }
        // Tự động gợi ý tên ảnh nếu người dùng chưa gõ
        const nameInp = document.getElementById('qtTenLogo');
        if (nameInp && !nameInp.value.trim()) {
          nameInp.value = file.name.replace(/\.[^/.]+$/, '');
        }
      });
    };

    window.themLogoMasterNhanh = async function() {
      const tenAnh = document.getElementById('qtTenLogo')?.value.trim();
      const anhBase64 = window.currentMasterLogoBase64 || (dangSuaLogoId && window.masterCache.logo?.[dangSuaLogoId]?.anhBase64) || '';

      if (!tenAnh) {
        hienToast("⚠️ Vui lòng đặt tên cho ảnh Logo!");
        document.getElementById('qtTenLogo')?.focus();
        return;
      }
      if (!anhBase64) {
        hienToast("⚠️ Vui lòng chọn tệp ảnh Logo!");
        return;
      }

      try {
        const isEdit = !!dangSuaLogoId;
        const payload = { tenAnh, anhBase64, loai: 'LOGO', updatedAt: new Date().toISOString() };
        if (dangSuaLogoId) {
          await db.collection("DM_Logo").doc(dangSuaLogoId).set(payload, { merge: true });
        } else {
          payload.createdAt = new Date().toISOString();
          await db.collection("DM_Logo").add(payload);
        }
        huySuaLogoMaster();
        hienToast(isEdit ? `✅ Đã cập nhật Logo [${tenAnh}]!` : `✅ Đã lưu Logo [${tenAnh}] vào Master Data!`);
      } catch (e) {
        hienToast("❌ Lỗi lưu Logo (ảnh có thể quá lớn): " + e.message);
      }
    };

    window.suaLogoMaster = function(docId) {
      const d = window.masterCache.logo?.[docId];
      if (!d) return;
      dangSuaLogoId = docId;
      document.getElementById('qtTenLogo').value = d.tenAnh || '';
      window.currentMasterLogoBase64 = d.anhBase64 || '';
      const img = document.getElementById('qtPreviewLogo');
      if (img) {
        if (d.anhBase64) { img.src = d.anhBase64; img.style.display = 'block'; }
        else { img.src = ''; img.style.display = 'none'; }
      }
      document.getElementById('titleFormLogo').innerText = "Đang Sửa Logo: " + (d.tenAnh || '');
      document.getElementById('btnSaveLogo').innerText = "Cập Nhật Logo";
      document.getElementById('btnCancelLogo').style.display = 'inline-flex';
      document.getElementById('qtTenLogo').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    window.huySuaLogoMaster = function() {
      dangSuaLogoId = null;
      window.currentMasterLogoBase64 = '';
      if (document.getElementById('qtTenLogo')) document.getElementById('qtTenLogo').value = '';
      if (document.getElementById('qtFileLogo')) document.getElementById('qtFileLogo').value = '';
      if (document.getElementById('qtPreviewLogo')) {
        document.getElementById('qtPreviewLogo').src = '';
        document.getElementById('qtPreviewLogo').style.display = 'none';
      }
      document.getElementById('titleFormLogo').innerText = "Thêm Logo Công Ty";
      document.getElementById('btnSaveLogo').innerText = "Lưu Logo vào Master Data";
      document.getElementById('btnCancelLogo').style.display = 'none';
    };

    window.apDungLogoTuMasterBangId = function(docId) {
      const sel = document.getElementById('logoMasterSelect');
      if (sel) sel.value = docId;
      window.chonLogoTuMaster(false);
      window.chuyenManHinhKapella('STUDIO');
    };

    window.loadMasterWmImage = function(input) {
      const file = input?.files?.[0];
      if (!file) return;
      docFileAnhMasterAnToan(file, 650, true, function(dataUrl) {
        window.currentMasterWmBase64 = dataUrl;
        const img = document.getElementById('qtPreviewWm');
        if (img) { img.src = dataUrl; img.style.display = 'block'; }
        const nameInp = document.getElementById('qtTenWm');
        if (nameInp && !nameInp.value.trim()) {
          nameInp.value = file.name.replace(/\.[^/.]+$/, '');
        }
      });
    };

    window.themWmMasterNhanh = async function() {
      const tenAnh = document.getElementById('qtTenWm')?.value.trim();
      const anhBase64 = window.currentMasterWmBase64 || (dangSuaWmId && window.masterCache.watermark?.[dangSuaWmId]?.anhBase64) || '';

      if (!tenAnh) {
        hienToast("⚠️ Vui lòng đặt tên cho ảnh Watermark!");
        document.getElementById('qtTenWm')?.focus();
        return;
      }
      if (!anhBase64) {
        hienToast("⚠️ Vui lòng chọn tệp ảnh Watermark!");
        return;
      }

      try {
        const isEdit = !!dangSuaWmId;
        const payload = { tenAnh, anhBase64, loai: 'WATERMARK', updatedAt: new Date().toISOString() };
        if (dangSuaWmId) {
          await db.collection("DM_Watermark").doc(dangSuaWmId).set(payload, { merge: true });
        } else {
          payload.createdAt = new Date().toISOString();
          await db.collection("DM_Watermark").add(payload);
        }
        huySuaWmMaster();
        hienToast(isEdit ? `✅ Đã cập nhật Watermark [${tenAnh}]!` : `✅ Đã lưu Watermark [${tenAnh}] vào Master Data!`);
      } catch (e) {
        hienToast("❌ Lỗi lưu Watermark (ảnh có thể quá lớn): " + e.message);
      }
    };

    window.suaWmMaster = function(docId) {
      const d = window.masterCache.watermark?.[docId];
      if (!d) return;
      dangSuaWmId = docId;
      document.getElementById('qtTenWm').value = d.tenAnh || '';
      window.currentMasterWmBase64 = d.anhBase64 || '';
      const img = document.getElementById('qtPreviewWm');
      if (img) {
        if (d.anhBase64) { img.src = d.anhBase64; img.style.display = 'block'; }
        else { img.src = ''; img.style.display = 'none'; }
      }
      document.getElementById('titleFormWm').innerText = "Đang Sửa Watermark: " + (d.tenAnh || '');
      document.getElementById('btnSaveWm').innerText = "Cập Nhật Watermark";
      document.getElementById('btnCancelWm').style.display = 'inline-flex';
      document.getElementById('qtTenWm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    window.huySuaWmMaster = function() {
      dangSuaWmId = null;
      window.currentMasterWmBase64 = '';
      if (document.getElementById('qtTenWm')) document.getElementById('qtTenWm').value = '';
      if (document.getElementById('qtFileWm')) document.getElementById('qtFileWm').value = '';
      if (document.getElementById('qtPreviewWm')) {
        document.getElementById('qtPreviewWm').src = '';
        document.getElementById('qtPreviewWm').style.display = 'none';
      }
      document.getElementById('titleFormWm').innerText = "Thêm Watermark";
      document.getElementById('btnSaveWm').innerText = "Lưu Watermark vào Master Data";
      document.getElementById('btnCancelWm').style.display = 'none';
    };

    window.apDungWmTuMasterBangId = function(docId) {
      const sel = document.getElementById('wmMasterSelect');
      if (sel) sel.value = docId;
      window.chonWatermarkTuMaster(false);
      window.chuyenManHinhKapella('STUDIO');
    };

    function renderBangLogoMaster(logoSnap) {
      window.masterCache.logo = {};
      const sel = document.getElementById('logoMasterSelect');
      const tbody = document.querySelector('#tableHistoryLogo tbody');
      const curId = window.selectedLogoMasterId || sel?.value || '';

      const items = [];
      logoSnap.forEach(doc => {
        const d = doc.data();
        const docId = doc.id;
        const tenAnh = d.tenAnh || d.name || docId;
        const anhBase64 = d.anhBase64 || d.url || '';
        const item = { docId, tenAnh, anhBase64, updatedAt: d.updatedAt || d.createdAt || '' };
        window.masterCache.logo[docId] = item;
        items.push(item);
      });
      items.sort((a, b) => a.tenAnh.localeCompare(b.tenAnh, 'vi'));

      const opts = ['<option value="">-- Chọn Logo từ Master Data --</option>'];
      const rows = [];

      if (items.length === 0) {
        rows.push('<tr><td colspan="2" style="text-align:center;color:#94a3b8;padding:16px;">Chưa có Logo nào trong Master Data</td></tr>');
      } else {
        items.forEach(item => {
          opts.push(`<option value="${escapeHtml(item.docId)}" ${item.docId === curId ? 'selected' : ''}>${escapeHtml(item.tenAnh)}</option>`);
          rows.push(`
            <tr>
              <td style="vertical-align:middle;">
                <div style="display:flex;align-items:center;gap:10px;">
                  ${item.anhBase64 ? `<img src="${item.anhBase64}" loading="lazy" style="width:54px;height:40px;object-fit:contain;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;padding:2px;flex-shrink:0;">` : ''}
                  <div style="font-weight:700;color:var(--sap-text);">${escapeHtml(item.tenAnh)}</div>
                </div>
              </td>
              <td style="text-align:right; vertical-align:middle; white-space:nowrap;">
                <button onclick="apDungLogoTuMasterBangId('${escapeHtml(item.docId)}')" style="background:var(--sap-success-bg); color:var(--sap-success); border:1px solid var(--sap-success-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; margin-right:3px;">Dùng</button>
                <button onclick="suaLogoMaster('${escapeHtml(item.docId)}')" style="background:var(--sap-brand-light); color:var(--sap-brand); border:1px solid var(--sap-brand-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; margin-right:3px;">Sửa</button>
                <button onclick="xoaFirestore('DM_Logo', '${escapeHtml(item.docId)}', 'Logo')" style="background:var(--sap-error-bg); color:var(--sap-error); border:1px solid var(--sap-error-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">Xóa</button>
              </td>
            </tr>`);
        });
      }

      if (sel) sel.innerHTML = opts.join('');
      if (tbody) tbody.innerHTML = rows.join('');

      // Tự động áp dụng lại Logo đang chọn nếu tồn tại trong Master Data
      if (curId && window.masterCache.logo[curId]) {
        if (sel) sel.value = curId;
        const activeLogo = window.masterCache.logo[curId];
        apDungLogo(activeLogo.anhBase64, activeLogo.tenAnh);
      }
      capNhatChiSoMasterCount();
    }

    function renderBangWmMaster(wmSnap) {
      window.masterCache.watermark = {};
      const sel = document.getElementById('wmMasterSelect');
      const tbody = document.querySelector('#tableHistoryWm tbody');
      const curId = window.selectedWmMasterId || sel?.value || '';

      const items = [];
      wmSnap.forEach(doc => {
        const d = doc.data();
        const docId = doc.id;
        const tenAnh = d.tenAnh || d.name || docId;
        const anhBase64 = d.anhBase64 || d.url || '';
        const item = { docId, tenAnh, anhBase64, updatedAt: d.updatedAt || d.createdAt || '' };
        window.masterCache.watermark[docId] = item;
        items.push(item);
      });
      items.sort((a, b) => a.tenAnh.localeCompare(b.tenAnh, 'vi'));

      const opts = ['<option value="">-- Chọn Watermark từ Master Data --</option>'];
      const rows = [];

      if (items.length === 0) {
        rows.push('<tr><td colspan="2" style="text-align:center;color:#94a3b8;padding:16px;">Chưa có Watermark nào trong Master Data</td></tr>');
      } else {
        items.forEach(item => {
          opts.push(`<option value="${escapeHtml(item.docId)}" ${item.docId === curId ? 'selected' : ''}>${escapeHtml(item.tenAnh)}</option>`);
          rows.push(`
            <tr>
              <td style="vertical-align:middle;">
                <div style="display:flex;align-items:center;gap:10px;">
                  ${item.anhBase64 ? `<img src="${item.anhBase64}" loading="lazy" style="width:54px;height:40px;object-fit:contain;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;padding:2px;flex-shrink:0;">` : ''}
                  <div style="font-weight:700;color:var(--sap-text);">${escapeHtml(item.tenAnh)}</div>
                </div>
              </td>
              <td style="text-align:right; vertical-align:middle; white-space:nowrap;">
                <button onclick="apDungWmTuMasterBangId('${escapeHtml(item.docId)}')" style="background:var(--sap-success-bg); color:var(--sap-success); border:1px solid var(--sap-success-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; margin-right:3px;">Dùng</button>
                <button onclick="suaWmMaster('${escapeHtml(item.docId)}')" style="background:var(--sap-brand-light); color:var(--sap-brand); border:1px solid var(--sap-brand-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; margin-right:3px;">Sửa</button>
                <button onclick="xoaFirestore('DM_Watermark', '${escapeHtml(item.docId)}', 'Watermark')" style="background:var(--sap-error-bg); color:var(--sap-error); border:1px solid var(--sap-error-border); padding:3px 8px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer;">Xóa</button>
              </td>
            </tr>`);
        });
      }

      if (sel) sel.innerHTML = opts.join('');
      if (tbody) tbody.innerHTML = rows.join('');

      // Tự động áp dụng lại Watermark đang chọn nếu tồn tại trong Master Data
      if (curId && window.masterCache.watermark[curId]) {
        if (sel) sel.value = curId;
        const activeWm = window.masterCache.watermark[curId];
        window.rawWatermarkBase64 = activeWm.anhBase64;
        const pct = parseInt(document.getElementById('wmOpacitySlider')?.value || window.wmOpacityPercent || '20', 10);
        taoWatermarkTachNenTrang(activeWm.anhBase64, pct, function(processedPng) {
          apDungWatermark(processedPng, activeWm.tenAnh, activeWm.anhBase64);
        });
      }
      capNhatChiSoMasterCount();
    }

    function capNhatChiSoMasterCount() {
      const countSP = Object.keys(window.masterCache.sp || {}).length;
      const countKH = Object.keys(window.masterCache.kh || {}).length;
      const countBank = Object.keys(window.masterCache.bank || {}).length;
      const allNlEntries = Object.values(window.masterCache.nl || {});
      const countNL = allNlEntries.filter(x => !laLoaiChiPhiCaDon(x.loaiTinh)).length;
      const countCP = allNlEntries.filter(x => laLoaiChiPhiCaDon(x.loaiTinh)).length;
      const countLogo = Object.keys(window.masterCache.logo || {}).length;
      const countWm = Object.keys(window.masterCache.watermark || {}).length;

      const kpCountMaster = document.getElementById('kpCountMaster');
      if (kpCountMaster) kpCountMaster.innerText = `${countSP} SP / ${countKH} KH`;

      const setBadge = (id, n) => {
        const el = document.getElementById(id);
        if (el) el.innerText = `(${n})`;
      };
      setBadge('badgeCountSP', countSP);
      setBadge('badgeCountKH', countKH);
      setBadge('badgeCountBank', countBank);
      setBadge('badgeCountNL', countNL);
      setBadge('badgeCountCP', countCP);
      setBadge('badgeCountLogo', countLogo);
      setBadge('badgeCountWm', countWm);
    }

    // =====================================================
    // 7.5 QUẢN TRỊ MASTER DATA NGUYÊN LIỆU & LOGISTICS (DM_NguyenLieu)
    //     + BẢNG TÍNH GIÁ THÀNH SP (BOM) & PHÂN BỔ CHI PHÍ CẢ ĐƠN / CONTAINER
    // =====================================================
    const NHAN_LOAI_TINH_NL = {
      PER_CARTON:   'Theo Thùng (÷ số trái/thùng)',
      PER_FRUIT:    'Theo Trái (× số trái/thùng)',
      PER_DOZEN_12: 'Theo Chục 12 trái (÷ 12)',
      PER_CONT:     'Theo Container (× Số Cont)',
      PER_ORDER:    'Theo Cả Lô / Đơn hàng'
    };

    const NHAN_NGAN_LOAI_TINH_NL = {
      PER_CARTON:   '÷ Thùng',
      PER_FRUIT:    '× Trái',
      PER_DOZEN_12: '÷ Chục 12',
      PER_CONT:     '× Số Cont',
      PER_ORDER:    'Cả Lô/Đơn'
    };

    function laLoaiChiPhiCaDon(loaiTinh) {
      return loaiTinh === 'PER_CONT' || loaiTinh === 'PER_ORDER';
    }

    function laDonViTinhTheoTrai(dvt) {
      return /^(trái|trai|quả|qua|pcs|piece|pieces|fruit|fruits)$/i.test(String(dvt || '').trim());
    }

    function bocTachSoTraiTuMoTa(desc) {
      const m = String(desc || '').match(/\b(\d{1,3})\s*(?:pcs|trái|trai|quả|qua)\s*\/\s*(?:ctn|carton|thùng|thung)\b/i);
      return m ? Math.max(1, parseInt(m[1], 10)) : 0;
    }

    function layTyGiaQuyRaVnd(curCode) {
      const code = String(curCode || 'VND').toUpperCase();
      if (code === 'VND') return 1;
      const r = Number(window.currentExchangeRates?.[code]);
      if (r && r > 0) return r;
      const fallback = { USD: 26180, CNY: 3956.03, EUR: 28966.36, GBP: 34365.08 };
      return fallback[code] || 26180;
    }

    function dinhDangTienGonVN(val) {
      const n = Number(val) || 0;
      const hasDec = Math.abs(n - Math.round(n)) >= 0.05 && Math.abs(n) < 10000;
      return n.toLocaleString('vi-VN', {
        minimumFractionDigits: 0,
        maximumFractionDigits: hasDec ? 2 : 0
      });
    }

    function dinhDangTienTheoLoai(val, curCode) {
      const code = String(curCode || 'VND').toUpperCase();
      const n = Number(val) || 0;
      if (code === 'VND') return `${Math.round(n).toLocaleString('vi-VN')} đ`;
      return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${code}`;
    }

    // 1. CRUD RIÊNG CHO NGUYÊN LIỆU SẢN PHẨM (KHÔNG LẪN CƯỚC PHÍ)
    window.themNguyenLieuMasterNhanh = async function() {
      const maRaw = document.getElementById('qtMaNL')?.value.trim();
      const tenNL = document.getElementById('qtTenNL')?.value.trim();
      const loaiRaw = document.getElementById('qtLoaiTinhNL')?.value || 'PER_CARTON';
      const loaiTinh = laLoaiChiPhiCaDon(loaiRaw) ? 'PER_CARTON' : loaiRaw;
      const donGia = parseFloat(document.getElementById('qtGiaNL')?.value) || 0;
      const dinhMuc = parseFloat(document.getElementById('qtDinhMucNL')?.value) || 1;
      const ghiChu = document.getElementById('qtGhiChuNL')?.value.trim() || '';

      if (!tenNL) {
        hienToast('⚠️ Vui lòng nhập Tên Nguyên Liệu Sản Phẩm!');
        document.getElementById('qtTenNL')?.focus();
        return;
      }

      const isEdit = Boolean(window.dangSuaNLId);
      const docId = window.dangSuaNLId || (maRaw ? maRaw.replace(/[\/\\.#$\[\]]+/g, '_') : ('NL_' + Date.now().toString().slice(-6)));
      const maNL = maRaw || docId;

      try {
        await db.collection('DM_NguyenLieu').doc(docId).set({
          maNL,
          tenNL,
          phanLoai: 'MATERIAL',
          loaiTinh,
          donGia,
          tienTe: 'VND',
          dinhMuc: dinhMuc > 0 ? dinhMuc : 1,
          ghiChu,
          updatedAt: new Date().toISOString()
        }, { merge: true });

        window.huySuaNguyenLieuMaster();
        hienToast(isEdit ? `✅ Đã cập nhật nguyên liệu [${tenNL}]!` : `✅ Đã lưu nguyên liệu [${tenNL}] vào Kho Nguyên liệu SP!`);
      } catch (err) {
        hienToast('❌ Không thể lưu vào Master Data: ' + err.message);
      }
    };

    window.suaNguyenLieuMaster = function(docId) {
      const item = window.masterCache.nl?.[docId];
      if (!item) return;
      if (laLoaiChiPhiCaDon(item.loaiTinh)) {
        window.suaChiPhiChungMaster(docId);
        return;
      }
      window.dangSuaNLId = docId;
      if (document.getElementById('qtMaNL')) document.getElementById('qtMaNL').value = item.maNL || docId;
      if (document.getElementById('qtTenNL')) document.getElementById('qtTenNL').value = item.tenNL || '';
      if (document.getElementById('qtLoaiTinhNL')) document.getElementById('qtLoaiTinhNL').value = item.loaiTinh || 'PER_CARTON';
      if (document.getElementById('qtGiaNL')) document.getElementById('qtGiaNL').value = item.donGia || 0;
      if (document.getElementById('qtDinhMucNL')) document.getElementById('qtDinhMucNL').value = item.dinhMuc || 1;
      if (document.getElementById('qtGhiChuNL')) document.getElementById('qtGhiChuNL').value = item.ghiChu || '';
      if (document.getElementById('titleFormNL')) document.getElementById('titleFormNL').innerText = 'Đang Sửa Nguyên Liệu SP';
      if (document.getElementById('btnSaveNL')) document.getElementById('btnSaveNL').innerText = 'Cập Nhật Nguyên Liệu SP';
      if (document.getElementById('btnCancelNL')) document.getElementById('btnCancelNL').style.display = 'inline-flex';
      document.getElementById('qtTenNL')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    window.huySuaNguyenLieuMaster = function() {
      window.dangSuaNLId = null;
      if (document.getElementById('qtMaNL')) document.getElementById('qtMaNL').value = '';
      if (document.getElementById('qtTenNL')) document.getElementById('qtTenNL').value = '';
      if (document.getElementById('qtLoaiTinhNL')) document.getElementById('qtLoaiTinhNL').value = 'PER_CARTON';
      if (document.getElementById('qtGiaNL')) document.getElementById('qtGiaNL').value = '0';
      if (document.getElementById('qtDinhMucNL')) document.getElementById('qtDinhMucNL').value = '1';
      if (document.getElementById('qtGhiChuNL')) document.getElementById('qtGhiChuNL').value = '';
      if (document.getElementById('titleFormNL')) document.getElementById('titleFormNL').innerText = 'Thêm Nguyên Liệu Sản Phẩm Mới';
      if (document.getElementById('btnSaveNL')) document.getElementById('btnSaveNL').innerText = 'Lưu Nguyên Liệu SP';
      if (document.getElementById('btnCancelNL')) document.getElementById('btnCancelNL').style.display = 'none';
    };

    // 2. CRUD RIÊNG CHO CƯỚC PHÍ & CHI PHÍ CHUNG CẢ ĐƠN / CONTAINER
    window.themChiPhiChungMasterNhanh = async function() {
      const maRaw = document.getElementById('qtMaCP')?.value.trim();
      const tenNL = document.getElementById('qtTenCP')?.value.trim();
      const phamViRaw = document.getElementById('qtPhamViCP')?.value || 'PER_CONT';
      const loaiTinh = laLoaiChiPhiCaDon(phamViRaw) ? phamViRaw : 'PER_CONT';
      const donGia = parseFloat(document.getElementById('qtGiaCP')?.value) || 0;
      const tienTe = (document.getElementById('qtTienTeCP')?.value || 'VND').toUpperCase();
      const ghiChu = document.getElementById('qtGhiChuCP')?.value.trim() || '';

      if (!tenNL) {
        hienToast('⚠️ Vui lòng nhập Tên Khoản Cước Phí / Chi Phí Chung!');
        document.getElementById('qtTenCP')?.focus();
        return;
      }

      const isEdit = Boolean(window.dangSuaCPId);
      const docId = window.dangSuaCPId || (maRaw ? maRaw.replace(/[\/\\.#$\[\]]+/g, '_') : ('LOG_' + Date.now().toString().slice(-6)));
      const maNL = maRaw || docId;

      try {
        await db.collection('DM_NguyenLieu').doc(docId).set({
          maNL,
          tenNL,
          phanLoai: 'LOGISTICS',
          loaiTinh,
          donGia,
          tienTe,
          dinhMuc: 1,
          ghiChu,
          updatedAt: new Date().toISOString()
        }, { merge: true });

        window.huySuaChiPhiChungMaster();
        hienToast(isEdit ? `✅ Đã cập nhật khoản phí [${tenNL}]!` : `✅ Đã lưu [${tenNL}] vào Kho Cước phí & Chi phí chung!`);
      } catch (err) {
        hienToast('❌ Không thể lưu cước phí: ' + err.message);
      }
    };

    window.suaChiPhiChungMaster = function(docId) {
      const item = window.masterCache.nl?.[docId];
      if (!item) return;
      window.dangSuaCPId = docId;
      if (document.getElementById('qtMaCP')) document.getElementById('qtMaCP').value = item.maNL || docId;
      if (document.getElementById('qtTenCP')) document.getElementById('qtTenCP').value = item.tenNL || '';
      if (document.getElementById('qtPhamViCP')) document.getElementById('qtPhamViCP').value = laLoaiChiPhiCaDon(item.loaiTinh) ? item.loaiTinh : 'PER_CONT';
      if (document.getElementById('qtGiaCP')) document.getElementById('qtGiaCP').value = item.donGia || 0;
      if (document.getElementById('qtTienTeCP')) document.getElementById('qtTienTeCP').value = item.tienTe || 'VND';
      if (document.getElementById('qtGhiChuCP')) document.getElementById('qtGhiChuCP').value = item.ghiChu || '';
      if (document.getElementById('titleFormCP')) document.getElementById('titleFormCP').innerText = 'Đang Sửa Cước Phí / Chi Phí Chung';
      if (document.getElementById('btnSaveCP')) document.getElementById('btnSaveCP').innerText = 'Cập Nhật Cước / Phí Chung';
      if (document.getElementById('btnCancelCP')) document.getElementById('btnCancelCP').style.display = 'inline-flex';
      document.getElementById('qtTenCP')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    window.huySuaChiPhiChungMaster = function() {
      window.dangSuaCPId = null;
      if (document.getElementById('qtMaCP')) document.getElementById('qtMaCP').value = '';
      if (document.getElementById('qtTenCP')) document.getElementById('qtTenCP').value = '';
      if (document.getElementById('qtPhamViCP')) document.getElementById('qtPhamViCP').value = 'PER_CONT';
      if (document.getElementById('qtGiaCP')) document.getElementById('qtGiaCP').value = '0';
      if (document.getElementById('qtTienTeCP')) document.getElementById('qtTienTeCP').value = 'VND';
      if (document.getElementById('qtGhiChuCP')) document.getElementById('qtGhiChuCP').value = '';
      if (document.getElementById('titleFormCP')) document.getElementById('titleFormCP').innerText = 'Thêm Cước Phí / Chi Phí Chung Mới';
      if (document.getElementById('btnSaveCP')) document.getElementById('btnSaveCP').innerText = 'Lưu Cước / Chi Phí Chung';
      if (document.getElementById('btnCancelCP')) document.getElementById('btnCancelCP').style.display = 'none';
    };

    // 3. PHÂN TÁCH 100% DỮ LIỆU NGUYÊN LIỆU SP VÀ CƯỚC PHÍ / CHI PHÍ CHUNG (PHẦN NÀO NẰM ĐÚNG MỤC ĐÓ)
    function renderBangNguyenLieuMaster(nlSnap) {
      window.masterCache.nl = {};
      const selBom = document.getElementById('bomMasterNlSelect');
      const selOrd = document.getElementById('ordCostMasterSelect');
      const tbodyNL = document.querySelector('#tableHistoryNL tbody');
      const tbodyCP = document.querySelector('#tableHistoryCP tbody');

      const bomOpts = ['<option value="">-- Chọn nguyên liệu SP từ Master Data --</option>'];
      const ordOpts = ['<option value="">-- Chọn chi phí chung lưu sẵn từ Master Data --</option>'];
      const rowsNL = [];
      const rowsCP = [];

      const items = [];
      nlSnap.forEach(doc => {
        const d = doc.data() || {};
        const docId = doc.id;
        let loaiTinh = NHAN_LOAI_TINH_NL[d.loaiTinh] ? d.loaiTinh : 'PER_CARTON';
        if (d.phanLoai === 'LOGISTICS' && !laLoaiChiPhiCaDon(loaiTinh)) loaiTinh = 'PER_CONT';
        if (d.phanLoai === 'MATERIAL' && laLoaiChiPhiCaDon(loaiTinh)) loaiTinh = 'PER_CARTON';

        const entry = {
          docId,
          maNL: d.maNL || docId,
          tenNL: d.tenNL || '',
          phanLoai: laLoaiChiPhiCaDon(loaiTinh) ? 'LOGISTICS' : 'MATERIAL',
          loaiTinh,
          donGia: Number(d.donGia) || 0,
          tienTe: String(d.tienTe || 'VND').toUpperCase(),
          dinhMuc: Number(d.dinhMuc) > 0 ? Number(d.dinhMuc) : 1,
          ghiChu: d.ghiChu || ''
        };
        window.masterCache.nl[docId] = entry;
        items.push(entry);
      });

      items.sort((a, b) => String(a.maNL).localeCompare(String(b.maNL)));

      items.forEach(item => {
        const shortBasis = NHAN_NGAN_LOAI_TINH_NL[item.loaiTinh] || '÷ Thùng';
        const priceStr = dinhDangTienTheoLoai(item.donGia, item.tienTe);
        const isOrdType = laLoaiChiPhiCaDon(item.loaiTinh);
        const optHtml = `<option value="${escapeHtml(item.docId)}">[${escapeHtml(item.maNL)}] ${escapeHtml(item.tenNL)} — ${escapeHtml(priceStr)} (${shortBasis})</option>`;

        if (isOrdType) {
          // Chỉ đưa vào mục Cước phí & Chi phí chung (KHÔNG đưa vào dropdown Nguyên liệu SP)
          ordOpts.push(optHtml);
          rowsCP.push(`
            <tr>
              <td>
                <div style="font-weight:700;color:var(--sap-text);">[${escapeHtml(item.maNL)}] ${escapeHtml(item.tenNL)}</div>
                ${item.ghiChu ? `<div style="font-size:11px;color:var(--sap-text-secondary);margin-top:2px;">${escapeHtml(item.ghiChu)}</div>` : ''}
              </td>
              <td style="white-space:nowrap;">
                <div style="font-weight:800;color:#0369a1;">${escapeHtml(priceStr)}</div>
                <div style="font-size:10.5px;color:var(--sap-muted);font-weight:600;">${escapeHtml(NHAN_LOAI_TINH_NL[item.loaiTinh])}</div>
              </td>
              <td class="master-nl-actions-cell" style="text-align:right;white-space:nowrap;">
                <div class="master-nl-actions">
                  <button type="button" class="master-nl-action-btn" onclick="duaNguyenLieuMasterVaoStudio('${escapeHtml(item.docId)}')" title="Đưa thẳng sang mục Chi phí chung trong Studio" style="background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc;">+ Dùng</button>
                  <button type="button" class="master-nl-action-btn" onclick="suaChiPhiChungMaster('${escapeHtml(item.docId)}')" style="background:var(--sap-brand-light);color:var(--sap-brand);border:1px solid var(--sap-brand-border);">Sửa</button>
                  <button type="button" class="master-nl-action-btn" onclick="xoaFirestore('DM_NguyenLieu', '${escapeHtml(item.docId)}', 'khoản cước phí / chi phí chung')" style="background:var(--sap-error-bg);color:var(--sap-error);border:1px solid var(--sap-error-border);">Xóa</button>
                </div>
              </td>
            </tr>`);
        } else {
          // Chỉ đưa vào mục Nguyên liệu Sản phẩm (KHÔNG đưa vào dropdown Chi phí chung)
          bomOpts.push(optHtml);
          rowsNL.push(`
            <tr>
              <td>
                <div style="font-weight:700;color:var(--sap-text);">[${escapeHtml(item.maNL)}] ${escapeHtml(item.tenNL)}</div>
                ${item.ghiChu ? `<div style="font-size:11px;color:var(--sap-text-secondary);margin-top:2px;">${escapeHtml(item.ghiChu)}</div>` : ''}
              </td>
              <td style="white-space:nowrap;">
                <div style="font-weight:800;color:var(--sap-success);">${escapeHtml(priceStr)}</div>
                <div style="font-size:10.5px;color:var(--sap-muted);font-weight:600;">${escapeHtml(NHAN_LOAI_TINH_NL[item.loaiTinh])}${item.dinhMuc !== 1 ? ` • ĐM: ${item.dinhMuc}` : ''}</div>
              </td>
              <td class="master-nl-actions-cell" style="text-align:right;white-space:nowrap;">
                <div class="master-nl-actions">
                  <button type="button" class="master-nl-action-btn" onclick="duaNguyenLieuMasterVaoStudio('${escapeHtml(item.docId)}')" title="Đưa thẳng sang mục Nguyên liệu SP trong Studio" style="background:#ecfdf5;color:#047857;border:1px solid #6ee7b7;">+ Dùng</button>
                  <button type="button" class="master-nl-action-btn" onclick="suaNguyenLieuMaster('${escapeHtml(item.docId)}')" style="background:var(--sap-brand-light);color:var(--sap-brand);border:1px solid var(--sap-brand-border);">Sửa</button>
                  <button type="button" class="master-nl-action-btn" onclick="xoaFirestore('DM_NguyenLieu', '${escapeHtml(item.docId)}', 'nguyên liệu sản phẩm')" style="background:var(--sap-error-bg);color:var(--sap-error);border:1px solid var(--sap-error-border);">Xóa</button>
                </div>
              </td>
            </tr>`);
        }
      });

      if (rowsNL.length === 0) {
        rowsNL.push('<tr><td colspan="3" style="text-align:center;color:#94a3b8;padding:18px;">Chưa có nguyên liệu sản phẩm nào trong Master Data</td></tr>');
      }
      if (rowsCP.length === 0) {
        rowsCP.push('<tr><td colspan="3" style="text-align:center;color:#94a3b8;padding:18px;">Chưa có cước phí / chi phí chung nào trong Master Data</td></tr>');
      }

      if (selBom) selBom.innerHTML = bomOpts.join('');
      if (selOrd) selOrd.innerHTML = ordOpts.join('');
      if (tbodyNL) tbodyNL.innerHTML = rowsNL.join('');
      if (tbodyCP) tbodyCP.innerHTML = rowsCP.join('');

      const kwNL = document.getElementById('searchMasterNL')?.value || '';
      if (kwNL) window.locBangMasterNoiBo('tableHistoryNL', kwNL);
      const kwCP = document.getElementById('searchMasterCP')?.value || '';
      if (kwCP) window.locBangMasterNoiBo('tableHistoryCP', kwCP);
      capNhatChiSoMasterCount();
    }

    // -----------------------------------------------------
    // TIER 1: BẢNG TÍNH GIÁ THÀNH NGUYÊN LIỆU SẢN PHẨM (BOM)
    // -----------------------------------------------------
    window.batTatKhungTinhGiaNguyenLieu = function(forceState) {
      const wrap = document.getElementById('sapBomCostingWrap');
      const chev = document.getElementById('bomExpandChevron');
      if (!wrap) return;
      const shouldOpen = (typeof forceState === 'boolean') ? forceState : !wrap.classList.contains('open');
      wrap.classList.toggle('open', shouldOpen);
      if (chev) chev.innerText = shouldOpen ? 'Thu gọn ▴' : 'Mở ▾';
    };

    window.moKhungChiPhiCaDon = function() {
      window.batTatKhungTinhGiaNguyenLieu(true);
      window.batTatKhungChiPhiCaDon(true);
      setTimeout(() => {
        document.getElementById('sapOrderLogisticsWrap')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    };

    window.chonNhanhSoTraiThung = function(pcs) {
      const inp = document.getElementById('bomPcsPerCarton');
      if (inp) {
        inp.value = String(pcs);
        window.tinhGiaThanhNguyenLieu(true);
      }
    };

    function quyDoiMucMasterRaVnd(item) {
      const cur = String(item?.tienTe || 'VND').toUpperCase();
      const raw = Number(item?.donGia) || 0;
      return (cur === 'VND') ? raw : Math.round(raw * layTyGiaQuyRaVnd(cur));
    }

    window.chonNguyenLieuTuMasterVaoBom = function() {
      const sel = document.getElementById('bomMasterNlSelect');
      if (!sel || !sel.value) return;
      const item = window.masterCache.nl?.[sel.value];
      sel.value = '';
      if (!item) return;

      // Tự động chuyển Cước biển / Kéo cont / Hải quan sang mục Chi Phí Cả Đơn / Container để không bao giờ chia sai cho SL = 1
      if (laLoaiChiPhiCaDon(item.loaiTinh)) {
        themMucMasterVaoChiPhiCaDon(item);
        window.moKhungChiPhiCaDon();
        return;
      }

      duLieuDaThayDoiBoiNguoiDung = true;
      window.bomMaterialsList.push({
        id: Date.now() + Math.floor(Math.random() * 999),
        maNL: item.maNL || item.docId,
        tenNL: item.tenNL,
        loaiTinh: item.loaiTinh || 'PER_CARTON',
        donGiaVnd: quyDoiMucMasterRaVnd(item),
        dinhMuc: Number(item.dinhMuc) > 0 ? Number(item.dinhMuc) : 1
      });
      window.renderDanhSachNguyenLieuBom();
      window.tinhGiaThanhNguyenLieu(true);
      hienToast(`➕ Đã thêm nguyên liệu [${item.tenNL}] vào bảng tính giá SP!`);
    };

    window.duaNguyenLieuMasterVaoStudio = function(docId) {
      const item = window.masterCache.nl?.[docId];
      if (!item) return;
      duLieuDaThayDoiBoiNguoiDung = true;

      window.chuyenManHinhKapella('STUDIO');
      if (window.innerWidth <= 768) {
        window.chuyenTabMobile('FORM');
      }

      if (laLoaiChiPhiCaDon(item.loaiTinh)) {
        window.batTatKhungTinhGiaNguyenLieu(true);
        window.batTatKhungChiPhiCaDon(true, true);
        themMucMasterVaoChiPhiCaDon(item, true);
        setTimeout(() => {
          document.getElementById('sapOrderLogisticsWrap')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 70);
        hienToast(`🚢 Đã mở & đưa [${item.tenNL}] vào phần Chi Phí Chung Cả Đơn!`);
        return;
      }

      window.bomMaterialsList.push({
        id: Date.now() + Math.floor(Math.random() * 999),
        maNL: item.maNL || item.docId,
        tenNL: item.tenNL,
        loaiTinh: item.loaiTinh || 'PER_CARTON',
        donGiaVnd: quyDoiMucMasterRaVnd(item),
        dinhMuc: Number(item.dinhMuc) > 0 ? Number(item.dinhMuc) : 1
      });
      window.batTatKhungTinhGiaNguyenLieu(true);
      window.renderDanhSachNguyenLieuBom();
      window.tinhGiaThanhNguyenLieu(true);
      setTimeout(() => {
        document.getElementById('sapBomCostingWrap')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 70);
      hienToast(`✅ Đã mang nguyên liệu [${item.tenNL}] sang Studio!`);
    };

    window.themDongNguyenLieuBom = function() {
      const tenEl = document.getElementById('bomInTenNL');
      const giaEl = document.getElementById('bomInGiaNL');
      const loaiEl = document.getElementById('bomInLoaiTinh');
      const dmEl = document.getElementById('bomInDinhMuc');

      const tenNL = tenEl?.value.trim() || '';
      const donGiaVnd = parseFloat(giaEl?.value) || 0;
      const loaiTinh = (loaiEl?.value && loaiEl.value !== 'JUMP_ORDER') ? loaiEl.value : 'PER_CARTON';
      const dinhMuc = parseFloat(dmEl?.value) > 0 ? parseFloat(dmEl.value) : 1;

      if (!tenNL) {
        hienToast('⚠️ Vui lòng nhập tên nguyên liệu hoặc chọn từ Master Data!');
        tenEl?.focus();
        return;
      }

      duLieuDaThayDoiBoiNguoiDung = true;
      window.bomMaterialsList.push({
        id: Date.now() + Math.floor(Math.random() * 999),
        maNL: 'NL' + (window.bomMaterialsList.length + 1),
        tenNL,
        loaiTinh,
        donGiaVnd,
        dinhMuc
      });

      if (tenEl) tenEl.value = '';
      if (giaEl) giaEl.value = '';
      if (dmEl) dmEl.value = '1';

      window.renderDanhSachNguyenLieuBom();
      window.tinhGiaThanhNguyenLieu(true);
    };

    window.luuNguyenLieuTuStudioVaoMaster = async function() {
      const tenNL = document.getElementById('bomInTenNL')?.value.trim() || '';
      const donGia = parseFloat(document.getElementById('bomInGiaNL')?.value) || 0;
      const loaiRaw = document.getElementById('bomInLoaiTinh')?.value || 'PER_CARTON';
      const loaiTinh = (loaiRaw === 'JUMP_ORDER') ? 'PER_CARTON' : loaiRaw;
      const dinhMuc = parseFloat(document.getElementById('bomInDinhMuc')?.value) > 0
        ? parseFloat(document.getElementById('bomInDinhMuc').value)
        : 1;

      if (!tenNL) {
        hienToast('⚠️ Nhập Tên nguyên liệu và Giá tiền ở ô bên trái trước khi bấm + Master!');
        document.getElementById('bomInTenNL')?.focus();
        return;
      }

      const docId = 'NL_' + Date.now().toString().slice(-6);
      try {
        await db.collection('DM_NguyenLieu').doc(docId).set({
          maNL: docId,
          tenNL,
          phanLoai: 'MATERIAL',
          loaiTinh,
          donGia,
          tienTe: 'VND',
          dinhMuc,
          ghiChu: 'Tạo nhanh từ Quotation Studio',
          updatedAt: new Date().toISOString()
        }, { merge: true });
        hienToast(`💾 Đã lưu [${tenNL}] vào Master Data dùng chung & thêm vào bảng tính!`);
        window.themDongNguyenLieuBom();
      } catch (err) {
        hienToast('❌ Lỗi lưu Master Data: ' + err.message);
      }
    };

    window.xoaDongNguyenLieuBom = function(idx) {
      if (idx < 0 || idx >= window.bomMaterialsList.length) return;
      duLieuDaThayDoiBoiNguoiDung = true;
      window.bomMaterialsList.splice(idx, 1);
      window.renderDanhSachNguyenLieuBom();
      window.tinhGiaThanhNguyenLieu(true);
    };

    window.xoaTatCaNguyenLieuBom = function() {
      if (!window.bomMaterialsList.length) return;
      duLieuDaThayDoiBoiNguoiDung = true;
      window.bomMaterialsList = [];
      window.renderDanhSachNguyenLieuBom();
      window.tinhGiaThanhNguyenLieu(true);
      hienToast('🧹 Đã làm trống danh sách nguyên liệu SP!');
    };

    window.capNhatDongNguyenLieuBom = function(idx, field, rawVal) {
      const row = window.bomMaterialsList[idx];
      if (!row) return;
      if (field === 'loaiTinh' && rawVal === 'MOVE_TO_ORDER') {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.bomMaterialsList.splice(idx, 1);
        window.orderLogisticsList.push({
          id: Date.now() + Math.floor(Math.random() * 999),
          maCP: row.maNL || ('LOG' + (window.orderLogisticsList.length + 1)),
          tenCP: row.tenNL,
          phamVi: 'PER_CONT',
          soTien: (Number(row.donGiaVnd) || 0) * (Number(row.dinhMuc) > 0 ? Number(row.dinhMuc) : 1),
          tienTe: 'VND'
        });
        window.renderDanhSachNguyenLieuBom();
        window.renderDanhSachChiPhiLogisticsDon();
        window.moKhungChiPhiCaDon();
        hienToast(`🚢 Đã chuyển [${row.tenNL}] xuống mục Chi Phí Chung Cả Đơn / Container!`);
        return;
      }
      duLieuDaThayDoiBoiNguoiDung = true;
      if (field === 'loaiTinh') {
        row.loaiTinh = rawVal;
      } else if (field === 'donGiaVnd') {
        row.donGiaVnd = Math.max(0, parseFloat(rawVal) || 0);
      } else if (field === 'dinhMuc') {
        const dm = parseFloat(rawVal);
        row.dinhMuc = (dm >= 0) ? dm : 1;
      } else if (field === 'tenNL') {
        row.tenNL = String(rawVal || '').trim() || row.tenNL;
      }
      window.tinhGiaThanhNguyenLieu(true);
    };

    function tinhChiPhiMotDongBom(row, pcsPerCarton, orderCalcMode, orderSl) {
      const pcs = Math.max(1, pcsPerCarton);
      const lineTotal = (Number(row.donGiaVnd) || 0) * (Number(row.dinhMuc) >= 0 ? Number(row.dinhMuc) : 1);
      let costPerFruit = 0;
      let costPerCarton = 0;
      let formulaNote = '';

      if (row.loaiTinh === 'PER_CARTON') {
        costPerCarton = lineTotal;
        costPerFruit = lineTotal / pcs;
        formulaNote = `${dinhDangTienGonVN(lineTotal)} đ/thùng ÷ ${pcs} trái = <b>${dinhDangTienGonVN(costPerFruit)} đ/trái</b>`;
      } else if (row.loaiTinh === 'PER_FRUIT') {
        costPerFruit = lineTotal;
        costPerCarton = lineTotal * pcs;
        formulaNote = `${dinhDangTienGonVN(lineTotal)} đ/trái × ${pcs} trái = <b>${dinhDangTienGonVN(costPerCarton)} đ/thùng</b>`;
      } else if (row.loaiTinh === 'PER_DOZEN_12') {
        costPerFruit = lineTotal / 12;
        costPerCarton = costPerFruit * pcs;
        formulaNote = `÷ 12 = <b>${dinhDangTienGonVN(costPerFruit)} đ/trái</b> • × ${pcs} = <b>${dinhDangTienGonVN(costPerCarton)} đ/thùng</b>`;
      } else {
        // Hỗ trợ tương thích ngược cho dữ liệu PER_ORDER cũ: tự ưu tiên chia theo Tổng SL Cont / Đơn nếu SL dòng = 1
        const fallbackOrd = tinhThongSoPhanBoLogisticsDon(pcs);
        const effQty = (orderSl && orderSl > 1) ? orderSl : Math.max(1, fallbackOrd.totalAllocUnits || orderSl || 1);
        const basisMode = (orderSl && orderSl > 1) ? orderCalcMode : (fallbackOrd.allocUnitType || orderCalcMode);
        if (basisMode === 'CARTON') {
          costPerCarton = lineTotal / effQty;
          costPerFruit = costPerCarton / pcs;
        } else {
          costPerFruit = lineTotal / effQty;
          costPerCarton = costPerFruit * pcs;
        }
        formulaNote = `Phân bổ (${effQty.toLocaleString('vi-VN')}): <b>${dinhDangTienGonVN(costPerFruit)} đ/trái</b> • <b>${dinhDangTienGonVN(costPerCarton)} đ/thùng</b>`;
      }
      return { costPerFruit, costPerCarton, formulaNote };
    }

    function tinhGiaVonMotSnapshotBom(bomSnap) {
      if (!bomSnap || !Array.isArray(bomSnap.items) || bomSnap.items.length === 0) return null;
      const pcs = Math.max(1, Number(bomSnap.pcsPerCarton) || 9);
      const mode = bomSnap.orderCalcMode || 'CARTON';
      let costFruit = 0;
      let costCarton = 0;
      bomSnap.items.forEach(r => {
        const c = tinhChiPhiMotDongBom(r, pcs, mode, 0);
        costFruit += c.costPerFruit;
        costCarton += c.costPerCarton;
      });
      return { pcs, costFruit, costCarton, marginPct: Number(bomSnap.marginPct) || 0 };
    }

    window.renderDanhSachNguyenLieuBom = function() {
      const container = document.getElementById('bomItemsListContainer');
      if (!container) return;

      if (!window.bomMaterialsList || window.bomMaterialsList.length === 0) {
        container.innerHTML = '<div style="text-align:center;color:#94a3b8;font-size:11.5px;padding:10px;background:#ffffff;border:1px dashed #cbd5e1;border-radius:8px;">Chưa có nguyên liệu SP. Hãy chọn từ Master Data hoặc nhập ở trên.</div>';
        window.tinhGiaThanhNguyenLieu(false);
        return;
      }

      const pcs = Math.max(1, parseFloat(document.getElementById('bomPcsPerCarton')?.value) || 9);
      const orderMode = document.getElementById('bomOrderCalcMode')?.value || 'CARTON';
      const orderSl = Math.max(0, parseFloat(document.getElementById('inSL')?.value) || 1);

      const htmlCards = window.bomMaterialsList.map((row, idx) => {
        const calc = tinhChiPhiMotDongBom(row, pcs, orderMode, orderSl);
        return `
          <div class="bom-item-card">
            <div class="bom-item-top">
              <span style="font-size:11.5px;font-weight:800;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx + 1}. ${escapeHtml(row.tenNL)}</span>
              <button type="button" class="bom-btn-del" onclick="xoaDongNguyenLieuBom(${idx})" title="Xóa nguyên liệu này">✕</button>
            </div>
            <div class="bom-item-controls">
              <select onchange="capNhatDongNguyenLieuBom(${idx}, 'loaiTinh', this.value)" title="Đơn vị tính của nguyên liệu SP">
                <option value="PER_CARTON" ${row.loaiTinh === 'PER_CARTON' ? 'selected' : ''}>÷ Theo Thùng</option>
                <option value="PER_FRUIT" ${row.loaiTinh === 'PER_FRUIT' ? 'selected' : ''}>× Theo Trái</option>
                <option value="PER_DOZEN_12" ${row.loaiTinh === 'PER_DOZEN_12' ? 'selected' : ''}>÷ Chục 12</option>
              </select>
              <input type="number" inputmode="decimal" value="${row.donGiaVnd}" min="0" step="any" title="Giá tiền nguyên liệu (VNĐ)" placeholder="Giá VNĐ" oninput="capNhatDongNguyenLieuBom(${idx}, 'donGiaVnd', this.value)">
              <input type="number" inputmode="decimal" value="${row.dinhMuc}" min="0" step="any" title="Số lượng / Hệ số định mức" placeholder="ĐM" oninput="capNhatDongNguyenLieuBom(${idx}, 'dinhMuc', this.value)" style="text-align:center;">
            </div>
            <div class="bom-item-subcalc" id="bomSubCalc_${idx}">${calc.formulaNote}</div>
          </div>`;
      });

      container.innerHTML = htmlCards.join('');
      window.tinhGiaThanhNguyenLieu(false);
    };

    window.tinhGiaThanhNguyenLieu = function(markDirty = false, skipOrderRefresh = false) {
      const pcsRaw = parseFloat(document.getElementById('bomPcsPerCarton')?.value);
      const pcs = (pcsRaw && pcsRaw > 0) ? pcsRaw : 1;
      const orderMode = document.getElementById('bomOrderCalcMode')?.value || 'CARTON';
      const rawSlPerCont = Math.max(0, parseFloat(document.getElementById('inSL')?.value) || 0);
      const draftSoCont = Math.max(0.1, parseFloat(document.getElementById('inSoCont')?.value) || 1);
      const orderSl = rawSlPerCont * draftSoCont;
      const marginPct = parseFloat(document.getElementById('bomMarginPct')?.value) || 0;

      // Đồng bộ trạng thái nút chọn nhanh 9 / 10 / 12 / 15 / 24 trái/thùng (không chạm nút Cont)
      document.querySelectorAll('.bom-preset-pcs:not(.ord-preset-cont):not(.sp-preset-cont)').forEach(btn => {
        const m = (btn.getAttribute('onclick') || '').match(/\((\d+)\)/);
        if (m) btn.classList.toggle('active', Number(m[1]) === pcs);
      });

      document.getElementById('bomKpiBoxCarton')?.classList.toggle('highlight', orderMode === 'CARTON');
      document.getElementById('bomKpiBoxFruit')?.classList.toggle('highlight', orderMode === 'FRUIT');

      let totalCostFruit = 0;
      let totalCostCarton = 0;

      (window.bomMaterialsList || []).forEach((row, idx) => {
        const calc = tinhChiPhiMotDongBom(row, pcs, orderMode, orderSl);
        totalCostFruit += calc.costPerFruit;
        totalCostCarton += calc.costPerCarton;
        const subEl = document.getElementById(`bomSubCalc_${idx}`);
        if (subEl) subEl.innerHTML = calc.formulaNote;
      });

      const factor = 1 + (marginPct / 100);
      const goodsSellPerFruit = Math.max(0, totalCostFruit * factor);
      const goodsSellPerCarton = Math.max(0, totalCostCarton * factor);

      // Chỉ cộng phần Chi phí chung cả đơn khi người dùng ĐANG MỞ khung Chi phí chung VÀ có chi phí > 0
      const ordAlloc = tinhThongSoPhanBoLogisticsDon(pcs);
      const hasActiveSharedCost = Boolean(ordAlloc.isEnabled && ordAlloc.totalLogisticsVnd > 0);
      const logFactor = ordAlloc.markupOnLogistics ? factor : 1;
      const logSellPerCarton = hasActiveSharedCost ? (ordAlloc.costPerCartonVnd * logFactor) : 0;
      const logSellPerFruit = hasActiveSharedCost ? (ordAlloc.costPerFruitVnd * logFactor) : 0;

      const finalSellPerFruit = goodsSellPerFruit + logSellPerFruit;
      const finalSellPerCarton = goodsSellPerCarton + logSellPerCarton;

      const lblCartonTitle = document.getElementById('bomLblCartonTitle');
      if (lblCartonTitle) lblCartonTitle.innerText = `Giá thành / 1 Thùng (${pcs} trái)`;

      const outFruit = document.getElementById('bomOutPricePerFruit');
      const subFruit = document.getElementById('bomOutSubFruit');
      if (outFruit) {
        outFruit.innerText = `${dinhDangTienGonVN(finalSellPerFruit)} đ`;
        outFruit.style.color = (orderMode === 'FRUIT') ? '#047857' : '#0f172a';
      }
      if (subFruit) {
        subFruit.innerText = hasActiveSharedCost
          ? `Hàng: ${dinhDangTienGonVN(goodsSellPerFruit)} + Cước: ${dinhDangTienGonVN(logSellPerFruit)} đ`
          : (marginPct !== 0 ? `Vốn: ${dinhDangTienGonVN(totalCostFruit)} đ (+${marginPct}%)` : `Giá vốn gốc: ${dinhDangTienGonVN(totalCostFruit)} đ/trái`);
      }

      const outCarton = document.getElementById('bomOutPricePerCarton');
      const subCarton = document.getElementById('bomOutSubCarton');
      if (outCarton) {
        outCarton.innerText = `${dinhDangTienGonVN(finalSellPerCarton)} đ`;
        outCarton.style.color = (orderMode === 'CARTON') ? '#047857' : '#0f172a';
      }
      if (subCarton) {
        subCarton.innerText = hasActiveSharedCost
          ? `Hàng: ${dinhDangTienGonVN(goodsSellPerCarton)} + Cước: ${dinhDangTienGonVN(logSellPerCarton)} đ`
          : (marginPct !== 0 ? `Vốn: ${dinhDangTienGonVN(totalCostCarton)} đ (+${marginPct}%)` : `Giá vốn gốc: ${dinhDangTienGonVN(totalCostCarton)} đ/thùng`);
      }

      // Tính tổng dòng sản phẩm đang nhập (chỉ nhân theo quy mô Cont khi ĐANG MỞ Chi phí chung có cước > 0)
      const effDisplaySl = (orderSl <= 1 && hasActiveSharedCost && ordAlloc.totalAllocUnits > 1)
        ? ordAlloc.totalAllocUnits
        : orderSl;
      const qtyDescEl = document.getElementById('bomOutOrderQtyDesc');
      const orderTotalEl = document.getElementById('bomOutOrderTotalVnd');
      const profitDescEl = document.getElementById('bomOutOrderProfitDesc');

      let lineCostVnd = 0;
      let lineSellVnd = 0;
      if (orderMode === 'CARTON') {
        const totalFruits = effDisplaySl * pcs;
        lineCostVnd = (totalCostCarton + (hasActiveSharedCost ? ordAlloc.costPerCartonVnd : 0)) * effDisplaySl;
        lineSellVnd = finalSellPerCarton * effDisplaySl;
        if (qtyDescEl) qtyDescEl.innerText = `Tổng (${effDisplaySl.toLocaleString('vi-VN')} Thùng = ${totalFruits.toLocaleString('vi-VN')} Trái):`;
      } else {
        const equivCartons = effDisplaySl / pcs;
        const ctnStr = Number.isInteger(equivCartons) ? equivCartons.toLocaleString('vi-VN') : equivCartons.toFixed(1);
        lineCostVnd = (totalCostFruit + (hasActiveSharedCost ? ordAlloc.costPerFruitVnd : 0)) * effDisplaySl;
        lineSellVnd = finalSellPerFruit * effDisplaySl;
        if (qtyDescEl) qtyDescEl.innerText = `Tổng (${effDisplaySl.toLocaleString('vi-VN')} Trái ≈ ${ctnStr} Thùng):`;
      }

      if (orderTotalEl) orderTotalEl.innerText = `${Math.round(lineSellVnd).toLocaleString('vi-VN')} đ`;
      if (profitDescEl) {
        const profitVnd = lineSellVnd - lineCostVnd;
        profitDescEl.innerText = (marginPct !== 0)
          ? `Tổng vốn: ${Math.round(lineCostVnd).toLocaleString('vi-VN')} đ • Lãi: ${Math.round(profitVnd).toLocaleString('vi-VN')} đ`
          : `Tổng giá vốn: ${Math.round(lineCostVnd).toLocaleString('vi-VN')} đ`;
      }

      const isDomestic = (window.cheDoHienTai === 'BG_VN' || window.cheDoHienTai === 'XK');
      const activeCur = isDomestic ? 'VND' : (document.getElementById('inCurrency')?.value || 'USD');
      const goodsUnitVnd = (orderMode === 'CARTON') ? goodsSellPerCarton : goodsSellPerFruit;
      const logUnitVnd = (orderMode === 'CARTON') ? logSellPerCarton : logSellPerFruit;
      const unitSellVnd = goodsUnitVnd + logUnitVnd;
      const unitDvt = isDomestic
        ? (orderMode === 'CARTON' ? 'Thùng' : 'Trái')
        : (orderMode === 'CARTON' ? 'CTN' : 'PCS');

      const allocNoteEl = document.getElementById('bomAllocatedLogisticsNote');
      if (allocNoteEl) {
        if (hasActiveSharedCost) {
          allocNoteEl.style.display = 'flex';
          const fxRateTmp = layTyGiaQuyRaVnd(activeCur);
          const logFxTxt = (activeCur !== 'VND') ? ` (≈ +${(logUnitVnd / fxRateTmp).toFixed(2)} ${activeCur}/${unitDvt})` : '';
          allocNoteEl.innerHTML = `<span>🚢 Đã cộng chi phí chung (${ordAlloc.totalAllocUnits.toLocaleString('vi-VN')} ${ordAlloc.unitLabel}):</span><b>+${dinhDangTienGonVN(logUnitVnd)} đ/${unitDvt}${logFxTxt}</b>`;
        } else {
          allocNoteEl.style.display = 'none';
          allocNoteEl.innerHTML = '';
        }
      }

      const fxHintEl = document.getElementById('bomOutFxHint');
      const btnApply = document.getElementById('btnApplyBomPrice');
      if (activeCur !== 'VND') {
        const fxRate = layTyGiaQuyRaVnd(activeCur);
        const unitFx = (unitSellVnd / fxRate).toFixed(2);
        if (fxHintEl) fxHintEl.innerText = `≈ ${unitFx} ${activeCur}/${unitDvt}`;
        if (btnApply) {
          if (hasActiveSharedCost) {
            const goodsFx = (goodsUnitVnd / fxRate).toFixed(2);
            const logFx = (logUnitVnd / fxRate).toFixed(2);
            btnApply.innerText = `Áp ${unitFx} ${activeCur}/${unitDvt} (Hàng ${goodsFx} + Cước ${logFx}) Vào Đơn Giá SP`;
          } else {
            btnApply.innerText = `Áp ${unitFx} ${activeCur}/${unitDvt} (${dinhDangTienGonVN(unitSellVnd)} đ) Vào Đơn Giá SP`;
          }
        }
      } else {
        if (fxHintEl) fxHintEl.innerText = `${dinhDangTienGonVN(unitSellVnd)} đ/${unitDvt}`;
        if (btnApply) {
          btnApply.innerText = hasActiveSharedCost
            ? `Áp ${Math.round(unitSellVnd).toLocaleString('vi-VN')} đ/${unitDvt} (Đã gồm cước) Vào Đơn Giá SP`
            : `Áp ${Math.round(unitSellVnd).toLocaleString('vi-VN')} đ/${unitDvt} Vào Đơn Giá SP`;
        }
      }

      const quickSub = document.getElementById('bomQuickSummarySub');
      if (quickSub) {
        if (window.bomMaterialsList && window.bomMaterialsList.length > 0) {
          quickSub.innerText = `${window.bomMaterialsList.length} NL (${pcs} trái/thùng) • ${dinhDangTienGonVN(finalSellPerFruit)} đ/trái • ${dinhDangTienGonVN(finalSellPerCarton)} đ/thùng`;
        } else {
          quickSub.innerText = 'Chia theo số trái/thùng • Tính theo Trái hoặc Thùng';
        }
      }

      if (!skipOrderRefresh && typeof window.tinhChiPhiLogisticsCaDon === 'function') {
        window.tinhChiPhiLogisticsCaDon(false, true);
      }

      if (markDirty && !dangNapDuLieuDon) {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.tuDongLuuLenCloud();
      }
    };

    window.apGiaThanhVaoDonGiaSP = function() {
      const hasBomItems = Boolean(window.bomMaterialsList && window.bomMaterialsList.length > 0);
      const hasActiveOrdItems = Boolean(window.ordLogisticsEnabled && window.orderLogisticsList && window.orderLogisticsList.length > 0);
      if (!hasBomItems && !hasActiveOrdItems) {
        hienToast('⚠️ Hãy thêm ít nhất 1 dòng nguyên liệu (hoặc mở Chi phí chung) trước khi áp giá!');
        return;
      }

      const pcs = Math.max(1, parseFloat(document.getElementById('bomPcsPerCarton')?.value) || 9);
      const orderMode = document.getElementById('bomOrderCalcMode')?.value || 'CARTON';
      const orderSl = Math.max(0, parseFloat(document.getElementById('inSL')?.value) || 1);
      const marginPct = parseFloat(document.getElementById('bomMarginPct')?.value) || 0;

      let totalCostFruit = 0;
      let totalCostCarton = 0;
      (window.bomMaterialsList || []).forEach(row => {
        const c = tinhChiPhiMotDongBom(row, pcs, orderMode, orderSl);
        totalCostFruit += c.costPerFruit;
        totalCostCarton += c.costPerCarton;
      });

      const factor = 1 + (marginPct / 100);
      const goodsUnitVnd = ((orderMode === 'CARTON') ? totalCostCarton : totalCostFruit) * factor;

      const ordAlloc = tinhThongSoPhanBoLogisticsDon(pcs);
      const hasActiveSharedCost = Boolean(ordAlloc.isEnabled && ordAlloc.totalLogisticsVnd > 0);
      const logFactor = ordAlloc.markupOnLogistics ? factor : 1;
      const logUnitVnd = hasActiveSharedCost
        ? (((orderMode === 'CARTON') ? ordAlloc.costPerCartonVnd : ordAlloc.costPerFruitVnd) * logFactor)
        : 0;
      const unitSellVnd = goodsUnitVnd + logUnitVnd;

      const isDomestic = (window.cheDoHienTai === 'BG_VN' || window.cheDoHienTai === 'XK');
      const activeCur = isDomestic ? 'VND' : (document.getElementById('inCurrency')?.value || 'USD');
      const unitDvt = isDomestic
        ? (orderMode === 'CARTON' ? 'Thùng' : 'Trái')
        : (orderMode === 'CARTON' ? 'CTN' : 'PCS');

      let finalPrice = Math.round(unitSellVnd);
      let baseGoodsCur = Math.round(goodsUnitVnd);
      let appliedLogCur = Math.round(logUnitVnd);
      if (activeCur !== 'VND') {
        const fxRate = layTyGiaQuyRaVnd(activeCur);
        finalPrice = Number((unitSellVnd / fxRate).toFixed(2));
        baseGoodsCur = Number((goodsUnitVnd / fxRate).toFixed(4));
        appliedLogCur = Number((logUnitVnd / fxRate).toFixed(4));
      }

      duLieuDaThayDoiBoiNguoiDung = true;
      window.draftGiaAppliedOrderCostCur = appliedLogCur;
      window.draftBaseGoodsPriceCur = (appliedLogCur > 0) ? baseGoodsCur : undefined;
      if (document.getElementById('inDVT')) document.getElementById('inDVT').value = unitDvt;
      if (document.getElementById('inGia')) document.getElementById('inGia').value = String(finalPrice);

      renderTable();
      hienToast(`✅ Đã áp giá thành ${finalPrice.toLocaleString('vi-VN')} ${activeCur}/${unitDvt} vào ô Đơn giá sản phẩm!`);
    };

    window.thuThapDuLieuBomHienTai = function() {
      return {
        isOpen: Boolean(document.getElementById('sapBomCostingWrap')?.classList.contains('open')),
        pcsPerCarton: parseFloat(document.getElementById('bomPcsPerCarton')?.value) || 9,
        orderCalcMode: document.getElementById('bomOrderCalcMode')?.value || 'CARTON',
        marginPct: parseFloat(document.getElementById('bomMarginPct')?.value) || 0,
        items: JSON.parse(JSON.stringify(window.bomMaterialsList || []))
      };
    };

    window.khoiPhucDuLieuBomTuObject = function(bomObj, autoOpenIfHasItems = false) {
      if (!bomObj || typeof bomObj !== 'object') return;
      if (document.getElementById('bomPcsPerCarton') && bomObj.pcsPerCarton) {
        document.getElementById('bomPcsPerCarton').value = String(bomObj.pcsPerCarton);
      }
      if (document.getElementById('bomOrderCalcMode') && bomObj.orderCalcMode) {
        document.getElementById('bomOrderCalcMode').value = bomObj.orderCalcMode;
      }
      if (document.getElementById('bomMarginPct') && bomObj.marginPct !== undefined) {
        document.getElementById('bomMarginPct').value = String(bomObj.marginPct);
      }
      window.bomMaterialsList = Array.isArray(bomObj.items) ? JSON.parse(JSON.stringify(bomObj.items)) : [];
      if (autoOpenIfHasItems && window.bomMaterialsList.length > 0) {
        window.batTatKhungTinhGiaNguyenLieu(true);
      } else if (typeof bomObj.isOpen === 'boolean') {
        window.batTatKhungTinhGiaNguyenLieu(bomObj.isOpen);
      }
      window.renderDanhSachNguyenLieuBom();
    };

    // -----------------------------------------------------
    // TIER 2: CHI PHÍ CHUNG CẢ ĐƠN / CONTAINER LỒNG TRONG BẢNG TÍNH GIÁ
    //         (CHỈ KHI NHẤN MỞ MỚI TÍNH VÀO ĐƠN GIÁ; KHI ĐÓNG SẼ TẮT CỘNG CƯỚC)
    // -----------------------------------------------------
    window.batTatKhungChiPhiCaDon = function(forceState, silent = false) {
      const wrap = document.getElementById('sapOrderLogisticsWrap');
      const chev = document.getElementById('ordCostExpandChevron');
      const shouldOpen = (typeof forceState === 'boolean') ? forceState : !Boolean(window.ordLogisticsEnabled);
      window.ordLogisticsEnabled = shouldOpen;
      if (wrap) wrap.classList.toggle('open', shouldOpen);
      if (chev) chev.innerText = shouldOpen ? 'Đóng (Bỏ tính) ▴' : 'Mở tính phí ▾';

      if (!silent && !dangNapDuLieuDon) {
        if (!shouldOpen) {
          const hadAppliedCart = (window.gioHang || []).some(it => (Number(it.appliedOrderCostInCur) || 0) > 0);
          const hadAppliedDraft = (Number(window.draftGiaAppliedOrderCostCur) || 0) > 0;
          if (hadAppliedCart || hadAppliedDraft) {
            window.goChiPhiDonKhoiDonGiaSP(true);
          }
        }
        window.tinhChiPhiLogisticsCaDon(true);
      }
    };

    function tinhTongSanLuongGioHangTheoDonVi(targetUnitType, defaultPcs = 9) {
      let sum = 0;
      (window.gioHang || []).forEach(it => {
        const slPerCont = Math.max(0, Number(it.sl) || 0);
        const soCont = Math.max(0.1, Number(it.soCont) || 1);
        const sl = slPerCont * soCont;
        const itPcs = Math.max(1, Number(it.bomSnapshot?.pcsPerCarton) || bocTachSoTraiTuMoTa(it.tenSP) || defaultPcs || 9);
        const isFruit = laDonViTinhTheoTrai(it.dvt);
        if (targetUnitType === 'CARTON') {
          sum += isFruit ? (sl / itPcs) : sl;
        } else {
          sum += isFruit ? sl : (sl * itPcs);
        }
      });
      return sum;
    }

    function tinhThongSoPhanBoLogisticsDon(pcsOverride) {
      const isEnabled = Boolean(window.ordLogisticsEnabled);
      const pcsRef = Math.max(1, Number(pcsOverride) || parseFloat(document.getElementById('bomPcsPerCarton')?.value) || 9);
      const contCountRaw = parseFloat(document.getElementById('ordContCount')?.value);
      const contCount = (contCountRaw && contCountRaw > 0) ? contCountRaw : 1;
      const qtySource = document.getElementById('ordAllocQtySource')?.value || 'CONT_STD';
      const unitsPerContRaw = parseFloat(document.getElementById('ordUnitsPerCont')?.value);
      const unitsPerCont = (unitsPerContRaw && unitsPerContRaw > 0) ? unitsPerContRaw : 1980;
      const allocUnitType = document.getElementById('ordAllocUnitType')?.value || 'CARTON';
      const markupOnLogistics = Boolean(document.getElementById('chkMarkupOnLogistics')?.checked);

      const cartSum = tinhTongSanLuongGioHangTheoDonVi(allocUnitType, pcsRef);
      const draftSl = (Math.max(0, parseFloat(document.getElementById('inSL')?.value) || 0))
        * (Math.max(0.1, parseFloat(document.getElementById('inSoCont')?.value) || 1));

      let totalAllocUnits = contCount * unitsPerCont;
      let usedCartFallback = false;
      if (qtySource === 'CART_SUM') {
        if (cartSum > 0) {
          totalAllocUnits = cartSum;
        } else if (draftSl > 1) {
          totalAllocUnits = draftSl;
        } else {
          totalAllocUnits = contCount * unitsPerCont;
          usedCartFallback = true;
        }
      }
      totalAllocUnits = Math.max(1, totalAllocUnits);

      let rawTotalLogisticsVnd = 0;
      (window.orderLogisticsList || []).forEach(row => {
        const fx = layTyGiaQuyRaVnd(row.tienTe || 'VND');
        const mult = (row.phamVi === 'PER_CONT') ? contCount : 1;
        rawTotalLogisticsVnd += (Number(row.soTien) || 0) * mult * fx;
      });

      let rawCostPerCartonVnd = 0;
      let rawCostPerFruitVnd = 0;
      if (allocUnitType === 'CARTON') {
        rawCostPerCartonVnd = rawTotalLogisticsVnd / totalAllocUnits;
        rawCostPerFruitVnd = rawCostPerCartonVnd / pcsRef;
      } else {
        rawCostPerFruitVnd = rawTotalLogisticsVnd / totalAllocUnits;
        rawCostPerCartonVnd = rawCostPerFruitVnd * pcsRef;
      }

      // Khi khung Chi phí chung đang ĐÓNG -> không cộng chi phí chung vào đơn giá
      const totalLogisticsVnd = isEnabled ? rawTotalLogisticsVnd : 0;
      const costPerCartonVnd = isEnabled ? rawCostPerCartonVnd : 0;
      const costPerFruitVnd = isEnabled ? rawCostPerFruitVnd : 0;

      return {
        isEnabled,
        pcsRef,
        contCount,
        qtySource,
        unitsPerCont,
        allocUnitType,
        unitLabel: (allocUnitType === 'CARTON') ? 'Thùng' : 'Trái',
        markupOnLogistics,
        cartSum,
        usedCartFallback,
        totalAllocUnits,
        rawTotalLogisticsVnd,
        rawCostPerCartonVnd,
        rawCostPerFruitVnd,
        totalLogisticsVnd,
        costPerCartonVnd,
        costPerFruitVnd
      };
    }

    window.doiNguonSlChiaCuoc = function() {
      const src = document.getElementById('ordAllocQtySource')?.value || 'CONT_STD';
      const wrapUnits = document.getElementById('wrapOrdUnitsPerCont');
      if (wrapUnits) {
        wrapUnits.style.opacity = (src === 'CART_SUM') ? '0.52' : '1';
      }
      window.tinhChiPhiLogisticsCaDon(true);
    };

    window.chonNhanhQuyCachCont = function(units) {
      if (document.getElementById('ordAllocQtySource')) document.getElementById('ordAllocQtySource').value = 'CONT_STD';
      if (document.getElementById('ordAllocUnitType')) document.getElementById('ordAllocUnitType').value = 'CARTON';
      if (document.getElementById('ordUnitsPerCont')) document.getElementById('ordUnitsPerCont').value = String(units);
      const wrapUnits = document.getElementById('wrapOrdUnitsPerCont');
      if (wrapUnits) wrapUnits.style.opacity = '1';
      window.tinhChiPhiLogisticsCaDon(true);
    };

    window.chonLayTongSlGioHangChoLogistics = function() {
      if (document.getElementById('ordAllocQtySource')) document.getElementById('ordAllocQtySource').value = 'CART_SUM';
      window.doiNguonSlChiaCuoc();
    };

    window.dienNhanhMauChiPhiDon = function(tenCP, phamVi = 'PER_CONT', tienTe = 'VND') {
      const tenEl = document.getElementById('ordInTenCP');
      const pvEl = document.getElementById('ordInPhamVi');
      const curEl = document.getElementById('ordInTienTe');
      const giaEl = document.getElementById('ordInSoTien');
      if (tenEl) tenEl.value = tenCP;
      if (pvEl) pvEl.value = phamVi;
      if (curEl) curEl.value = tienTe;
      giaEl?.focus();
    };

    function themMucMasterVaoChiPhiCaDon(item, silent = false) {
      if (!item) return;
      duLieuDaThayDoiBoiNguoiDung = true;
      const phamVi = (item.loaiTinh === 'PER_ORDER') ? 'PER_ORDER' : 'PER_CONT';
      const soTien = (Number(item.donGia) || 0) * (Number(item.dinhMuc) > 0 ? Number(item.dinhMuc) : 1);
      window.orderLogisticsList.push({
        id: Date.now() + Math.floor(Math.random() * 999),
        maCP: item.maNL || item.docId,
        tenCP: item.tenNL,
        phamVi,
        soTien,
        tienTe: String(item.tienTe || 'VND').toUpperCase()
      });
      window.renderDanhSachChiPhiLogisticsDon();
      window.tinhChiPhiLogisticsCaDon(true);
      if (!silent) {
        hienToast(`🚢 Đã thêm [${item.tenNL}] vào Chi Phí Chung Cả Đơn / Container!`);
      }
    }

    window.chonChiPhiDonTuMaster = function() {
      const sel = document.getElementById('ordCostMasterSelect');
      if (!sel || !sel.value) return;
      const item = window.masterCache.nl?.[sel.value];
      sel.value = '';
      if (!item) return;
      themMucMasterVaoChiPhiCaDon(item, false);
    };

    window.themDongChiPhiLogisticsDon = function() {
      const tenEl = document.getElementById('ordInTenCP');
      const pvEl = document.getElementById('ordInPhamVi');
      const giaEl = document.getElementById('ordInSoTien');
      const curEl = document.getElementById('ordInTienTe');

      const tenCP = tenEl?.value.trim() || '';
      const phamVi = pvEl?.value || 'PER_CONT';
      const soTien = parseFloat(giaEl?.value) || 0;
      const tienTe = (curEl?.value || 'VND').toUpperCase();

      if (!tenCP) {
        hienToast('⚠️ Vui lòng nhập tên khoản chi phí (VD: Cước biển, Kéo cont, Hải quan...)!');
        tenEl?.focus();
        return;
      }

      duLieuDaThayDoiBoiNguoiDung = true;
      window.orderLogisticsList.push({
        id: Date.now() + Math.floor(Math.random() * 999),
        maCP: 'LOG' + (window.orderLogisticsList.length + 1),
        tenCP,
        phamVi,
        soTien,
        tienTe
      });

      if (tenEl) tenEl.value = '';
      if (giaEl) giaEl.value = '';

      window.renderDanhSachChiPhiLogisticsDon();
      window.tinhChiPhiLogisticsCaDon(true);
    };

    window.luuChiPhiDonTuStudioVaoMaster = async function() {
      const tenNL = document.getElementById('ordInTenCP')?.value.trim() || '';
      const loaiTinh = document.getElementById('ordInPhamVi')?.value || 'PER_CONT';
      const donGia = parseFloat(document.getElementById('ordInSoTien')?.value) || 0;
      const tienTe = (document.getElementById('ordInTienTe')?.value || 'VND').toUpperCase();

      if (!tenNL) {
        hienToast('⚠️ Nhập Tên khoản chi phí và Số tiền trước khi bấm + Master!');
        document.getElementById('ordInTenCP')?.focus();
        return;
      }

      const docId = 'LOG_' + Date.now().toString().slice(-6);
      try {
        await db.collection('DM_NguyenLieu').doc(docId).set({
          maNL: docId,
          tenNL,
          phanLoai: 'LOGISTICS',
          loaiTinh,
          donGia,
          tienTe,
          dinhMuc: 1,
          ghiChu: 'Chi phí Logistics / Cước tạo từ Studio',
          updatedAt: new Date().toISOString()
        }, { merge: true });
        hienToast(`💾 Đã lưu [${tenNL}] vào Master Data & thêm vào chi phí đơn!`);
        window.themDongChiPhiLogisticsDon();
      } catch (err) {
        hienToast('❌ Lỗi lưu Master Data: ' + err.message);
      }
    };

    window.xoaDongChiPhiLogisticsDon = function(idx) {
      if (idx < 0 || idx >= window.orderLogisticsList.length) return;
      duLieuDaThayDoiBoiNguoiDung = true;
      window.orderLogisticsList.splice(idx, 1);
      window.renderDanhSachChiPhiLogisticsDon();
      window.tinhChiPhiLogisticsCaDon(true);
    };

    window.xoaTatCaChiPhiLogisticsDon = function() {
      if (!window.orderLogisticsList.length) return;
      duLieuDaThayDoiBoiNguoiDung = true;
      window.orderLogisticsList = [];
      window.renderDanhSachChiPhiLogisticsDon();
      window.tinhChiPhiLogisticsCaDon(true);
      hienToast('🧹 Đã làm trống danh sách chi phí cả đơn!');
    };

    window.capNhatDongChiPhiLogisticsDon = function(idx, field, rawVal) {
      const row = window.orderLogisticsList[idx];
      if (!row) return;
      duLieuDaThayDoiBoiNguoiDung = true;
      if (field === 'phamVi') {
        row.phamVi = rawVal;
      } else if (field === 'soTien') {
        row.soTien = Math.max(0, parseFloat(rawVal) || 0);
      } else if (field === 'tienTe') {
        row.tienTe = String(rawVal || 'VND').toUpperCase();
      } else if (field === 'tenCP') {
        row.tenCP = String(rawVal || '').trim() || row.tenCP;
      }
      window.tinhChiPhiLogisticsCaDon(true);
    };

    function taoChuoiDienGiaiMotDongLogistics(row, allocInfo, activeCur, activeFx) {
      const cur = String(row.tienTe || 'VND').toUpperCase();
      const fx = layTyGiaQuyRaVnd(cur);
      const mult = (row.phamVi === 'PER_CONT') ? allocInfo.contCount : 1;
      const lineVnd = (Number(row.soTien) || 0) * mult * fx;
      const perUnitVnd = (allocInfo.allocUnitType === 'CARTON')
        ? (lineVnd / allocInfo.totalAllocUnits)
        : (lineVnd / allocInfo.totalAllocUnits);

      const leftParts = [];
      if (row.phamVi === 'PER_CONT') {
        leftParts.push(`${dinhDangTienTheoLoai(row.soTien, cur)} × ${allocInfo.contCount} Cont`);
      } else {
        leftParts.push(`${dinhDangTienTheoLoai(row.soTien, cur)}/lô`);
      }
      if (cur !== 'VND') {
        leftParts.push(`= ${Math.round(lineVnd).toLocaleString('vi-VN')} đ`);
      }

      const fxUnitSuffix = (activeCur !== 'VND')
        ? ` (≈ +${(perUnitVnd / activeFx).toFixed(2)} ${activeCur})`
        : '';
      return `<span>${leftParts.join(' ')}</span><b>+${dinhDangTienGonVN(perUnitVnd)} đ/${allocInfo.unitLabel.toLowerCase()}${fxUnitSuffix}</b>`;
    }

    window.renderDanhSachChiPhiLogisticsDon = function() {
      const container = document.getElementById('ordCostItemsContainer');
      if (!container) return;

      if (!window.orderLogisticsList || window.orderLogisticsList.length === 0) {
        container.innerHTML = '<div style="text-align:center;color:#94a3b8;font-size:11.5px;padding:10px;background:#ffffff;border:1px dashed #cbd5e1;border-radius:8px;">Chưa có chi phí cả đơn (Cước biển, Kéo cont, Hải quan...).</div>';
        window.tinhChiPhiLogisticsCaDon(false);
        return;
      }

      const allocInfo = tinhThongSoPhanBoLogisticsDon();
      const isDomestic = (window.cheDoHienTai === 'BG_VN' || window.cheDoHienTai === 'XK');
      const activeCur = isDomestic ? 'VND' : (document.getElementById('inCurrency')?.value || 'USD');
      const activeFx = layTyGiaQuyRaVnd(activeCur);
      const curList = ['VND', 'USD', 'CNY', 'EUR'];

      const htmlCards = window.orderLogisticsList.map((row, idx) => {
        const subNote = taoChuoiDienGiaiMotDongLogistics(row, allocInfo, activeCur, activeFx);
        const curOpts = curList.map(c => `<option value="${c}" ${row.tienTe === c ? 'selected' : ''}>${c === 'VND' ? 'VNĐ' : c}</option>`).join('');
        return `
          <div class="bom-item-card" style="border-color:#bae6fd;">
            <div class="bom-item-top">
              <span style="font-size:11.5px;font-weight:800;color:#0c4a6e;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx + 1}. ${escapeHtml(row.tenCP)}</span>
              <button type="button" class="bom-btn-del" onclick="xoaDongChiPhiLogisticsDon(${idx})" title="Xóa khoản chi phí này">✕</button>
            </div>
            <div class="ordcost-item-controls">
              <select class="ordcost-scope-sel" onchange="capNhatDongChiPhiLogisticsDon(${idx}, 'phamVi', this.value)" title="Tính nhân theo Số Cont hay cố định Cả Lô">
                <option value="PER_CONT" ${row.phamVi === 'PER_CONT' ? 'selected' : ''}>× Theo Số Cont</option>
                <option value="PER_ORDER" ${row.phamVi === 'PER_ORDER' ? 'selected' : ''}>Cả Lô / Đơn</option>
              </select>
              <input type="number" inputmode="decimal" value="${row.soTien}" min="0" step="any" title="Số tiền chi phí" placeholder="Số tiền" oninput="capNhatDongChiPhiLogisticsDon(${idx}, 'soTien', this.value)">
              <select onchange="capNhatDongChiPhiLogisticsDon(${idx}, 'tienTe', this.value)" title="Đơn vị tiền tệ" style="color:#0369a1;">
                ${curOpts}
              </select>
            </div>
            <div class="bom-item-subcalc" id="ordSubCalc_${idx}" style="background:#f0f9ff;color:#0c4a6e;">${subNote}</div>
          </div>`;
      });

      container.innerHTML = htmlCards.join('');
      window.tinhChiPhiLogisticsCaDon(false);
    };

    window.tinhChiPhiLogisticsCaDon = function(markDirty = false, skipBomRefresh = false) {
      const alloc = tinhThongSoPhanBoLogisticsDon();
      const isDomestic = (window.cheDoHienTai === 'BG_VN' || window.cheDoHienTai === 'XK');
      const activeCur = isDomestic ? 'VND' : (document.getElementById('inCurrency')?.value || 'USD');
      const activeFx = layTyGiaQuyRaVnd(activeCur);

      // Đồng bộ nút chọn nhanh Cont (950 / 1950 / 2050 / 2160 / Theo Giỏ hàng)
      document.querySelectorAll('.ord-preset-cont').forEach(btn => {
        if (btn.id === 'btnPresetCartSum') {
          btn.classList.toggle('active', alloc.qtySource === 'CART_SUM');
        } else {
          const m = (btn.getAttribute('onclick') || '').match(/\((\d+)\)/);
          if (m) btn.classList.toggle('active', alloc.qtySource === 'CONT_STD' && alloc.allocUnitType === 'CARTON' && Number(m[1]) === alloc.unitsPerCont);
        }
      });

      const lblUnitsCont = document.getElementById('lblOrdUnitsPerCont');
      if (lblUnitsCont) {
        lblUnitsCont.innerText = `SL ${alloc.unitLabel} đóng / 1 Cont (nhập tay)`;
      }

      const volPill = document.getElementById('ordTotalVolumeSummary');
      if (volPill) {
        const totalStr = Number.isInteger(alloc.totalAllocUnits)
          ? alloc.totalAllocUnits.toLocaleString('vi-VN')
          : alloc.totalAllocUnits.toFixed(1);
        if (alloc.qtySource === 'CART_SUM') {
          volPill.innerHTML = alloc.usedCartFallback
            ? `⚠️ Giỏ hàng đang trống / SL = 1 ➔ tạm chia theo <b>${totalStr} ${alloc.unitLabel}</b> (${alloc.contCount} Cont × ${alloc.unitsPerCont.toLocaleString('vi-VN')})`
            : `Đang chia theo Tổng SL Giỏ hàng: <b>${totalStr} ${alloc.unitLabel}</b> (${window.gioHang.length} dòng SP)`;
        } else {
          const otherCount = (alloc.allocUnitType === 'CARTON')
            ? `≈ ${(alloc.totalAllocUnits * alloc.pcsRef).toLocaleString('vi-VN')} Trái`
            : `≈ ${(alloc.totalAllocUnits / alloc.pcsRef).toFixed(1)} Thùng`;
          volPill.innerHTML = `Tổng sản lượng chia cước: <b>${totalStr} ${alloc.unitLabel}</b> (${alloc.contCount} Cont × ${alloc.unitsPerCont.toLocaleString('vi-VN')} • ${otherCount})`;
        }
      }

      // Cập nhật diễn giải từng dòng cước mà không làm mất focus ô đang gõ
      (window.orderLogisticsList || []).forEach((row, idx) => {
        const subEl = document.getElementById(`ordSubCalc_${idx}`);
        if (subEl) subEl.innerHTML = taoChuoiDienGiaiMotDongLogistics(row, alloc, activeCur, activeFx);
      });

      const draftMargin = parseFloat(document.getElementById('bomMarginPct')?.value) || 0;
      const logFactor = alloc.markupOnLogistics ? (1 + draftMargin / 100) : 1;
      const rawSellPerCarton = alloc.rawCostPerCartonVnd * logFactor;
      const rawSellPerFruit = alloc.rawCostPerFruitVnd * logFactor;
      const primaryRawUnitVnd = (alloc.allocUnitType === 'CARTON') ? rawSellPerCarton : rawSellPerFruit;
      const primaryUnitVnd = alloc.isEnabled ? primaryRawUnitVnd : 0;
      const primaryUnitDvt = isDomestic
        ? (alloc.allocUnitType === 'CARTON' ? 'Thùng' : 'Trái')
        : (alloc.allocUnitType === 'CARTON' ? 'CTN' : 'PCS');

      const outTotalVnd = document.getElementById('ordOutTotalLogisticsVnd');
      const outTotalFx = document.getElementById('ordOutTotalLogisticsFx');
      if (outTotalVnd) outTotalVnd.innerText = `${Math.round(alloc.rawTotalLogisticsVnd).toLocaleString('vi-VN')} đ`;
      if (outTotalFx) {
        const countItems = (window.orderLogisticsList || []).length;
        outTotalFx.innerText = (activeCur !== 'VND' && alloc.rawTotalLogisticsVnd > 0)
          ? `≈ ${(alloc.rawTotalLogisticsVnd / activeFx).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${activeCur} (${alloc.contCount} Cont)`
          : `${countItems} khoản phí • ${alloc.contCount} Cont`;
      }

      const lblAllocTitle = document.getElementById('ordLblAllocPerUnitTitle');
      const outAllocVnd = document.getElementById('ordOutAllocPerUnitVnd');
      const outAllocSub = document.getElementById('ordOutAllocPerUnitSub');
      if (lblAllocTitle) {
        lblAllocTitle.innerText = `Cộng thêm / 1 ${alloc.unitLabel}${alloc.markupOnLogistics && draftMargin ? ` (+${draftMargin}% lãi)` : ''}`;
      }
      if (outAllocVnd) {
        outAllocVnd.innerText = `+${dinhDangTienGonVN(primaryRawUnitVnd)} đ`;
      }
      if (outAllocSub) {
        const secondaryTxt = (alloc.allocUnitType === 'CARTON')
          ? `+${dinhDangTienGonVN(rawSellPerFruit)} đ/trái`
          : `+${dinhDangTienGonVN(rawSellPerCarton)} đ/thùng`;
        const fxTxt = (activeCur !== 'VND')
          ? ` • ≈ +${(primaryRawUnitVnd / activeFx).toFixed(2)} ${activeCur}/${primaryUnitDvt}`
          : '';
        outAllocSub.innerText = `${secondaryTxt}${fxTxt}`;
      }

      // Bảng Tổng Kết Toàn Đơn Hàng (Tiền vốn hàng + Tổng Cước + Tổng Giá Vốn + Doanh thu & Lãi ròng)
      let grandGoodsCostVnd = 0;
      let grandRevenueVnd = 0;

      if (window.gioHang && window.gioHang.length > 0) {
        const allPlaceholderOnes = (alloc.qtySource === 'CONT_STD')
          && alloc.totalAllocUnits > window.gioHang.length
          && window.gioHang.every(it => (Number(it.sl) || 1) === 1);
        const scalePerLine = allPlaceholderOnes ? (alloc.totalAllocUnits / window.gioHang.length) : 1;

        window.gioHang.forEach(it => {
          const itemCont = Math.max(0.1, Number(it.soCont) || 1);
          const effQty = (Math.max(0, Number(it.sl) || 0) * itemCont) * scalePerLine;
          const isFruitItem = laDonViTinhTheoTrai(it.dvt);
          const itemRevVnd = (Number(it.gia) || 0) * activeFx * effQty;
          grandRevenueVnd += itemRevVnd;

          const snapCalc = tinhGiaVonMotSnapshotBom(it.bomSnapshot);
          if (snapCalc) {
            const unitGoodsCost = isFruitItem ? snapCalc.costFruit : snapCalc.costCarton;
            grandGoodsCostVnd += unitGoodsCost * effQty;
          } else {
            const pureGoodsCur = Math.max(0, (Number(it.gia) || 0) - (Number(it.appliedOrderCostInCur) || 0));
            grandGoodsCostVnd += pureGoodsCur * activeFx * effQty;
          }
        });
      } else {
        // Chưa thêm vào giỏ: ước tính theo sản phẩm đang soạn × Tổng sản lượng chia cước
        const draftSnap = tinhGiaVonMotSnapshotBom({
          pcsPerCarton: alloc.pcsRef,
          orderCalcMode: alloc.allocUnitType,
          marginPct: draftMargin,
          items: window.bomMaterialsList || []
        });
        const draftGiaCur = Math.max(0, parseFloat(document.getElementById('inGia')?.value) || 0);
        if (draftSnap) {
          const unitCost = (alloc.allocUnitType === 'CARTON') ? draftSnap.costCarton : draftSnap.costFruit;
          const unitGoodsSell = unitCost * (1 + draftMargin / 100);
          grandGoodsCostVnd = unitCost * alloc.totalAllocUnits;
          grandRevenueVnd = (draftGiaCur > 0)
            ? (draftGiaCur * activeFx * alloc.totalAllocUnits)
            : ((unitGoodsSell + primaryUnitVnd) * alloc.totalAllocUnits);
        } else if (draftGiaCur > 0) {
          const pureDraftCur = Math.max(0, draftGiaCur - (Number(window.draftGiaAppliedOrderCostCur) || 0));
          grandGoodsCostVnd = pureDraftCur * activeFx * alloc.totalAllocUnits;
          grandRevenueVnd = draftGiaCur * activeFx * alloc.totalAllocUnits;
        }
      }

      const grandTotalCostVnd = grandGoodsCostVnd + alloc.totalLogisticsVnd;
      const grandProfitVnd = grandRevenueVnd - grandTotalCostVnd;

      const elGoods = document.getElementById('ordSumGoodsCost');
      const elLog = document.getElementById('ordSumLogisticsCost');
      const elTotalCost = document.getElementById('ordSumTotalCost');
      const elRevProfit = document.getElementById('ordSumRevenueAndProfit');

      if (elGoods) elGoods.innerText = `${Math.round(grandGoodsCostVnd).toLocaleString('vi-VN')} đ`;
      if (elLog) elLog.innerText = `${Math.round(alloc.totalLogisticsVnd).toLocaleString('vi-VN')} đ`;
      if (elTotalCost) {
        const fxTotalCost = (activeCur !== 'VND' && grandTotalCostVnd > 0)
          ? ` (≈ ${(grandTotalCostVnd / activeFx).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${activeCur})`
          : '';
        elTotalCost.innerText = `${Math.round(grandTotalCostVnd).toLocaleString('vi-VN')} đ${fxTotalCost}`;
      }
      if (elRevProfit) {
        if (grandRevenueVnd > 0) {
          const revStr = (activeCur !== 'VND')
            ? `${(grandRevenueVnd / activeFx).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${activeCur}`
            : `${Math.round(grandRevenueVnd).toLocaleString('vi-VN')} đ`;
          const sign = grandProfitVnd >= 0 ? '+' : '';
          elRevProfit.style.color = grandProfitVnd >= 0 ? '#047857' : 'var(--sap-error)';
          elRevProfit.innerText = `${revStr} • Lãi: ${sign}${Math.round(grandProfitVnd).toLocaleString('vi-VN')} đ`;
        } else {
          elRevProfit.style.color = '#047857';
          elRevProfit.innerText = '0 đ';
        }
      }

      // Cập nhật nhãn nút Phân bổ cho Giỏ hàng & nút Gỡ chi phí chung
      const btnApplyOrd = document.getElementById('btnApplyOrderLogistics');
      const btnStripOrd = document.getElementById('btnStripOrderLogistics');
      const hasCartItems = Boolean(window.gioHang && window.gioHang.length > 0);
      const hasAppliedInCart = (window.gioHang || []).some(it => (Number(it.appliedOrderCostInCur) || 0) > 0);
      const showCartAllocBtn = Boolean(alloc.isEnabled && alloc.totalLogisticsVnd > 0 && hasCartItems);

      if (btnApplyOrd) {
        btnApplyOrd.style.display = showCartAllocBtn ? 'inline-flex' : 'none';
        if (showCartAllocBtn) {
          const addStr = (activeCur !== 'VND')
            ? `+${(primaryUnitVnd / activeFx).toFixed(2)} ${activeCur}/${primaryUnitDvt}`
            : `+${Math.round(primaryUnitVnd).toLocaleString('vi-VN')} đ/${primaryUnitDvt}`;
          btnApplyOrd.innerText = hasAppliedInCart
            ? `Cập Nhật Chi Phí Chung (${addStr}) Cho ${window.gioHang.length} SP Trong Giỏ`
            : `Phân Bổ Chi Phí Chung (${addStr}) Vào ${window.gioHang.length} SP Trong Giỏ`;
        }
      }
      if (btnStripOrd) {
        btnStripOrd.style.display = hasAppliedInCart ? 'inline-flex' : 'none';
      }

      const quickOrdSub = document.getElementById('ordCostQuickSummarySub');
      if (quickOrdSub) {
        const countOrd = (window.orderLogisticsList || []).length;
        if (!alloc.isEnabled) {
          quickOrdSub.innerText = countOrd > 0
            ? `Đang tắt — không tính vào giá (đang lưu ${countOrd} khoản phí)`
            : 'Đang tắt (bấm Mở khi cần cộng Cước biển, Kéo cont...)';
        } else if (countOrd > 0 && alloc.rawTotalLogisticsVnd > 0) {
          quickOrdSub.innerText = `Đang tính: ${countOrd} khoản (${alloc.contCount} Cont • ${alloc.totalAllocUnits.toLocaleString('vi-VN')} ${alloc.unitLabel}) • +${dinhDangTienGonVN(primaryRawUnitVnd)} đ/${alloc.unitLabel.toLowerCase()}`;
        } else {
          quickOrdSub.innerText = 'Đang mở — hãy chọn hoặc nhập Cước biển, Kéo cont ở dưới';
        }
      }

      if (!skipBomRefresh && typeof window.tinhGiaThanhNguyenLieu === 'function') {
        window.tinhGiaThanhNguyenLieu(false, true);
      }

      if (markDirty && !dangNapDuLieuDon) {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.tuDongLuuLenCloud();
      }
    };

    // Phân bổ đồng loạt Cước biển / Kéo cont / Hải quan vào đơn giá các SP (Chống cộng trùng 100%)
    window.phanBoChiPhiDonVaoTatCaSP = function() {
      if (!window.orderLogisticsList || window.orderLogisticsList.length === 0) {
        hienToast('⚠️ Hãy thêm ít nhất 1 khoản Cước biển / Kéo cont / Hải quan trước khi phân bổ!');
        return;
      }
      if (!window.ordLogisticsEnabled) {
        window.batTatKhungChiPhiCaDon(true, true);
      }

      const alloc = tinhThongSoPhanBoLogisticsDon();
      const isDomestic = (window.cheDoHienTai === 'BG_VN' || window.cheDoHienTai === 'XK');
      const activeCur = isDomestic ? 'VND' : (document.getElementById('inCurrency')?.value || 'USD');
      const activeFx = layTyGiaQuyRaVnd(activeCur);
      const draftMargin = parseFloat(document.getElementById('bomMarginPct')?.value) || 0;

      duLieuDaThayDoiBoiNguoiDung = true;

      if (window.gioHang && window.gioHang.length > 0) {
        window.gioHang.forEach(it => {
          const hasPrevOrd = (Number(it.appliedOrderCostInCur) || 0) > 0;
          const pureGoodsCur = (hasPrevOrd && it.baseGoodsPriceCur !== undefined)
            ? Number(it.baseGoodsPriceCur)
            : Math.max(0, (Number(it.gia) || 0) - (Number(it.appliedOrderCostInCur) || 0));
          it.baseGoodsPriceCur = pureGoodsCur;

          const itPcs = Math.max(1, Number(it.bomSnapshot?.pcsPerCarton) || bocTachSoTraiTuMoTa(it.tenSP) || alloc.pcsRef || 9);
          const itMargin = (it.bomSnapshot && it.bomSnapshot.marginPct !== undefined)
            ? (Number(it.bomSnapshot.marginPct) || 0)
            : draftMargin;
          const logFactor = alloc.markupOnLogistics ? (1 + itMargin / 100) : 1;
          const isFruitItem = laDonViTinhTheoTrai(it.dvt);

          let rawLogUnitVnd = 0;
          if (alloc.allocUnitType === 'CARTON') {
            rawLogUnitVnd = isFruitItem ? (alloc.costPerCartonVnd / itPcs) : alloc.costPerCartonVnd;
          } else {
            rawLogUnitVnd = isFruitItem ? alloc.costPerFruitVnd : (alloc.costPerFruitVnd * itPcs);
          }
          const sellLogUnitVnd = rawLogUnitVnd * logFactor;
          const newOrdCur = (activeCur === 'VND')
            ? Math.round(sellLogUnitVnd)
            : Number((sellLogUnitVnd / activeFx).toFixed(4));
          const mergedCur = pureGoodsCur + newOrdCur;

          it.gia = (activeCur === 'VND') ? Math.round(mergedCur) : Number(mergedCur.toFixed(2));
          it.appliedOrderCostInCur = newOrdCur;
        });

        // Nếu đang ở chế độ Sửa 1 dòng trong giỏ thì đồng bộ luôn lên ô #inGia
        if (dangSuaGioIndex >= 0 && window.gioHang[dangSuaGioIndex]) {
          const curItem = window.gioHang[dangSuaGioIndex];
          if (document.getElementById('inGia')) document.getElementById('inGia').value = String(curItem.gia);
          window.draftGiaAppliedOrderCostCur = curItem.appliedOrderCostInCur;
          window.draftBaseGoodsPriceCur = curItem.baseGoodsPriceCur;
        }

        renderTable();
        updatePreview();
        hienToast(`🚢 Đã phân bổ chi phí cả đơn (${alloc.totalAllocUnits.toLocaleString('vi-VN')} ${alloc.unitLabel}) vào ${window.gioHang.length} sản phẩm!`);
      } else {
        // Khi chưa thêm SP vào giỏ: cộng phân bổ an toàn vào ô Đơn giá đang soạn
        const giaEl = document.getElementById('inGia');
        const curDraft = Math.max(0, parseFloat(giaEl?.value) || 0);
        const hasPrevDraft = (Number(window.draftGiaAppliedOrderCostCur) || 0) > 0;
        const pureDraft = (hasPrevDraft && window.draftBaseGoodsPriceCur !== undefined)
          ? Number(window.draftBaseGoodsPriceCur)
          : Math.max(0, curDraft - (Number(window.draftGiaAppliedOrderCostCur) || 0));
        window.draftBaseGoodsPriceCur = pureDraft;

        const dvtVal = document.getElementById('inDVT')?.value || (isDomestic ? 'Thùng' : 'CTN');
        const isFruitDraft = laDonViTinhTheoTrai(dvtVal);
        const logFactor = alloc.markupOnLogistics ? (1 + draftMargin / 100) : 1;
        const unitLogVnd = (isFruitDraft ? alloc.costPerFruitVnd : alloc.costPerCartonVnd) * logFactor;
        const newOrdCur = (activeCur === 'VND')
          ? Math.round(unitLogVnd)
          : Number((unitLogVnd / activeFx).toFixed(4));
        const merged = pureDraft + newOrdCur;

        if (giaEl) {
          giaEl.value = (activeCur === 'VND') ? String(Math.round(merged)) : merged.toFixed(2);
        }
        window.draftGiaAppliedOrderCostCur = newOrdCur;
        renderTable();
        hienToast(`🚢 Đã cộng cước phân bổ vào ô Đơn giá sản phẩm!`);
      }
    };

    // Gỡ phần Cước biển / Kéo cont đã phân bổ để quay về đúng Giá hàng gốc (FOB / Tại xưởng) trong 1 chạm
    window.goChiPhiDonKhoiDonGiaSP = function(silent = false) {
      const isDomestic = (window.cheDoHienTai === 'BG_VN' || window.cheDoHienTai === 'XK');
      const activeCur = isDomestic ? 'VND' : (document.getElementById('inCurrency')?.value || 'USD');
      duLieuDaThayDoiBoiNguoiDung = true;

      if (window.gioHang && window.gioHang.length > 0) {
        window.gioHang.forEach(it => {
          const applied = Number(it.appliedOrderCostInCur) || 0;
          if (applied > 0) {
            const pure = (it.baseGoodsPriceCur !== undefined)
              ? Number(it.baseGoodsPriceCur)
              : Math.max(0, (Number(it.gia) || 0) - applied);
            it.gia = (activeCur === 'VND') ? Math.round(pure) : Number(pure.toFixed(2));
            it.appliedOrderCostInCur = 0;
            delete it.baseGoodsPriceCur;
          }
        });
      }

      if ((Number(window.draftGiaAppliedOrderCostCur) || 0) > 0) {
        const giaEl = document.getElementById('inGia');
        const pureDraft = (window.draftBaseGoodsPriceCur !== undefined)
          ? Number(window.draftBaseGoodsPriceCur)
          : Math.max(0, (parseFloat(giaEl?.value) || 0) - Number(window.draftGiaAppliedOrderCostCur));
        if (giaEl) {
          giaEl.value = (activeCur === 'VND') ? String(Math.round(pureDraft)) : pureDraft.toFixed(2);
        }
        window.draftGiaAppliedOrderCostCur = 0;
        window.draftBaseGoodsPriceCur = undefined;
      }

      renderTable();
      updatePreview();
      if (!silent) {
        hienToast('↩️ Đã gỡ phần chi phí chung, đưa đơn giá về Giá hàng gốc!');
      }
    };

    window.thuThapDuLieuLogisticsDonHienTai = function() {
      return {
        isOpen: Boolean(window.ordLogisticsEnabled),
        contCount: parseFloat(document.getElementById('ordContCount')?.value) || 1,
        qtySource: document.getElementById('ordAllocQtySource')?.value || 'CONT_STD',
        unitsPerCont: parseFloat(document.getElementById('ordUnitsPerCont')?.value) || 1980,
        allocUnitType: document.getElementById('ordAllocUnitType')?.value || 'CARTON',
        markupOnLogistics: Boolean(document.getElementById('chkMarkupOnLogistics')?.checked),
        items: JSON.parse(JSON.stringify(window.orderLogisticsList || []))
      };
    };

    window.khoiPhucDuLieuLogisticsDonTuObject = function(ordObj, autoOpenIfHasItems = false) {
      if (!ordObj || typeof ordObj !== 'object') return;
      if (document.getElementById('ordContCount') && ordObj.contCount) {
        document.getElementById('ordContCount').value = String(ordObj.contCount);
      }
      if (document.getElementById('ordAllocQtySource') && ordObj.qtySource) {
        document.getElementById('ordAllocQtySource').value = ordObj.qtySource;
      }
      if (document.getElementById('ordUnitsPerCont') && ordObj.unitsPerCont) {
        document.getElementById('ordUnitsPerCont').value = String(ordObj.unitsPerCont);
      }
      if (document.getElementById('ordAllocUnitType') && ordObj.allocUnitType) {
        document.getElementById('ordAllocUnitType').value = ordObj.allocUnitType;
      }
      if (document.getElementById('chkMarkupOnLogistics') && typeof ordObj.markupOnLogistics === 'boolean') {
        document.getElementById('chkMarkupOnLogistics').checked = ordObj.markupOnLogistics;
      }
      const wrapUnits = document.getElementById('wrapOrdUnitsPerCont');
      if (wrapUnits) {
        wrapUnits.style.opacity = (document.getElementById('ordAllocQtySource')?.value === 'CART_SUM') ? '0.52' : '1';
      }
      window.orderLogisticsList = Array.isArray(ordObj.items) ? JSON.parse(JSON.stringify(ordObj.items)) : [];
      if (autoOpenIfHasItems && window.orderLogisticsList.length > 0) {
        window.batTatKhungChiPhiCaDon(true, true);
      } else if (typeof ordObj.isOpen === 'boolean') {
        window.batTatKhungChiPhiCaDon(ordObj.isOpen, true);
      } else {
        window.batTatKhungChiPhiCaDon(false, true);
      }
      window.renderDanhSachChiPhiLogisticsDon();
    };

    // Kích hoạt đồng bộ Realtime cho 4-5 người dùng cùng lúc
    function kichHoatDongBoRealtimeDaNguoiDung() {
      if (realtimeListenersInitialized || typeof db === 'undefined') return;
      realtimeListenersInitialized = true;

      db.collection("Database").onSnapshot(snap => {
        requestAnimationFrame(() => renderBangSanPhamMaster(snap));
      }, err => console.warn("Realtime SP:", err));

      db.collection("KhachHang").onSnapshot(snap => {
        requestAnimationFrame(() => renderBangKhachHangMaster(snap));
      }, err => console.warn("Realtime KH:", err));

      db.collection("DM_Bank").onSnapshot(snap => {
        requestAnimationFrame(() => renderBangBankMaster(snap));
      }, err => console.warn("Realtime Bank:", err));

      db.collection("DM_NguyenLieu").onSnapshot(snap => {
        requestAnimationFrame(() => renderBangNguyenLieuMaster(snap));
      }, err => console.warn("Realtime NguyenLieu:", err));

      db.collection("DM_Logo").onSnapshot(snap => {
        requestAnimationFrame(() => renderBangLogoMaster(snap));
      }, err => console.warn("Realtime Logo:", err));

      db.collection("DM_Watermark").onSnapshot(snap => {
        requestAnimationFrame(() => renderBangWmMaster(snap));
      }, err => console.warn("Realtime Watermark:", err));

      // Lắng nghe kênh siêu tốc nội bộ giữa các Tab cùng trình duyệt
      if (liveBroadcastChannel) {
        liveBroadcastChannel.onmessage = (ev) => {
          const msg = ev.data || {};
          if (msg.type === 'PRESENCE' && msg.payload && msg.payload.sessionId !== window.currentClientSessionId) {
            window.livePeersMap[msg.payload.sessionId] = msg.payload;
            renderGiaoDienCongTacLive();
            if (currentMainTab === 'DASH') renderKapellaDashboard();
          } else if (msg.type === 'ORDER_LIVE' && msg.data && msg.data.lastEditorSession !== window.currentClientSessionId) {
            window.masterCache.orders[msg.maDon] = msg.data;
            const activeMa = document.getElementById('inMa')?.value.trim() || '';
            if (activeMa === msg.maDon && window.liveFollowModeEnabled) {
              const stamp = `${msg.data.lastEditorSession}_${msg.data.updatedAt}`;
              if (stamp !== window.lastAppliedLiveStamp) {
                window.lastAppliedLiveStamp = stamp;
                requestAnimationFrame(() => apDungDongBoLiveTuCloud(msg.data, true));
              }
            }
            renderGiaoDienCongTacLive();
          }
        };
      }

      // Lắng nghe Presence thời gian thực của các thành viên đang mở app trên Cloud
      db.collection("DM_Presence").onSnapshot(snap => {
        requestAnimationFrame(() => {
          snap.forEach(doc => {
            const p = doc.data();
            if (p && p.sessionId) window.livePeersMap[p.sessionId] = p;
          });
          renderGiaoDienCongTacLive();
          if (currentMainTab === 'DASH') renderKapellaDashboard();
        });
      }, () => {
        presenceCollectionBlocked = true;
        db.collection("DM_TyGia").doc("LIVE_PRESENCE_POOL").onSnapshot(docSnap => {
          if (!docSnap.exists) return;
          const peersObj = docSnap.data()?.peers || {};
          Object.values(peersObj).forEach(p => {
            if (p && p.sessionId) window.livePeersMap[p.sessionId] = p;
          });
          renderGiaoDienCongTacLive();
          if (currentMainTab === 'DASH') renderKapellaDashboard();
        }, () => {});
      });

      db.collection("DonHang").onSnapshot(snap => {
        requestAnimationFrame(() => {
          window.masterCache.orders = {};
          const arr = [];
          snap.forEach(doc => {
            const d = doc.data();
            const id = doc.id;
            window.masterCache.orders[id] = d;
            arr.push({ id, ...d });
          });
          arr.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
          capNhatGiaoDienDanhSachDon(arr);

          // Kiểm tra trực tiếp mã đơn đang mở trên màn hình bằng dấu thời gian (không phụ thuộc firstDonHangSnapshot)
          const activeMa = document.getElementById('inMa')?.value.trim() || '';
          const activeDoc = activeMa ? window.masterCache.orders[activeMa] : null;
          if (activeDoc && activeDoc.lastEditorSession && activeDoc.lastEditorSession !== window.currentClientSessionId) {
            const stamp = `${activeDoc.lastEditorSession}_${activeDoc.updatedAt || ''}`;
            if (stamp !== window.lastAppliedLiveStamp) {
              window.lastAppliedLiveStamp = stamp;
              if (window.liveFollowModeEnabled) {
                apDungDongBoLiveTuCloud(activeDoc, true);
              } else if (window.conflictBannerDismissedFor !== stamp) {
                const peerLabel = dinhDangTenDongNghiep(activeDoc.lastEditorName, activeDoc.lastEditorSession);
                window.hienCanhBaoXungDotDon(activeMa, peerLabel, activeDoc.updatedAt);
              }
            }
          }
        });
      }, err => console.warn("Realtime DonHang:", err));
    }

    // Tải song song toàn bộ Master Data trong 1 nhịp duy nhất
    window.taiDuLieuMasterTuFirestore = async function() {
      try {
        const [spSnap, khSnap, bankSnap, nlSnap, logoSnap, wmSnap] = await Promise.all([
          db.collection("Database").get(),
          db.collection("KhachHang").get(),
          db.collection("DM_Bank").get(),
          db.collection("DM_NguyenLieu").get(),
          db.collection("DM_Logo").get(),
          db.collection("DM_Watermark").get()
        ]);
        renderBangSanPhamMaster(spSnap);
        renderBangKhachHangMaster(khSnap);
        renderBangBankMaster(bankSnap);
        renderBangNguyenLieuMaster(nlSnap);
        renderBangLogoMaster(logoSnap);
        renderBangWmMaster(wmSnap);
      } catch (err) {
        console.error("Lỗi tải Master:", err);
      }
    };

    window.xoaFirestore = function(collectionName, docId, tenLoai) {
      window.hienHopThoaiXacNhan(`Bạn có chắc chắn muốn xóa ${tenLoai} này khỏi hệ thống không?`, async function() {
        try {
          await db.collection(collectionName).doc(docId).delete();
          hienToast(`✅ Đã xóa ${tenLoai} thành công!`);
        } catch (e) {
          hienToast("❌ Lỗi: " + e.message);
        }
      });
    };

    window.chonSPDatabase = function() {
      const sel = document.getElementById('spSelect');
      if (!sel || !sel.value) return;
      const item = window.masterCache.sp[sel.value];
      if (!item) return;

      const fullDesc = item.moTaSP ? `${item.tenSP}\n${item.moTaSP}` : item.tenSP;
      if (document.getElementById('inTenSP')) document.getElementById('inTenSP').value = fullDesc;
      if (document.getElementById('inMaSPMoi')) document.getElementById('inMaSPMoi').value = item.maSP;
      if (document.getElementById('inDVT')) document.getElementById('inDVT').value = item.dvt;
      if (document.getElementById('inGia')) document.getElementById('inGia').value = item.gia;

      // Tự động nhận diện quy cách số trái/thùng trong mô tả SP (VD: "9pcs/ctn", "12 trái/thùng")
      const pcsMatch = fullDesc.match(/\b(\d{1,3})\s*(?:pcs|trái|trai|quả|qua)\s*\/\s*(?:ctn|carton|thùng|thung)\b/i);
      if (pcsMatch && document.getElementById('bomPcsPerCarton')) {
        document.getElementById('bomPcsPerCarton').value = pcsMatch[1];
        if (typeof window.tinhGiaThanhNguyenLieu === 'function') window.tinhGiaThanhNguyenLieu(false);
      }

      if (item.anhSP) {
        window.currentSpImageBase64 = item.anhSP;
        const preview = document.getElementById('spPreviewLeft');
        const btnClear = document.getElementById('btnClearSpImg');
        if (preview) { preview.src = item.anhSP; preview.style.display = 'inline-block'; }
        if (btnClear) btnClear.style.display = 'inline-block';
      }
    };

    window.chonKhachHangCRM = function() {
      const sel = document.getElementById('khSelect');
      if (!sel || !sel.value) return;
      const kh = window.masterCache.kh[sel.value];
      if (!kh) return;
      duLieuDaThayDoiBoiNguoiDung = true;
      if (document.getElementById('inKhach')) document.getElementById('inKhach').value = kh.tenKH || '';
      if (document.getElementById('inLienHe')) document.getElementById('inLienHe').value = kh.infoKH || '';
      updatePreview();
    };

    window.chonBankTuSheet = function() {
      const sel = document.getElementById('bankSelect');
      if (!sel || !sel.value) return;
      const b = window.masterCache.bank[sel.value];
      if (!b) return;
      duLieuDaThayDoiBoiNguoiDung = true;

      if (document.getElementById('chkShowBankInfo') && !document.getElementById('chkShowBankInfo').checked) {
        document.getElementById('chkShowBankInfo').checked = true;
        if (document.getElementById('divBankInfoInput')) document.getElementById('divBankInfoInput').style.display = 'block';
      }

      const mode = window.cheDoHienTai || 'BG_VN';
      const lines = [];
      if (mode === 'BG_CN') {
        if (b.bankName) lines.push(`Bank Name / 开户银行: ${b.bankName}`);
        if (b.accName) lines.push(`Beneficiary / 收款人: ${b.accName}`);
        if (b.accNo) lines.push(`Account No / 银行账号: ${b.accNo}`);
        if (b.swift) lines.push(`SWIFT Code / SWIFT代码: ${b.swift}`);
      } else if (mode === 'BG_VN') {
        if (b.bankName) lines.push(`Ngân hàng: ${b.bankName}`);
        if (b.accName) lines.push(`Chủ tài khoản: ${b.accName}`);
        if (b.accNo) lines.push(`Số tài khoản: ${b.accNo}`);
        if (b.swift) lines.push(`SWIFT Code: ${b.swift}`);
      } else {
        if (b.bankName) lines.push(`Bank Name: ${b.bankName}`);
        if (b.accName) lines.push(`Beneficiary: ${b.accName}`);
        if (b.accNo) lines.push(`Account No: ${b.accNo}`);
        if (b.swift) lines.push(`SWIFT Code: ${b.swift}`);
      }

      if (document.getElementById('inBankInfo')) {
        document.getElementById('inBankInfo').value = lines.join('\n');
      }
      updatePreview();
    };

    window.luuKhachHangTuStudio = async function() {
      const tenKH = document.getElementById('inKhach')?.value.trim();
      const infoKH = document.getElementById('inLienHe')?.value.trim() || '';
      if (!tenKH) { hienToast("⚠️ Vui lòng nhập Tên khách hàng!"); return; }
      try {
        await db.collection("KhachHang").add({ tenKH, infoKH, createdAt: new Date().toISOString() });
        hienToast(`✅ Đã thêm khách hàng [${tenKH}] thành công!`);
      } catch (e) { hienToast("❌ Lỗi: " + e.message); }
    };

    window.luuSanPhamTuStudio = async function() {
      const maSP = document.getElementById('inMaSPMoi')?.value.trim() || ('SP' + Date.now().toString().slice(-4));
      const fullText = document.getElementById('inTenSP')?.value.trim() || '';
      const dvt = document.getElementById('inDVT')?.value.trim() || 'CTN';
      const gia = parseFloat(document.getElementById('inGia')?.value) || 0;
      const anhSP = window.currentSpImageBase64 || '';
      if (!fullText) { hienToast("⚠️ Vui lòng nhập Tên / Mô tả sản phẩm!"); return; }

      const parts = fullText.split('\n');
      const tenSP = parts[0];
      const moTaSP = parts.slice(1).join('\n');

      try {
        await db.collection("Database").doc(maSP).set({
          maSP, tenSP, moTaSP, dvt, gia, anhSP, updatedAt: new Date().toISOString()
        }, { merge: true });
        hienToast(`✅ Đã thêm sản phẩm [${maSP}] thành công!`);
      } catch (e) { hienToast("❌ Lỗi: " + e.message); }
    };

    window.chenMauNhanh = function(elementId, text) {
      const el = document.getElementById(elementId);
      if (el) {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.currentActiveFieldId = elementId;
        window.currentActiveFieldLabel = FIELD_LABELS_VI[elementId] || '';
        el.value = text;
        if (elementId === 'inDieuKhoan' && typeof window.dongBoPortVaoNoteGiaCuoc === 'function') {
          window.dongBoPortVaoNoteGiaCuoc(false);
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        updatePreview();
      }
    };

    function khoiPhucLogoVaWatermarkTuBoNho() {
      try {
        kichHoatKeoThaKichThuocLogoA4();
        const savedLogoSize = parseInt(localStorage.getItem('argon_logo_size_px') || '100', 10) || 100;
        capNhatKichThuocDomLogo(savedLogoSize);

        const savedLogo = localStorage.getItem('argon_saved_logo');
        const savedLogoName = localStorage.getItem('argon_saved_logo_name') || 'Logo đã chọn';
        if (savedLogo) apDungLogo(savedLogo, savedLogoName);

        const savedPct = parseInt(localStorage.getItem('argon_wm_opacity') || '20', 10);
        window.wmOpacityPercent = savedPct;
        if (document.getElementById('wmOpacitySlider')) document.getElementById('wmOpacitySlider').value = savedPct;
        if (document.getElementById('wmOpacityLabel')) document.getElementById('wmOpacityLabel').innerText = savedPct + '%';

        // Tách riêng hoàn toàn Watermark khỏi Logo (không lấy nhầm Logo làm Watermark)
        const rawWm = localStorage.getItem('argon_raw_wm') || localStorage.getItem('argon_saved_wm');
        const savedWmName = localStorage.getItem('argon_saved_wm_name') || 'Watermark đã chọn';
        if (rawWm) {
          window.rawWatermarkBase64 = rawWm;
          taoWatermarkTachNenTrang(rawWm, savedPct, function(processedPng) {
            apDungWatermark(processedPng, savedWmName, rawWm);
            try { localStorage.setItem('argon_saved_wm', processedPng); } catch (e) {}
          });
        }
      } catch (e) {}
    }

    // =====================================================
    // 8. TỶ GIÁ THỰC TẾ BIG4 VIỆT NAM (VCB, BIDV, VIETINBANK, AGRIBANK) + TECHCOMBANK
    // =====================================================
    window.currentExchangeRates = { USD: 26230, CNY: 3966.01, EUR: 29016.70, GBP: 34520, VND: 1 };
    window.exchangeRatesUpdateDate = '';
    window.fxWidgetExpanded = (function() {
      try { return localStorage.getItem('argon_fx_widget_open') === '1'; } catch (e) { return false; }
    })();

    window.batTatWidgetTyGia = function(forceState) {
      const widget = document.getElementById('sapExchangeRateWidget');
      const chev = document.getElementById('fxExpandChevron');
      const nextOpen = (typeof forceState === 'boolean') ? forceState : !Boolean(window.fxWidgetExpanded);
      window.fxWidgetExpanded = nextOpen;
      try { localStorage.setItem('argon_fx_widget_open', nextOpen ? '1' : '0'); } catch (e) {}
      if (widget) widget.classList.toggle('open', nextOpen);
      if (chev) chev.innerText = nextOpen ? 'Thu gọn ▴' : 'Mở ▾';
    };
    window.currentBankCode = localStorage.getItem('argon_pref_bank_code') || 'vietcombank';
    window.currentRateType = localStorage.getItem('argon_pref_rate_type') || 'sell';
    if (window.currentRateType === 'buy') window.currentRateType = 'transfer';
    window.allBanksDailyRates = {};
    window.lastRateSourceLabel = 'Đang đồng bộ...';
    window.lastSelectedCurrency = 'USD';

    const DANH_SACH_NGAN_HANG_VN = {
      vietcombank: {
        name: 'Vietcombank (VCB) — Big4',
        shortName: 'Vietcombank',
        slug: 'vietcombank',
        vapi: 'vcb',
        officialUrl: 'https://www.vietcombank.com.vn/vi-VN/KHCN/Cong-cu-Tien-ich/Ty-gia'
      },
      techcombank: {
        name: 'Techcombank (TCB)',
        shortName: 'Techcombank',
        slug: 'techcombank',
        vapi: 'tcb',
        officialUrl: 'https://techcombank.com/cong-cu-tien-ich/ty-gia'
      },
      bidv: {
        name: 'BIDV — Big4',
        shortName: 'BIDV',
        slug: 'bidv',
        vapi: 'bid',
        officialUrl: 'https://bidv.com.vn/vn/ty-gia-ngoai-te'
      },
      vietinbank: {
        name: 'VietinBank (CTG) — Big4',
        shortName: 'VietinBank',
        slug: 'vietinbank',
        vapi: 'ctg',
        officialUrl: 'https://www.vietinbank.vn/ca-nhan/ty-gia-khcn'
      },
      agribank: {
        name: 'Agribank — Big4',
        shortName: 'Agribank',
        slug: 'agribank',
        vapi: '',
        officialUrl: 'https://www.agribank.com.vn/vn/ty-gia'
      }
    };

    if (!DANH_SACH_NGAN_HANG_VN[window.currentBankCode]) {
      window.currentBankCode = 'vietcombank';
    }

    const BIEN_DO_TY_GIA_HOP_LE = {
      USD: { min: 22000, max: 32000 },
      CNY: { min: 2800,  max: 5200  },
      EUR: { min: 24000, max: 36000 },
      GBP: { min: 28000, max: 43000 }
    };

    const TY_GIA_NIEM_YET_DU_PHONG = {
      vietcombank: {
        USD: { cash: 25770,    transfer: 25800,    sell: 26180    },
        CNY: { cash: 3794.87,  transfer: 3833.20,  sell: 3956.03  },
        EUR: { cash: 27515.23, transfer: 27793.16, sell: 28966.36 },
        GBP: { cash: 32965.09, transfer: 33298.07, sell: 34365.08 }
      },
      techcombank: {
        USD: { cash: 25794, transfer: 25808, sell: 26175, sellCash: 26191 },
        CNY: { cash: 0,     transfer: 3851,  sell: 3947,  noCash: true },
        EUR: { cash: 27588, transfer: 27802, sell: 28878, sellCash: 28946 },
        GBP: { cash: 32998, transfer: 33384, sell: 34317, sellCash: 34342 }
      },
      bidv: {
        USD: { cash: 25793, transfer: 25793, sell: 26173 },
        CNY: { cash: 0,     transfer: 3817,  sell: 3964, noCash: true },
        EUR: { cash: 27759, transfer: 27781, sell: 28961 },
        GBP: { cash: 33333, transfer: 33423, sell: 34353 }
      },
      vietinbank: {
        USD: { cash: 25650, transfer: 25650, sell: 26190 },
        CNY: { cash: 0,     transfer: 3817,  sell: 3967, noCash: true },
        EUR: { cash: 27610, transfer: 27825, sell: 29020 },
        GBP: { cash: 33060, transfer: 33390, sell: 34470 }
      },
      agribank: {
        USD: { cash: 25790, transfer: 25820, sell: 26200 },
        CNY: { cash: 3794.87, transfer: 3833.20, sell: 3956.03, refBank: 'VCB' },
        EUR: { cash: 27672, transfer: 27811, sell: 29045 },
        GBP: { cash: 33115, transfer: 33290, sell: 34380 }
      }
    };

    function layMaNgayHomNay() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function dinhDangSoTyGiaVN(num) {
      const n = Number(num) || 0;
      const hasDec = Math.abs(n - Math.round(n)) >= 0.005;
      return n.toLocaleString('vi-VN', {
        minimumFractionDigits: hasDec ? 2 : 0,
        maximumFractionDigits: 2
      });
    }

    function kiemTraTyGiaHopLe(code, val) {
      const range = BIEN_DO_TY_GIA_HOP_LE[code];
      if (!range) return val > 0;
      return typeof val === 'number' && !isNaN(val) && val >= range.min && val <= range.max;
    }

    // Đọc chuẩn xác 100% cả định dạng quốc tế (25,850.00) lẫn định dạng VN (25.850,00 / 25.850)
    function docSoTyGiaVN(str) {
      if (str === null || str === undefined) return 0;
      if (typeof str === 'number') return isNaN(str) ? 0 : Math.round(str * 100) / 100;
      const raw = String(str).trim();
      if (!raw || raw === '-' || raw === '—' || raw === '---' || /N\/A/i.test(raw)) return 0;

      const tokenMatch = raw.match(/\d[\d.,]*/);
      if (!tokenMatch) return 0;
      const clean = tokenMatch[0].replace(/[.,]+$/, '');
      if (!clean) return 0;

      let normalized = clean;
      const hasDot = clean.includes('.');
      const hasComma = clean.includes(',');

      if (hasDot && hasComma) {
        if (clean.lastIndexOf('.') > clean.lastIndexOf(',')) {
          // Định dạng chuẩn Anh/Mỹ: 25,850.00 hoặc 3,842.88
          normalized = clean.replace(/,/g, '');
        } else {
          // Định dạng chuẩn Việt/Âu: 25.850,00 hoặc 3.842,88
          normalized = clean.replace(/\./g, '').replace(',', '.');
        }
      } else if (hasComma) {
        if (/^\d{1,3}(,\d{3})+$/.test(clean)) {
          normalized = clean.replace(/,/g, '');
        } else {
          normalized = clean.replace(',', '.');
        }
      } else if (hasDot) {
        // Với USD/EUR/GBP/CNY quy ra VNĐ (luôn > 2.500 đ), cụm kiểu 25.850 hoặc 3.855 là dấu chấm hàng nghìn
        if (/^\d{1,2}\.\d{3}$/.test(clean) || /^\d{1,3}(\.\d{3}){2,}$/.test(clean)) {
          normalized = clean.replace(/\./g, '');
        } else {
          normalized = clean;
        }
      }

      const val = parseFloat(normalized);
      return isNaN(val) ? 0 : Math.round(val * 100) / 100;
    }

    function chuanHoaDoiTuongTyGia(entry, code) {
      const cash = kiemTraTyGiaHopLe(code, entry?.cash) ? entry.cash : 0;
      const transfer = kiemTraTyGiaHopLe(code, entry?.transfer) ? entry.transfer : (kiemTraTyGiaHopLe(code, entry?.buy) ? entry.buy : cash);
      const sell = kiemTraTyGiaHopLe(code, entry?.sell) ? entry.sell : transfer;
      return {
        cash: cash || transfer,
        rawCash: cash,
        noCash: cash === 0 && transfer > 0,
        transfer: transfer || sell,
        buy: transfer || cash || sell,
        sell: sell,
        refBank: entry?.refBank || ''
      };
    }

    // Nguồn 1: VNAppMob Open Banking API v2 (CORS trực tiếp cho VCB, BIDV, VietinBank, Techcombank)
    async function layTokenVnAppMob(forceNew = false) {
      const storageKey = 'argon_vnappmob_jwt_v2';
      if (!forceNew) {
        try {
          const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
          if (saved && saved.token && saved.expMs > Date.now()) {
            return saved.token;
          }
        } catch (e) {}
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch('https://vapi.vnappmob.com/api/request_api_key?scope=exchange_rate', {
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error('Không lấy được key VNAppMob');
      const data = await res.json();
      const token = data?.results;
      if (!token || typeof token !== 'string') throw new Error('Key VNAppMob rỗng');
      try {
        localStorage.setItem(storageKey, JSON.stringify({
          token,
          expMs: Date.now() + 12 * 24 * 3600 * 1000
        }));
      } catch (e) {}
      return token;
    }

    async function layTyGiaTuVnAppMob(vapiCode, retryAuth = true) {
      if (!vapiCode) return null;
      const token = await layTokenVnAppMob(false);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`https://vapi.vnappmob.com/api/v2/exchange_rate/${vapiCode}`, {
        headers: {
          'Accept': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        signal: controller.signal
      });
      clearTimeout(timer);

      if ((res.status === 401 || res.status === 403) && retryAuth) {
        await layTokenVnAppMob(true);
        return layTyGiaTuVnAppMob(vapiCode, false);
      }
      if (!res.ok) throw new Error(`VNAppMob HTTP ${res.status}`);

      const json = await res.json();
      const list = Array.isArray(json?.results) ? json.results : [];
      if (list.length === 0) return null;

      const kq = {};
      list.forEach(row => {
        const rawCur = String(row.currency || '').trim().toUpperCase();
        ['USD', 'CNY', 'EUR', 'GBP'].forEach(code => {
          if (rawCur === code || rawCur.startsWith(code + ' ') || rawCur.startsWith(code + '(') || rawCur.startsWith(code + '_')) {
            const cash = docSoTyGiaVN(row.buy_cash);
            const transfer = docSoTyGiaVN(row.buy_transfer ?? row.buy);
            const sell = docSoTyGiaVN(row.sell);
            if (!kiemTraTyGiaHopLe(code, sell)) return;
            // Ưu tiên mệnh giá chuẩn lớn nhất (VD: USD 50-100 luôn cao hơn USD 1-2)
            if (!kq[code] || sell > kq[code].sell || (sell === kq[code].sell && transfer > kq[code].transfer)) {
              kq[code] = chuanHoaDoiTuongTyGia({ cash, transfer, sell }, code);
            }
          }
        });
      });

      if (kq.USD?.sell && kq.EUR?.sell) return kq;
      return null;
    }

    // Nguồn 2: Đua song song nhiều cổng CORS Proxy tốc độ cao cho WebGia & API Vietcombank chính thức
    async function fetchQuaCorsProxy(targetUrl) {
      const fetchOne = async (proxyUrl, isJsonWrapper = false) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        try {
          const res = await fetch(proxyUrl, { signal: controller.signal });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          if (isJsonWrapper) {
            const j = await res.json();
            if (j && typeof j.contents === 'string' && j.contents.length > 180) return j.contents;
            throw new Error('Empty JSON contents');
          }
          const txt = await res.text();
          if (txt && txt.length > 180) return txt;
          throw new Error('Response too short');
        } finally {
          clearTimeout(timer);
        }
      };

      const jobs = [
        fetchOne(`https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}&_=${Date.now()}`, true),
        fetchOne(`https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`, false),
        fetchOne(`https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}&_=${Date.now()}`, false)
      ];

      if (typeof Promise.any === 'function') {
        return await Promise.any(jobs);
      }
      for (const job of jobs) {
        try { return await job; } catch (e) {}
      }
      throw new Error('Các cổng đồng bộ tỷ giá đang bận');
    }

    // Bóc tách trực tiếp API JSON chính thức của Vietcombank
    async function layTyGiaTrucTiepVietcombankJson(todayKey) {
      const vcbApiUrl = `https://www.vietcombank.com.vn/api/exchangerates?date=${todayKey}`;
      let rawText = '';
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3500);
        const directRes = await fetch(vcbApiUrl, { signal: ctrl.signal });
        clearTimeout(t);
        if (directRes.ok) rawText = await directRes.text();
      } catch (e) {}

      if (!rawText) {
        rawText = await fetchQuaCorsProxy(vcbApiUrl);
      }
      const data = JSON.parse(rawText);
      const arr = Array.isArray(data?.Data) ? data.Data : [];
      if (arr.length === 0) return null;

      const kq = {};
      arr.forEach(item => {
        const code = String(item.currencyCode || '').trim().toUpperCase();
        if (['USD', 'CNY', 'EUR', 'GBP'].includes(code)) {
          const cash = docSoTyGiaVN(item.cash);
          const transfer = docSoTyGiaVN(item.transfer);
          const sell = docSoTyGiaVN(item.sell);
          if (kiemTraTyGiaHopLe(code, sell)) {
            kq[code] = chuanHoaDoiTuongTyGia({ cash, transfer, sell }, code);
          }
        }
      });

      if (kq.USD?.sell && kq.EUR?.sell) return kq;
      return null;
    }

    // Bóc tách bảng HTML niêm yết của từng ngân hàng trên WebGia (Hỗ trợ đủ 3 hoặc 4 cột Mua TM / Mua CK / Bán)
    function bocTachBangWebGia(htmlText) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(htmlText, 'text/html');
      const rows = doc.querySelectorAll('table tr');
      const kq = {};

      rows.forEach(tr => {
        const cells = Array.from(tr.querySelectorAll('td, th')).map(c => c.textContent.replace(/\s+/g, ' ').trim());
        if (cells.length < 3) return;
        const headText = (cells[0] + ' ' + (cells[1] || '')).toUpperCase();

        ['USD', 'CNY', 'EUR', 'GBP'].forEach(code => {
          const c0 = cells[0].toUpperCase();
          const isMatch =
            c0 === code ||
            c0.startsWith(code + ' ') ||
            c0.startsWith(code + '(') ||
            c0.startsWith(code + ',') ||
            (c0.length <= 16 && new RegExp(`\\b${code}\\b`).test(headText) && !/USDT|USDC/.test(headText));
          if (!isMatch) return;

          const validNums = cells.map(docSoTyGiaVN).filter(n => kiemTraTyGiaHopLe(code, n));
          if (validNums.length < 2) return;

          let cash = 0, transfer = 0, sell = 0;
          if (validNums.length >= 4) {
            // Bảng 4 cột: Mua TM | Mua CK | Bán TM | Bán CK (như Techcombank, VietinBank)
            cash = validNums[0];
            transfer = validNums[1];
            sell = Math.max(validNums[2], validNums[3]);
          } else if (validNums.length === 3) {
            // Bảng 3 cột chuẩn: Mua TM | Mua CK | Bán ra
            cash = validNums[0];
            transfer = validNums[1];
            sell = validNums[2];
          } else {
            // Bảng 2 số (Ngân hàng không mua tiền mặt đồng này, ví dụ CNY tại BIDV/TCB/CTG: '-' | Mua CK | Bán ra)
            cash = 0;
            transfer = Math.min(validNums[0], validNums[1]);
            sell = Math.max(validNums[0], validNums[1]);
          }

          if (!kq[code] || sell > kq[code].sell || (sell === kq[code].sell && transfer > kq[code].transfer)) {
            kq[code] = chuanHoaDoiTuongTyGia({ cash, transfer, sell }, code);
          }
        });
      });

      if (kq.USD?.sell && kq.EUR?.sell) return kq;
      return null;
    }

    // Nguồn 0 (Ưu tiên số 1): Gọi trực tiếp Backend Cloudflare Worker /api/ty-gia của chính hệ thống
    // Không bao giờ bị chặn CORS — lấy thẳng JSON chính thức từ vietcombank.com.vn & techcombank.com
    async function layTyGiaTuWorkerChinhThuc(bankKey) {
      const endpoints = [];
      if (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol) && !/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) {
        endpoints.push(`/api/ty-gia?bank=${encodeURIComponent(bankKey)}&_=${Date.now()}`);
      }
      endpoints.push(`https://quotation.work-baominh.workers.dev/api/ty-gia?bank=${encodeURIComponent(bankKey)}&_=${Date.now()}`);

      for (const ep of endpoints) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 7500);
          const res = await fetch(ep, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
          clearTimeout(timer);
          if (!res.ok) continue;
          const json = await res.json();
          if (json && json.ok && json.rates?.USD?.sell > 22000) {
            const clockPart = json.updatedDisplay ? json.updatedDisplay.split(' ')[0] : '';
            const label = clockPart
              ? `${json.sourceLabel || 'Chính thức'} • ${clockPart}`
              : (json.sourceLabel || 'Chính thức');
            return {
              rates: json.rates,
              sourceLabel: label,
              updatedDisplay: json.updatedDisplay || ''
            };
          }
        } catch (e) {}
      }
      return null;
    }

    async function taiTyGiaThucTeMotBank(bankKey, todayKey) {
      const bankInfo = DANH_SACH_NGAN_HANG_VN[bankKey] || DANH_SACH_NGAN_HANG_VN.vietcombank;
      let parsed = null;
      let label = '';
      let updatedDisplay = '';

      // 0. Ưu tiên tuyệt đối: Backend Cloudflare Worker (/api/ty-gia) kéo thẳng từ Vietcombank & Techcombank gốc
      try {
        const workerRes = await layTyGiaTuWorkerChinhThuc(bankKey);
        if (workerRes && workerRes.rates) {
          parsed = workerRes.rates;
          label = workerRes.sourceLabel;
          updatedDisplay = workerRes.updatedDisplay || '';
        }
      } catch (e) {}

      // 1. Dự phòng: API JSON trực tiếp Vietcombank
      if (!parsed && bankKey === 'vietcombank') {
        try {
          parsed = await layTyGiaTrucTiepVietcombankJson(todayKey);
          if (parsed) label = 'VCB Chính thức';
        } catch (e) {}
      }

      // 2. Dự phòng: VNAppMob Open Banking API v2 (CORS trực tiếp cho Techcombank & BIDV)
      if (!parsed && bankInfo.vapi) {
        try {
          parsed = await layTyGiaTuVnAppMob(bankInfo.vapi);
          if (parsed) label = `${bankInfo.shortName} Thực tế`;
        } catch (e) {}
      }

      // 3. Dự phòng: Bảng niêm yết WebGia
      if (!parsed) {
        try {
          const url = `https://webgia.com/ty-gia/${bankInfo.slug}/`;
          const html = await fetchQuaCorsProxy(url);
          parsed = bocTachBangWebGia(html);
          if (parsed) label = `${bankInfo.shortName} Thực tế`;
        } catch (e) {}
      }

      if (!parsed) return null;

      // Bổ sung CNY tham chiếu từ Vietcombank nếu ngân hàng (như Agribank Hội sở) không niêm yết CNY trực tuyến
      if (!parsed.CNY || !kiemTraTyGiaHopLe('CNY', parsed.CNY.sell)) {
        let vcbRef = window.allBanksDailyRates?.vietcombank;
        if (!vcbRef?.CNY?.sell) {
          try {
            const wVcb = await layTyGiaTuWorkerChinhThuc('vietcombank');
            vcbRef = wVcb?.rates || await layTyGiaTrucTiepVietcombankJson(todayKey);
          } catch (e) {}
        }
        const fallbackCny = vcbRef?.CNY || TY_GIA_NIEM_YET_DU_PHONG.vietcombank.CNY;
        parsed.CNY = {
          ...chuanHoaDoiTuongTyGia(fallbackCny, 'CNY'),
          refBank: 'VCB'
        };
      }

      // Đảm bảo GBP luôn đầy đủ
      if (!parsed.GBP || !kiemTraTyGiaHopLe('GBP', parsed.GBP.sell)) {
        parsed.GBP = chuanHoaDoiTuongTyGia(TY_GIA_NIEM_YET_DU_PHONG[bankKey]?.GBP || TY_GIA_NIEM_YET_DU_PHONG.vietcombank.GBP, 'GBP');
      }

      return { rates: parsed, sourceLabel: label, updatedDisplay };
    }

    window.taiTyGiaNgoaiTeClient = async function(forceRefresh = false) {
      const bankKey = DANH_SACH_NGAN_HANG_VN[window.currentBankCode] ? window.currentBankCode : 'vietcombank';
      window.currentBankCode = bankKey;
      try { localStorage.setItem('argon_pref_bank_code', bankKey); } catch (e) {}

      const bankInfo = DANH_SACH_NGAN_HANG_VN[bankKey];
      const todayKey = layMaNgayHomNay();
      const cacheKey = `argon_rates_v3_${bankKey}_${todayKey}`;
      const FRESH_TTL_MS = 15 * 60 * 1000; // Tự động làm mới mỗi 15 phút trong ngày (bắt kịp biến động sáng/chiều)

      const statusEl = document.getElementById('lblRateSyncStatus');
      if (statusEl) statusEl.innerText = `⏳ Đang lấy giá ${bankInfo.shortName}...`;

      let bankRates = null;
      let sourceLabel = '';

      // 1. Đọc từ bộ nhớ phiên (còn mới trong vòng 15 phút)
      if (!forceRefresh) {
        try {
          const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
          if (cached && cached.isRealBank && cached.rates?.USD?.sell > 22000 && (Date.now() - (cached.savedAtMs || 0) < FRESH_TTL_MS)) {
            bankRates = cached.rates;
            sourceLabel = cached.sourceLabel || `${bankInfo.shortName} Chính thức`;
          }
        } catch (e) {}
      }

      // 2. Kéo trực tiếp tỷ giá chính thức mới nhất từ Worker / Ngân hàng (ưu tiên nguồn thực tế trực tiếp)
      if (!bankRates) {
        const liveRes = await taiTyGiaThucTeMotBank(bankKey, todayKey);
        if (liveRes && liveRes.rates) {
          bankRates = liveRes.rates;
          sourceLabel = liveRes.sourceLabel;
          const savedAtMs = Date.now();
          try {
            localStorage.setItem(cacheKey, JSON.stringify({ isRealBank: true, rates: bankRates, sourceLabel, savedAtMs }));
          } catch (e) {}
          if (typeof db !== 'undefined') {
            db.collection("DM_TyGia").doc(`VN_V3_${bankKey}`).set({
              date: todayKey,
              bank: bankInfo.name,
              isRealBank: true,
              sourceLabel: sourceLabel,
              rates: bankRates,
              savedAtMs: savedAtMs,
              updatedAt: new Date().toISOString()
            }, { merge: true }).catch(() => {});
          }
        }
      }

      // 3. Nếu mất kết nối tạm thời tới ngân hàng, lấy bản thực tế hôm nay từ Cloud Firestore nhóm
      if (!bankRates) {
        try {
          if (typeof db !== 'undefined') {
            const snap = await db.collection("DM_TyGia").doc(`VN_V3_${bankKey}`).get();
            const d = snap.exists ? snap.data() : null;
            if (d && d.date === todayKey && d.isRealBank && d.rates?.USD?.sell > 22000) {
              bankRates = d.rates;
              sourceLabel = d.sourceLabel || `${bankInfo.shortName} (Cloud)`;
            }
          }
        } catch (e) {}
      }

      // 4. Dự phòng ngoại tuyến theo biểu niêm yết mới nhất từng ngân hàng (không ghi đè cache)
      if (!bankRates) {
        const fb = TY_GIA_NIEM_YET_DU_PHONG[bankKey] || TY_GIA_NIEM_YET_DU_PHONG.vietcombank;
        bankRates = {
          USD: chuanHoaDoiTuongTyGia(fb.USD, 'USD'),
          CNY: chuanHoaDoiTuongTyGia(fb.CNY, 'CNY'),
          EUR: chuanHoaDoiTuongTyGia(fb.EUR, 'EUR'),
          GBP: chuanHoaDoiTuongTyGia(fb.GBP, 'GBP')
        };
        sourceLabel = `${bankInfo.shortName} (Dự phòng)`;
      }

      window.allBanksDailyRates[bankKey] = bankRates;
      apDungTyGiaHienHanh(bankRates, sourceLabel);
    };

    function layGiaTheoCotHienTai(rateObj, rateMode) {
      if (!rateObj) return 0;
      if (rateMode === 'cash') return rateObj.cash || rateObj.transfer || rateObj.sell || 0;
      if (rateMode === 'transfer' || rateMode === 'buy') return rateObj.transfer || rateObj.buy || rateObj.cash || rateObj.sell || 0;
      return rateObj.sell || rateObj.transfer || 0;
    }

    function apDungTyGiaHienHanh(bankRates, sourceLabel = '') {
      if (!bankRates) return;
      let mode = window.currentRateType || 'sell';
      if (mode === 'buy') mode = 'transfer';
      window.currentRateType = mode;
      try { localStorage.setItem('argon_pref_rate_type', mode); } catch (e) {}

      if (sourceLabel) window.lastRateSourceLabel = sourceLabel;

      window.currentExchangeRates = {
        USD: layGiaTheoCotHienTai(bankRates.USD, mode) || 26230,
        CNY: layGiaTheoCotHienTai(bankRates.CNY, mode) || 3966.01,
        EUR: layGiaTheoCotHienTai(bankRates.EUR, mode) || 29016.70,
        GBP: layGiaTheoCotHienTai(bankRates.GBP, mode) || 34495,
        VND: 1
      };
      window.exchangeRatesUpdateDate = new Date().toLocaleDateString('vi-VN');
      hienThiWidgetTyGiaTrenStudio(window.lastRateSourceLabel);
    }

    // Cho phép sửa tay trực tiếp trên ô tỷ giá nếu kế toán/sales chốt được tỷ giá ưu đãi Treasury với ngân hàng
    window.capNhatTyGiaThuCongTuO = function(code, rawInput) {
      const val = docSoTyGiaVN(rawInput);
      const bankKey = window.currentBankCode || 'vietcombank';
      const curRates = window.allBanksDailyRates[bankKey];
      if (!kiemTraTyGiaHopLe(code, val)) {
        hienThiWidgetTyGiaTrenStudio(window.lastRateSourceLabel);
        hienToast(`⚠️ Tỷ giá ${code} không nằm trong biên độ hợp lệ!`);
        return;
      }
      const mode = window.currentRateType || 'sell';
      if (curRates && curRates[code]) {
        curRates[code][mode] = val;
        if (mode === 'transfer') curRates[code].buy = val;
      }
      window.currentExchangeRates[code] = val;
      window.lastRateSourceLabel = 'Tỷ giá chốt tay';
      hienThiWidgetTyGiaTrenStudio('Tỷ giá chốt tay');
      hienToast(`✏️ Đã áp dụng tỷ giá chốt ${code} = ${dinhDangSoTyGiaVN(val)} đ!`);
    };

    // Công thức quy đổi ngoại tệ chuẩn kế toán ngân hàng đa chiều (VND <-> USD <-> CNY <-> EUR <-> GBP)
    window.quyDoiTienTeDonHang = function(fromCur, toCur, fromJoule = false) {
      const src = String(fromCur || '').toUpperCase();
      const dst = String(toCur || '').toUpperCase();
      if (!src || !dst || src === dst) {
        hienToast('⚠️ Vui lòng chọn 2 loại tiền tệ khác nhau để quy đổi!');
        return;
      }

      const rates = window.currentExchangeRates || { USD: 26230, CNY: 3966.01, EUR: 29016.70, GBP: 34495, VND: 1 };
      const srcVnd = (src === 'VND') ? 1 : Number(rates[src]);
      const dstVnd = (dst === 'VND') ? 1 : Number(rates[dst]);
      if (!srcVnd || !dstVnd) {
        hienToast('❌ Không tìm thấy dữ liệu tỷ giá để quy đổi!');
        return;
      }

      const draftGiaEl = document.getElementById('inGia');
      const draftGiaVal = parseFloat(draftGiaEl?.value) || 0;
      if ((!window.gioHang || window.gioHang.length === 0) && draftGiaVal <= 0) {
        const msgEmpty = '⚠️ Chưa có sản phẩm trong đơn hoặc ô Đơn giá đang bằng 0!';
        if (fromJoule) jouleAppendMsg(msgEmpty);
        else hienToast(msgEmpty);
        return;
      }

      duLieuDaThayDoiBoiNguoiDung = true;
      const ratio = srcVnd / dstVnd;

      if (window.gioHang && window.gioHang.length > 0) {
        window.gioHang.forEach(item => {
          const oldPrice = Number(item.gia) || 0;
          const converted = oldPrice * ratio;
          item.gia = (dst === 'VND') ? Math.round(converted) : Number(converted.toFixed(2));
          if (item.appliedOrderCostInCur) {
            const convOrd = Number(item.appliedOrderCostInCur) * ratio;
            item.appliedOrderCostInCur = (dst === 'VND') ? Math.round(convOrd) : Number(convOrd.toFixed(4));
          }
          if (item.baseGoodsPriceCur !== undefined) {
            const convBase = Number(item.baseGoodsPriceCur) * ratio;
            item.baseGoodsPriceCur = (dst === 'VND') ? Math.round(convBase) : Number(convBase.toFixed(4));
          }
        });
      }
      if (draftGiaEl && draftGiaVal > 0) {
        const convertedDraft = draftGiaVal * ratio;
        draftGiaEl.value = (dst === 'VND') ? String(Math.round(convertedDraft)) : convertedDraft.toFixed(2);
        if (window.draftGiaAppliedOrderCostCur) {
          const convDraftOrd = Number(window.draftGiaAppliedOrderCostCur) * ratio;
          window.draftGiaAppliedOrderCostCur = (dst === 'VND') ? Math.round(convDraftOrd) : Number(convDraftOrd.toFixed(4));
        }
        if (window.draftBaseGoodsPriceCur !== undefined) {
          const convDraftBase = Number(window.draftBaseGoodsPriceCur) * ratio;
          window.draftBaseGoodsPriceCur = (dst === 'VND') ? Math.round(convDraftBase) : Number(convDraftBase.toFixed(4));
        }
      }

      window.lastSelectedCurrency = dst;
      if (document.getElementById('inCurrency')) {
        document.getElementById('inCurrency').value = dst;
      }

      if (dst === 'VND') {
        window.doiCheDo('BG_VN');
      } else if (dst === 'CNY') {
        window.doiCheDo(window.cheDoHienTai === 'BG_EN' ? 'BG_EN' : 'BG_CN');
      } else {
        window.doiCheDo(window.cheDoHienTai === 'BG_CN' ? 'BG_CN' : 'BG_EN');
      }

      renderTable();
      updatePreview();
      hienThiWidgetTyGiaTrenStudio(window.lastRateSourceLabel);

      const bankShort = DANH_SACH_NGAN_HANG_VN[window.currentBankCode]?.shortName || 'Ngân hàng';
      const colLabel = { sell: 'Bán ra', transfer: 'Mua CK', cash: 'Mua TM' }[window.currentRateType] || 'Bán ra';
      let rateExplain = '';
      if (src === 'VND') {
        rateExplain = `1 ${dst} = ${dinhDangSoTyGiaVN(dstVnd)} đ`;
      } else if (dst === 'VND') {
        rateExplain = `1 ${src} = ${dinhDangSoTyGiaVN(srcVnd)} đ`;
      } else {
        rateExplain = `1 ${src} = ${ratio.toLocaleString('vi-VN', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} ${dst} (${dinhDangSoTyGiaVN(srcVnd)} / ${dinhDangSoTyGiaVN(dstVnd)})`;
      }

      const summaryToast = `✅ Đã đổi đơn giá ${src} ➔ ${dst} theo ${bankShort} (${colLabel}: ${rateExplain})`;
      hienToast(summaryToast);
      if (fromJoule) {
        jouleAppendMsg(`✅ Đã quy đổi đơn giá từ <b>${src} ➔ ${dst}</b> theo tỷ giá thực tế <b>${bankShort} (${colLabel})</b>:<br>• Tỷ lệ áp dụng: <b>${rateExplain}</b>`);
      }
    };

    window.thucHienQuyDoiTuWidget = function() {
      const fromCur = document.getElementById('fxConvertFrom')?.value || 'VND';
      const toCur = document.getElementById('fxConvertTo')?.value || 'USD';
      window.quyDoiTienTeDonHang(fromCur, toCur, false);
    };

    window.doiTienTeBaoGia = function(newCur) {
      const nextCur = String(newCur || 'USD').toUpperCase();
      const prevCur = String(window.lastSelectedCurrency || 'USD').toUpperCase();
      if (dangNapDuLieuDon) {
        window.lastSelectedCurrency = nextCur;
        renderTable();
        return;
      }

      if (prevCur !== nextCur && window.gioHang && window.gioHang.length > 0) {
        const bankShort = DANH_SACH_NGAN_HANG_VN[window.currentBankCode]?.shortName || 'Ngân hàng';
        const colLabel = { sell: 'Bán ra', transfer: 'Mua CK', cash: 'Mua TM' }[window.currentRateType] || 'Bán ra';
        window.lastSelectedCurrency = nextCur;
        renderTable();
        if (typeof window.tinhGiaThanhNguyenLieu === 'function') window.tinhGiaThanhNguyenLieu(false);
        window.hienHopThoaiXacNhan(
          `Bạn vừa chuyển đơn vị tiền tệ từ ${prevCur} sang ${nextCur}. Bạn có muốn tự động quy đổi luôn đơn giá của ${window.gioHang.length} sản phẩm trong đơn theo tỷ giá ${bankShort} (${colLabel}) hiện tại không?`,
          function() {
            window.quyDoiTienTeDonHang(prevCur, nextCur, false);
          }
        );
        return;
      }

      window.lastSelectedCurrency = nextCur;
      renderTable();
      hienThiWidgetTyGiaTrenStudio(window.lastRateSourceLabel);
    };

    window.hienThiWidgetTyGiaTrenStudio = function(sourceLabel = '') {
      let widget = document.getElementById('sapExchangeRateWidget');
      if (!widget) {
        const targetContainer = document.getElementById('rowEnOptions');
        if (!targetContainer) return;

        widget = document.createElement('div');
        widget.id = 'sapExchangeRateWidget';
        targetContainer.parentNode.insertBefore(widget, targetContainer);
      }
      widget.classList.toggle('open', Boolean(window.fxWidgetExpanded));

      const prevFrom = document.getElementById('fxConvertFrom')?.value || ((window.cheDoHienTai === 'BG_VN') ? 'VND' : (window.lastSelectedCurrency || 'USD'));
      const defaultTo = (prevFrom === 'VND') ? (window.cheDoHienTai === 'BG_CN' ? 'CNY' : 'USD') : (prevFrom === 'USD' ? 'CNY' : 'USD');
      const prevTo = document.getElementById('fxConvertTo')?.value || defaultTo;

      const r = window.currentExchangeRates || {};
      const bankData = window.allBanksDailyRates?.[window.currentBankCode] || {};
      const curRateType = window.currentRateType || 'sell';
      const colShortLabel = { sell: 'Bán ra', transfer: 'Mua CK', cash: 'Mua TM' }[curRateType] || 'Bán ra';

      let bankOpts = '';
      for (const [k, info] of Object.entries(DANH_SACH_NGAN_HANG_VN)) {
        bankOpts += `<option value="${k}" ${k === window.currentBankCode ? 'selected' : ''}>${info.name}</option>`;
      }

      const curList = ['VND', 'USD', 'CNY', 'EUR', 'GBP'];
      const buildCurOpts = (selected) => curList.map(c => `<option value="${c}" ${c === selected ? 'selected' : ''}>${c}</option>`).join('');

      const buildRateTile = (code, colorCss) => {
        const item = bankData[code];
        const subTag = item?.refBank
          ? `<span style="font-size:9.5px;color:#64748b;font-weight:600;" title="Agribank Hội sở không niêm yết CNY trực tuyến nên tham chiếu tỷ giá Vietcombank">(${item.refBank})</span>`
          : ((curRateType === 'cash' && item?.noCash) ? `<span style="font-size:9.5px;color:#64748b;font-weight:600;" title="Ngân hàng chỉ mua chuyển khoản đồng này">(CK)</span>` : '');
        return `
          <div class="fx-rate-tile">
            <span style="font-weight:700; color:var(--sap-text-secondary); white-space:nowrap;">${code} ${subTag}</span>
            <div style="display:inline-flex; align-items:center; gap:2px; min-width:0;">
              <input type="text" inputmode="decimal" class="fx-rate-input" value="${dinhDangSoTyGiaVN(r[code])}"
                title="Chạm để nhập tỷ giá chốt tay ưu đãi nếu cần"
                onblur="capNhatTyGiaThuCongTuO('${code}', this.value)"
                onkeydown="if(event.key==='Enter') this.blur()"
                style="color:${colorCss};">
              <span style="font-weight:700; color:${colorCss}; font-size:11px;">đ</span>
            </div>
          </div>`;
      };

      const badgeText = sourceLabel || window.lastRateSourceLabel || 'Đã cập nhật';
      const isFallback = /Dự phòng/.test(badgeText);
      const curBankInfo = DANH_SACH_NGAN_HANG_VN[window.currentBankCode] || DANH_SACH_NGAN_HANG_VN.vietcombank;
      const isOpen = Boolean(window.fxWidgetExpanded);
      const quickRateLine = `USD ${dinhDangSoTyGiaVN(r.USD)} • CNY ${dinhDangSoTyGiaVN(r.CNY)} đ`;

      widget.innerHTML = `
        <div class="fx-widget-header" onclick="batTatWidgetTyGia()">
          <div style="display:flex; align-items:center; gap:7px; min-width:0;">
            <span style="color:var(--sap-brand, #0070f2); display:inline-flex; flex-shrink:0;">${taoSapSvgIcon(SAP_PATHS.fx, 'currentColor', '14px')}</span>
            <div style="min-width:0;">
              <div style="font-size:12px; font-weight:800; color:var(--sap-brand, #0070f2); line-height:1.25; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                Tỷ giá ${escapeHtml(curBankInfo.shortName)} (${colShortLabel})
              </div>
              <div style="font-size:10.5px; color:var(--sap-text-secondary); font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                ${quickRateLine}
              </div>
            </div>
          </div>
          <div style="display:inline-flex; align-items:center; gap:5px; flex-shrink:0;">
            <span id="lblRateSyncStatus" style="font-size:10px; font-weight:700; color:${isFallback ? 'var(--sap-warning, #c35500)' : 'var(--sap-success, #256f3a)'}; background:${isFallback ? '#fff8eb' : '#f1fdf6'}; padding:2px 7px; border-radius:99px; border:1px solid ${isFallback ? '#f8c978' : '#9be1b0'}; max-width:130px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              ${badgeText}
            </span>
            <span id="fxExpandChevron" class="fx-toggle-pill">${isOpen ? 'Thu gọn ▴' : 'Mở ▾'}</span>
          </div>
        </div>

        <div class="fx-widget-body">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:10.5px; color:#5b738b;">
            <span>Ngày cập nhật: <b>${window.exchangeRatesUpdateDate || new Date().toLocaleDateString('vi-VN')}</b></span>
            ${curBankInfo.officialUrl ? `<a href="${curBankInfo.officialUrl}" target="_blank" rel="noopener" title="Mở bảng tỷ giá gốc của ${curBankInfo.shortName} để đối chiếu" style="font-size:10.5px; font-weight:700; color:var(--sap-brand); text-decoration:none; padding:2px 7px; border-radius:5px; background:#ffffff; border:1px solid #cce0fa;">Bảng tỷ giá gốc ${escapeHtml(curBankInfo.shortName)} ↗</a>` : ''}
          </div>

          <div class="fx-bank-controls">
            <select onchange="window.currentBankCode=this.value; taiTyGiaNgoaiTeClient(false);" style="flex:1.45; padding:5px 7px; font-weight:700; font-size:11.5px; border-radius:7px;">
              ${bankOpts}
            </select>
            <select onchange="window.currentRateType=this.value; apDungTyGiaHienHanh(window.allBanksDailyRates[window.currentBankCode]);" style="flex:0.95; padding:5px 6px; font-weight:700; font-size:11.5px; border-radius:7px;" title="Chọn cột tỷ giá niêm yết của ngân hàng">
              <option value="sell" ${curRateType === 'sell' ? 'selected' : ''}>Bán ra</option>
              <option value="transfer" ${curRateType === 'transfer' ? 'selected' : ''}>Mua CK</option>
              <option value="cash" ${curRateType === 'cash' ? 'selected' : ''}>Mua TM</option>
            </select>
            <button type="button" onclick="taiTyGiaNgoaiTeClient(true); hienToast('🔄 Đang cập nhật tỷ giá niêm yết mới nhất từ ngân hàng...');" class="sap-btn" style="height:29px; padding:0 9px; font-size:11px; flex-shrink:0;">
              ${taoSapSvgIcon(SAP_PATHS.refresh, 'currentColor', '11.5px')} <span>Làm mới</span>
            </button>
          </div>

          <div class="fx-rate-grid">
            ${buildRateTile('USD', 'var(--sap-brand)')}
            ${buildRateTile('CNY', 'var(--sap-warning)')}
            ${buildRateTile('EUR', 'var(--sap-success)')}
            ${buildRateTile('GBP', 'var(--sap-joule)')}
          </div>

          <div class="fx-convert-row">
            <span class="fx-convert-label" style="font-size:11px; font-weight:700; color:#354a5f; white-space:nowrap;">Quy đổi giá:</span>
            <select id="fxConvertFrom" style="flex:1; padding:4px 6px; font-size:11.5px; font-weight:700; border-radius:6px;">
              ${buildCurOpts(prevFrom)}
            </select>
            <span style="font-weight:800; color:var(--sap-brand);">➔</span>
            <select id="fxConvertTo" style="flex:1; padding:4px 6px; font-size:11.5px; font-weight:700; border-radius:6px;">
              ${buildCurOpts(prevTo === prevFrom ? (prevFrom === 'USD' ? 'CNY' : 'USD') : prevTo)}
            </select>
            <button type="button" class="sap-btn sap-btn-emphasized" onclick="thucHienQuyDoiTuWidget()" style="height:27px; padding:0 10px; font-size:11px; flex-shrink:0;">Đổi giá</button>
          </div>
        </div>
      `;
      if (typeof window.tinhChiPhiLogisticsCaDon === 'function') window.tinhChiPhiLogisticsCaDon(false);
      if (typeof window.tinhGiaThanhNguyenLieu === 'function') window.tinhGiaThanhNguyenLieu(false);
    };

    // =====================================================
    // 9. ĐỒNG BỘ ICON SVG CHÍNH HÃNG SAP FIORI (./SAP/Icons)
    // =====================================================
    function taoSapSvgIcon(pathData, color = "currentColor", size = "14px") {
      return `<svg xmlns="http://www.w3.org/2000/svg" fill="${color}" viewBox="0 0 16 16" style="width:${size};height:${size};display:inline-block;vertical-align:middle;flex-shrink:0;"><path d="${pathData}"/></svg>`;
    }

    const SAP_PATHS = {
      menu: "M15.25 12.5a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1 0-1.5h14.5Zm0-5.5a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1 0-1.5h14.5Zm0-5a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1 0-1.5h14.5Z",
      add: "M8 1a.75.75 0 0 1 .75.75v5.5h5.5a.75.75 0 0 1 0 1.5h-5.5v5.5a.75.75 0 0 1-1.5 0v-5.5h-5.5a.75.75 0 0 1 0-1.5h5.5v-5.5A.75.75 0 0 1 8 1Z",
      cloud: "M7.813 2c2.085 0 3.828 1.332 4.497 3.168 2.099.363 3.69 2.248 3.69 4.38C16 11.724 14.152 14 11.87 14H3.486a3.493 3.493 0 0 1-.472-6.954c0-.08.004-.16.004-.241A4.8 4.8 0 0 1 7.813 2Z",
      cloudCheck: "M7.155 2.006a.75.75 0 0 1 .19 1.488c-1.59.203-2.826 1.748-2.826 3.31 0 .347-.01.672-.02.983a.75.75 0 0 1-.75.726c-1.17 0-2.249.712-2.249 1.994 0 1.1.894 1.993 1.987 1.993h8.382c1.384 0 2.595-1.47 2.63-2.77a.75.75 0 0 1 1.5.04c-.057 2.113-1.941 4.23-4.13 4.23H3.487a3.493 3.493 0 0 1-.472-6.954c0-.08.004-.16.004-.241 0-2.306 1.815-4.503 4.136-4.8Zm7.526.256a.75.75 0 0 1 1.138.976l-3 3.5a.75.75 0 0 1-1.1.042l-1.5-1.5a.75.75 0 0 1 1.061-1.06l.927.926 2.474-2.884Z",
      pdf: "M12.25 0C13.216 0 14 .784 14 1.75v12.5A1.75 1.75 0 0 1 12.25 16h-8.5A1.75 1.75 0 0 1 2 14.25V6.37c0-.417.15-.821.42-1.139L6.38.611A1.751 1.751 0 0 1 7.71 0h4.54ZM7.71 1.5a.25.25 0 0 0-.19.087L7 2.193V5.25a.75.75 0 0 1-.75.75H3.738c-.089.104-.238.37-.238.37v7.88c0 .138.112.25.25.25h8.5a.25.25 0 0 0 .25-.25V1.75a.25.25 0 0 0-.25-.25H7.71Z",
      mail: "M13.25 2A2.75 2.75 0 0 1 16 4.75v6.5A2.75 2.75 0 0 1 13.25 14H2.75A2.75 2.75 0 0 1 0 11.25v-6.5A2.75 2.75 0 0 1 2.75 2h10.5ZM9.521 8.54a2.75 2.75 0 0 1-3.042 0L1.5 5.232v6.018c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25V5.232L9.521 8.54Z",
      customer: "M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0Zm-.025 10.95a4.903 4.903 0 0 0-4.04 2.12A6.47 6.47 0 0 0 8 14.5a6.47 6.47 0 0 0 4.031-1.403 4.903 4.903 0 0 0-4.056-2.147Z",
      product: "M4.668 2.077a.75.75 0 0 1 .727.035l5.25 3.25A.75.75 0 0 1 11 6v1.25a.75.75 0 0 1-1.5 0v-.833L5.022 3.646 2.5 5.392v5.682L8 14.375l.445-.267a.75.75 0 1 1 .772 1.287l-.831.499Z",
      refresh: "M15.25 0a.75.75 0 0 1 .75.75v5a.75.75 0 0 1-.75.75h-5a.75.75 0 0 1 0-1.5h3.517a6.5 6.5 0 1 0 .51 4.7s.084-.354.098-.425a.75.75 0 1 1 1.472.293s-.1.435-.123.522A8 8 0 1 1 14.5 3.336V.75a.75.75 0 0 1 .75-.75Z",
      openFolder: "M5.146 2.015c.144.028.279.1.384.205L6.811 3.5l4.621.009c.883.09 1.572.835 1.572 1.741V6h1.244a1.75 1.75 0 0 1 1.706 2.144l-1.038 4.5A1.752 1.752 0 0 1 13.209 14H2.959a1.751 1.751 0 0 1-1.75-1.71L.018 3.999A1.75 1.75 0 0 1 1.751 2l3.394.015ZM3.826 7.5a.251.251 0 0 0-.247.203l-.867 4.5a.25.25 0 0 0 .247.297h10.25a.25.25 0 0 0 .244-.193l1.039-4.5a.25.25 0 0 0-.244-.307H3.825Z",
      delete: "M10.25 0C11.216 0 12 .784 12 1.75V3.5h2.25a.75.75 0 0 1 0 1.5h-.75v9.25A1.75 1.75 0 0 1 11.75 16h-7.5a1.75 1.75 0 0 1-1.741-1.571L2.5 5h-.75a.75.75 0 0 1 0-1.5H4V1.75C4 .784 4.784 0 5.75 0h4.5ZM4.005 14.3a.25.25 0 0 0 .245.2h7.5a.25.25 0 0 0 .25-.25V5H4l.005 9.3Z",
      globe: "M9.18.087A8.001 8.001 0 0 1 8 16 8 8 0 0 1 3.16 1.632C4.421.612 6.014 0 7.84 0c.449 0 .895.021 1.34.087ZM1.696 6.41A6.501 6.501 0 0 0 7 14.423v-1.839c-1.025-.325-1.777-1.267-1.894-2.33L1.696 6.41ZM10 3.25a.75.75 0 0 1-.75.75H7v1.25a.75.75 0 0 1-.75.75H4.646l1.737 2H9.25a.75.75 0 0 1 .75.75V11c1.096 0 2.1.682 2.455 1.73A6.48 6.48 0 0 0 14.5 8 6.502 6.502 0 0 0 10 1.814V3.25Z",
      translate: "M12.5 6a.75.75 0 0 1 .704.492l2.75 7.5a.75.75 0 0 1-1.408.516L13.9 12.75h-2.8l-.645 1.758a.75.75 0 0 1-1.408-.516l2.799-7.606A.75.75 0 0 1 12.5 6ZM5.75 1a.75.75 0 0 1 .75.75v.75h3.75a.75.75 0 0 1 0 1.5H8.871a9.72 9.72 0 0 1-2.084 4.175l1.876 1.449c.352.272.44.692.213 1.038a.75.75 0 0 1-1.038.214s-.143-.075-.574-.403a90.163 90.163 0 0 1-1.51-1.207l-3.467 3.507v.002a.751.751 0 0 1-1.072-1.05L4.668 8.23c-.623-.65-1.212-1.385-1.59-2.148a.75.75 0 1 1 1.344-.666c.285.575.749 1.164 1.275 1.72A8.2 8.2 0 0 0 7.324 4H.75a.75.75 0 0 1 0-1.5H5v-.75A.75.75 0 0 1 5.75 1Zm5.898 10.25h1.704L12.5 8.928l-.852 2.322Z",
      shipping: "M9.75 1c.966 0 1.75.784 1.75 1.75V3h1.795c.74 0 1.4.465 1.648 1.161l.955 2.674c.068.189.102.388.102.588v2.827A1.75 1.75 0 0 1 14.25 12c-.04 0-.219.012-.298.012.097.484.047.987-.142 1.444A2.524 2.524 0 0 1 11.5 15c-1 0-1.927-.62-2.31-1.544A2.51 2.51 0 0 1 9.05 12c-.707 0-1.948 0-2.123.012.096.484.047.987-.142 1.444A2.524 2.524 0 0 1 4.475 15c-1 0-1.927-.62-2.31-1.544A2.542 2.542 0 0 1 2.022 12H1.75A1.75 1.75 0 0 1 0 10.25v-7.5C0 1.784.784 1 1.75 1h8Z",
      salesDoc: "M11.25 0C12.216 0 13 .784 13 1.75v2.5a.75.75 0 0 1-1.5 0v-2.5a.25.25 0 0 0-.25-.25H6.71a.25.25 0 0 0-.19.087L6 2.193V5.25a.75.75 0 0 1-.75.75H2.738l-.238.37v7.88c0 .138.112.25.25.25h4.5a.75.75 0 0 1 0 1.5h-4.5A1.75 1.75 0 0 1 1 14.25V6.37c0-.417.15-.821.42-1.139L5.38.611A1.751 1.751 0 0 1 6.71 0h4.54Z",
      fx: "M7 9c.381 0 .712.271.782.643l.262 1.313 1.313.262c.372.07.643.4.643.782a.796.796 0 0 1-.643.782l-1.313.262-.262 1.313A.796.796 0 0 1 7 15a.796.796 0 0 1-.782-.643l-.262-1.313-1.313-.262A.796.796 0 0 1 4 12c0-.381.271-.712.643-.782l1.313-.262.262-1.313A.796.796 0 0 1 7 9Zm6.25-8A2.75 2.75 0 0 1 16 3.75v7.5A2.75 2.75 0 0 1 13.25 14h-.5a.75.75 0 0 1 0-1.5h.5c.69 0 1.25-.56 1.25-1.25V5.5h-13v5.75c0 .777.58 1.25 1.375 1.25a.75.75 0 0 1 0 1.5C1.289 14 0 12.846 0 11.25v-7.5A2.75 2.75 0 0 1 2.75 1h10.5Z"
    };

    function dongBoSapIconsToanHeThong() {
      capNhatTrangThaiNutAutoCloud('Tự động lưu Cloud: BẬT', false);
      try {
        const savedColor = localStorage.getItem('argon_pdf_color');
        if (savedColor && /^#[0-9a-fA-F]{6}$/.test(savedColor)) {
          const picker = document.getElementById('liveColorPicker');
          const hexTxt = document.getElementById('liveColorHex');
          if (picker) picker.value = savedColor;
          if (hexTxt) hexTxt.value = savedColor.toUpperCase();
          window.capNhatBienMauPhuA4(savedColor);
        } else {
          window.capNhatBienMauPhuA4(document.getElementById('liveColorPicker')?.value || '#007a3d');
        }
        const savedFitMode = localStorage.getItem('argon_pdf_page_fit');
        if (savedFitMode && document.getElementById('pdfPageFitSelect')) {
          document.getElementById('pdfPageFitSelect').value = savedFitMode;
        }
        const savedTheme = localStorage.getItem('argon_pdf_theme');
        if (savedTheme && document.getElementById('pdfThemeSelect')) {
          const sel = document.getElementById('pdfThemeSelect');
          if (Array.from(sel.options).some(o => o.value === savedTheme)) {
            sel.value = savedTheme;
            window.doiGiaoDienPDF(savedTheme, false);
          }
        }
      } catch (e) {}
    }

    // =====================================================
    // KHỞI CHẠY HỆ THỐNG KHI MỞ WEB (CHẾ ĐỘ ĐA NGƯỜI DÙNG)
    // =====================================================
    window.addEventListener('DOMContentLoaded', async () => {
      khoiTaoGiaoDienThongBaoSAP();
      damBaoHienThiWebsiteCongTy();

      // 1. Tắt tự động hiện Joule AI khi mới mở trang
      document.getElementById('sapJouleDrawer')?.classList.remove('open');
      document.getElementById('btnJouleShellToggle')?.classList.remove('active');

      // 2. Thu gọn menu trái trên màn hình nhỏ / điện thoại
      if (window.innerWidth <= 1024) {
        document.getElementById('sapSideNav')?.classList.add('collapsed');
      }

      // 3. Khởi tạo ngày lập & mã đơn riêng biệt cho mỗi người truy cập (tránh 4-5 người đè đơn QUO-2026-001)
      if (document.getElementById('inNgay') && !document.getElementById('inNgay').value) {
        document.getElementById('inNgay').value = new Date().toLocaleDateString('vi-VN');
      }
      const inMaEl = document.getElementById('inMa');
      const savedSessionMa = sessionStorage.getItem('argon_active_ma_don');
      if (inMaEl && (!inMaEl.value || inMaEl.value === 'QUO-2026-001')) {
        const maRieng = savedSessionMa || taoMaDonNgauNhienKhongTrung();
        inMaEl.value = maRieng;
        sessionStorage.setItem('argon_active_ma_don', maRieng);
      }

      // 4. Đồng bộ Icon SAP, Logo, Watermark & Định danh Live Sync
      capNhatAvatarNguoiDungTrenShell();
      const btnLiveInit = document.getElementById('btnToggleLiveSyncMode');
      const lblLiveInit = document.getElementById('lblLiveSyncMode');
      if (btnLiveInit) btnLiveInit.classList.toggle('active', window.liveFollowModeEnabled);
      if (lblLiveInit) lblLiveInit.innerText = window.liveFollowModeEnabled ? 'Live Sync: BẬT' : 'Live Sync: TẮT';

      dongBoSapIconsToanHeThong();
      khoiPhucLogoVaWatermarkTuBoNho();
      window.chuyenManHinhKapella('STUDIO');
      window.doiCheDo('BG_VN');

      // 5. Kích hoạt lắng nghe Realtime Firestore & Presence kiểu Google Sheets
      kichHoatDongBoRealtimeDaNguoiDung();
      const initMa = document.getElementById('inMa')?.value.trim();
      if (initMa) dangKyLangNgheDonDangMoLive(initMa);
      capNhatPresenceLenCloud(true);
      if (!presenceHeartbeatInterval) {
        presenceHeartbeatInterval = setInterval(() => {
          if (document.visibilityState === 'visible') capNhatPresenceLenCloud(true);
          renderGiaoDienCongTacLive();
        }, 25000);
      }
      window.addEventListener('beforeunload', () => {
        try {
          db.collection('DM_Presence').doc(window.currentClientSessionId).set({
            lastSeenMs: 0,
            activeOrderId: ''
          }, { merge: true }).catch(() => {});
        } catch (e) {}
      });

      // 6. Tải tỷ giá ngân hàng Việt Nam hôm nay (ưu tiên đọc từ Cloud chung của cả nhóm)
      setTimeout(() => {
        taiTyGiaNgoaiTeClient(false);
      }, 300);
    });

    window.addEventListener('load', () => {
      // Giữ định dạng ngày chuẩn vi-VN nếu script cũ ghi đè
      const ngayEl = document.getElementById('inNgay');
      if (ngayEl && !duLieuDaThayDoiBoiNguoiDung) {
        const vnToday = new Date().toLocaleDateString('vi-VN');
        ngayEl.value = vnToday;
        if (document.getElementById('preNgay')) document.getElementById('preNgay').innerText = vnToday;
      }
      setTimeout(khoiPhucLogoVaWatermarkTuBoNho, 200);
    });

// ==========================================================================
// 10. ĐỊNH DẠNG CHỌN VÙNG (SELECTION RANGE) & ĐỒNG BỘ ĐỊNH DẠNG LÊN CLOUD
// ==========================================================================
window.currentWordFontSize = 12;
    window.savedA4SelectionRange = null;

    // 1. Tự động bật chế độ cho phép bôi đen & ghi nhớ chính xác đoạn chữ bạn vừa quét chọn trên tờ A4
    function kichHoatChonVungTrenA4() {
      const paper = document.getElementById('a4Paper');
      if (!paper) return;
      paper.setAttribute('contenteditable', 'true');
      paper.setAttribute('spellcheck', 'false');
      paper.style.outline = 'none';

      const luuVungChon = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const range = sel.getRangeAt(0);
          if (paper.contains(range.commonAncestorContainer) && range.toString().trim().length > 0) {
            window.savedA4SelectionRange = range.cloneRange();
          }
        }
      };

      paper.addEventListener('mouseup', luuVungChon);
      paper.addEventListener('keyup', luuVungChon);
      paper.addEventListener('touchend', luuVungChon);
      paper.addEventListener('input', () => {
        duLieuDaThayDoiBoiNguoiDung = true;
        window.tuDongLuuLenCloud();
      });
    }

    function dongBoDinhDangVuaChinhLenCloud() {
      duLieuDaThayDoiBoiNguoiDung = true;
      if (typeof window.thuThapDinhDangA4TuyChinh === 'function') {
        window.thuThapDinhDangA4TuyChinh();
      }
      if (typeof window.tuDongLuuLenCloud === 'function') {
        window.tuDongLuuLenCloud();
      }
    }

    document.addEventListener('DOMContentLoaded', kichHoatChonVungTrenA4);
    setTimeout(kichHoatChonVungTrenA4, 500);

    // Khôi phục lại đúng đoạn bôi đen trước khi áp dụng Font / Cỡ chữ / Màu sắc
    function khoiPhucVungBoiDenA4() {
      const paper = document.getElementById('a4Paper');
      if (paper && paper.getAttribute('contenteditable') !== 'true') {
        paper.setAttribute('contenteditable', 'true');
      }
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && paper && paper.contains(sel.anchorNode) && sel.toString().trim().length > 0) {
        return sel.getRangeAt(0);
      }
      if (window.savedA4SelectionRange && sel) {
        sel.removeAllRanges();
        sel.addRange(window.savedA4SelectionRange);
        return window.savedA4SelectionRange;
      }
      return null;
    }

    // Hàm bọc style trực tiếp vào đúng đoạn chữ đang tô đen (không ảnh hưởng chỗ khác)
    function apDungStyleChoDoanBoiDen(styleProp, styleVal) {
      const range = khoiPhucVungBoiDenA4();
      if (!range || range.collapsed) {
        if (typeof hienToast === 'function') {
          hienToast("⚠️ Hãy bôi đen (quét chọn) đoạn chữ trên tờ A4 trước khi đổi!");
        }
        return false;
      }

      const span = document.createElement('span');
      span.style[styleProp] = styleVal;

      try {
        const fragment = range.extractContents();
        // Xóa style trùng bên trong các thẻ con (nếu đoạn đó đã từng đổi trước đó)
        fragment.querySelectorAll('span').forEach(s => {
          if (s.style && s.style[styleProp]) s.style[styleProp] = '';
        });
        span.appendChild(fragment);
        range.insertNode(span);

        // Giữ nguyên vùng bôi đen trên đoạn vừa đổi để bạn có thể chỉnh tiếp cỡ chữ / màu sắc
        const newRange = document.createRange();
        newRange.selectNodeContents(span);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(newRange);
        window.savedA4SelectionRange = newRange.cloneRange();
        return true;
      } catch (e) {
        console.warn("Lỗi bọc vùng chọn:", e);
        return false;
      }
    }

    // 2. Đổi Font chữ: Chỉ đổi đúng chỗ đang tô đen
    window.apDungFontWord2026 = function(fontFamilyVal) {
      // Xóa thẻ style toàn trang cũ nếu từng bị tạo trước đó
      const oldGlobalFont = document.getElementById('word2026CustomFontStyle');
      if (oldGlobalFont) oldGlobalFont.remove();

      if (apDungStyleChoDoanBoiDen('fontFamily', fontFamilyVal)) {
        dongBoDinhDangVuaChinhLenCloud();
        if (typeof hienToast === 'function') hienToast("🔤 Đã đổi Font & tự động lưu Cloud!");
      }
    };

    // 3. Đổi Cỡ chữ: Chỉ đổi đúng chỗ đang tô đen
    window.apDungCoChuWord2026 = function(sizePx) {
      const oldGlobalSize = document.getElementById('word2026CustomSizeStyle');
      if (oldGlobalSize) oldGlobalSize.remove();

      const num = Math.min(36, Math.max(8, parseFloat(sizePx) || 12));
      window.currentWordFontSize = num;
      const sel = document.getElementById('wordFontSizeSelect');
      if (sel) sel.value = String(num);

      if (apDungStyleChoDoanBoiDen('fontSize', num + 'px')) {
        dongBoDinhDangVuaChinhLenCloud();
        if (typeof hienToast === 'function') hienToast(`📏 Đã đổi cỡ chữ (${num}pt) & tự động lưu Cloud!`);
      }
    };

    window.tangGiamCoChuWord2026 = function(delta) {
      window.apDungCoChuWord2026((window.currentWordFontSize || 12) + delta);
    };

    // 4. In đậm (B), In nghiêng (I), Gạch chân (U), Gạch ngang (ab): Chỉ áp dụng chỗ tô đen
    window.dinhDangChuWord2026 = function(cmd) {
      const range = khoiPhucVungBoiDenA4();
      if (!range || range.collapsed) {
        if (typeof hienToast === 'function') hienToast("⚠️ Hãy bôi đen đoạn chữ trên tờ A4 trước!");
        return;
      }
      document.execCommand(cmd, false, null);
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        window.savedA4SelectionRange = sel.getRangeAt(0).cloneRange();
      }
      dongBoDinhDangVuaChinhLenCloud();
    };

    // 5. Tô dạ quang (Highlight): Chỉ tô chỗ đang bôi đen
    window.toDaQuangWord2026 = function(color) {
      const range = khoiPhucVungBoiDenA4();
      if (!range || range.collapsed) {
        if (typeof hienToast === 'function') hienToast("⚠️ Hãy bôi đen đoạn chữ cần tô dạ quang!");
        return;
      }
      document.execCommand('hiliteColor', false, color);
      dongBoDinhDangVuaChinhLenCloud();
    };

    // 6. Đổi màu chữ (Font Color): Chỉ đổi màu đoạn đang bôi đen
    window.doiMauChuWord2026 = function(color) {
      const range = khoiPhucVungBoiDenA4();
      if (!range || range.collapsed) {
        if (typeof hienToast === 'function') hienToast("⚠️ Hãy bôi đen đoạn chữ cần đổi màu!");
        return;
      }
      document.execCommand('foreColor', false, color);
      dongBoDinhDangVuaChinhLenCloud();
    };

    // 7. Xóa định dạng của đoạn đang bôi đen
    window.xoaDinhDangWord2026 = function() {
      const oldGlobalFont = document.getElementById('word2026CustomFontStyle');
      if (oldGlobalFont) oldGlobalFont.remove();
      const oldGlobalSize = document.getElementById('word2026CustomSizeStyle');
      if (oldGlobalSize) oldGlobalSize.remove();

      const range = khoiPhucVungBoiDenA4();
      if (range && !range.collapsed) {
        document.execCommand('removeFormat', false, null);
        const sel = window.getSelection();
        if (sel && sel.focusNode && sel.focusNode.parentElement) {
          const parent = sel.focusNode.parentElement;
          if (parent.tagName === 'SPAN') {
            parent.style.fontFamily = '';
            parent.style.fontSize = '';
            parent.style.backgroundColor = '';
            parent.style.color = '';
          }
        }
        dongBoDinhDangVuaChinhLenCloud();
        if (typeof hienToast === 'function') hienToast("🧹 Đã xóa định dạng & cập nhật Cloud!");
      }
    };

    window.batTatPopupFont = function(forceState) {
      // Lưu lại vùng đang bôi đen ngay khoảnh khắc bấm nút "Font Chữ"
      const paper = document.getElementById('a4Paper');
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && paper && paper.contains(sel.anchorNode) && sel.toString().trim().length > 0) {
        window.savedA4SelectionRange = sel.getRangeAt(0).cloneRange();
      }

      const modal = document.getElementById('sapFontModalOverlay');
      if (!modal) return;
      if (typeof forceState === 'boolean') {
        modal.style.display = forceState ? 'flex' : 'none';
      } else {
        modal.style.display = (modal.style.display === 'flex') ? 'none' : 'flex';
      }
    };
