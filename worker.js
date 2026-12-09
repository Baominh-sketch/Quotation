// ==========================================================================
// worker.js — Cloudflare Worker Backend cho Hệ Thống ERP Báo Giá Goods Link
// Phục vụ toàn bộ file tĩnh (ASSETS) + API tỷ giá chính thức /api/ty-gia
// Lấy trực tiếp từ API gốc của Vietcombank, Techcombank & Big4 (không qua proxy)
// ==========================================================================

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const RATE_BOUNDS = {
  USD: { min: 22000, max: 32000 },
  CNY: { min: 2800,  max: 5200  },
  EUR: { min: 24000, max: 36000 },
  GBP: { min: 28000, max: 43000 }
};

function isValidRate(code, val) {
  const b = RATE_BOUNDS[code];
  if (!b) return val > 0;
  return typeof val === 'number' && !Number.isNaN(val) && val >= b.min && val <= b.max;
}

function parseBankNum(val) {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return Number.isNaN(val) ? 0 : Math.round(val * 100) / 100;
  const raw = String(val).trim();
  if (!raw || raw === '-' || raw === '—' || raw === '---') return 0;

  const m = raw.match(/\d[\d.,]*/);
  if (!m) return 0;
  const clean = m[0].replace(/[.,]+$/, '');
  if (!clean) return 0;

  let norm = clean;
  const hasDot = clean.includes('.');
  const hasComma = clean.includes(',');

  if (hasDot && hasComma) {
    norm = clean.lastIndexOf('.') > clean.lastIndexOf(',')
      ? clean.replace(/,/g, '')
      : clean.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    norm = /^\d{1,3}(,\d{3})+$/.test(clean) ? clean.replace(/,/g, '') : clean.replace(',', '.');
  } else if (hasDot) {
    norm = (/^\d{1,2}\.\d{3}$/.test(clean) || /^\d{1,3}(\.\d{3}){2,}$/.test(clean))
      ? clean.replace(/\./g, '')
      : clean;
  }

  const num = parseFloat(norm);
  return Number.isNaN(num) ? 0 : Math.round(num * 100) / 100;
}

function normalizeRateEntry(code, cashRaw, transferRaw, sellRaw, extra = {}) {
  const cash = isValidRate(code, cashRaw) ? cashRaw : 0;
  const transfer = isValidRate(code, transferRaw) ? transferRaw : cash;
  const sell = isValidRate(code, sellRaw) ? sellRaw : transfer;
  const sellCash = isValidRate(code, extra.sellCash) ? extra.sellCash : sell;
  return {
    cash: cash || transfer,
    rawCash: cash,
    noCash: cash === 0 && transfer > 0,
    transfer: transfer || sell,
    buy: transfer || cash || sell,
    sell: sell,
    sellCash: sellCash,
    refBank: extra.refBank || ''
  };
}

function getVietnamDateISO() {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const d = String(vn.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatClockFromIsoPrefix(isoStr) {
  const m = String(isoStr || '').match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (m) return `${m[4]}:${m[5]} ${m[3]}/${m[2]}/${m[1]}`;
  const mUs = String(isoStr || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (mUs) {
    let hh = parseInt(mUs[4], 10);
    if (mUs[6]) {
      const ampm = mUs[6].toUpperCase();
      if (ampm === 'PM' && hh < 12) hh += 12;
      if (ampm === 'AM' && hh === 12) hh = 0;
    }
    return `${String(hh).padStart(2, '0')}:${mUs[5]} ${mUs[2].padStart(2, '0')}/${mUs[1].padStart(2, '0')}/${mUs[3]}`;
  }
  return '';
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      headers: { 'User-Agent': UA, ...(init.headers || {}) },
      signal: ctrl.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

// 1. VIETCOMBANK CHÍNH THỨC (JSON API -> dự phòng XML chính thức)
async function fetchVietcombankOfficial() {
  const todayIso = getVietnamDateISO();

  // 1a. API JSON chính thức của trang vietcombank.com.vn/vi-VN/KHCN/Cong-cu-Tien-ich/Ty-gia
  try {
    const res = await fetchWithTimeout(`https://www.vietcombank.com.vn/api/exchangerates?date=${todayIso}`, {
      headers: { Accept: 'application/json', Referer: 'https://www.vietcombank.com.vn/vi-VN/KHCN/Cong-cu-Tien-ich/Ty-gia' }
    });
    if (res.ok) {
      const json = await res.json();
      const rows = Array.isArray(json?.Data) ? json.Data : [];
      const rates = {};
      for (const item of rows) {
        const code = String(item.currencyCode || '').trim().toUpperCase();
        if (['USD', 'CNY', 'EUR', 'GBP'].includes(code)) {
          const sell = parseBankNum(item.sell);
          if (isValidRate(code, sell)) {
            rates[code] = normalizeRateEntry(code, parseBankNum(item.cash), parseBankNum(item.transfer), sell);
          }
        }
      }
      if (rates.USD?.sell && rates.EUR?.sell) {
        return {
          bank: 'vietcombank',
          bankName: 'Vietcombank (VCB)',
          officialUrl: 'https://www.vietcombank.com.vn/vi-VN/KHCN/Cong-cu-Tien-ich/Ty-gia',
          sourceLabel: 'VCB Chính thức',
          updatedAt: json.UpdatedDate || new Date().toISOString(),
          updatedDisplay: formatClockFromIsoPrefix(json.UpdatedDate),
          rates
        };
      }
    }
  } catch (e) {}

  // 1b. API XML chính thức 24/7 của Vietcombank (phòng khi đầu ngày mới chưa có bản ghi ?date=today)
  const xmlRes = await fetchWithTimeout('https://portal.vietcombank.com.vn/Usercontrols/TVPortal.TyGia/pXML.aspx');
  if (!xmlRes.ok) throw new Error(`VCB XML HTTP ${xmlRes.status}`);
  const xml = await xmlRes.text();
  const dtMatch = xml.match(/<DateTime>([^<]+)<\/DateTime>/i);
  const rates = {};
  const tagRe = /<Exrate\s+[^>]*CurrencyCode="([^"]+)"[^>]*>/gi;
  let m;
  while ((m = tagRe.exec(xml)) !== null) {
    const tag = m[0];
    const code = m[1].trim().toUpperCase();
    if (!['USD', 'CNY', 'EUR', 'GBP'].includes(code)) continue;
    const buyM = tag.match(/Buy="([^"]+)"/i);
    const trM = tag.match(/Transfer="([^"]+)"/i);
    const sellM = tag.match(/Sell="([^"]+)"/i);
    const sell = parseBankNum(sellM ? sellM[1] : 0);
    if (isValidRate(code, sell)) {
      rates[code] = normalizeRateEntry(code, parseBankNum(buyM ? buyM[1] : 0), parseBankNum(trM ? trM[1] : 0), sell);
    }
  }
  if (!rates.USD?.sell) throw new Error('Không đọc được bảng tỷ giá Vietcombank');
  return {
    bank: 'vietcombank',
    bankName: 'Vietcombank (VCB)',
    officialUrl: 'https://www.vietcombank.com.vn/vi-VN/KHCN/Cong-cu-Tien-ich/Ty-gia',
    sourceLabel: 'VCB Chính thức',
    updatedAt: dtMatch ? dtMatch[1].trim() : new Date().toISOString(),
    updatedDisplay: formatClockFromIsoPrefix(dtMatch ? dtMatch[1].trim() : ''),
    rates
  };
}

// 2. TECHCOMBANK CHÍNH THỨC (API JSON gốc của trang techcombank.com/cong-cu-tien-ich/ty-gia)
async function fetchTechcombankOfficial() {
  const url = 'https://techcombank.com/content/techcombank/web/vn/vi/cong-cu-tien-ich/ty-gia/_jcr_content.exchange-rates.integration.json';
  const res = await fetchWithTimeout(url, {
    headers: { Accept: 'application/json', Referer: 'https://techcombank.com/cong-cu-tien-ich/ty-gia' }
  });
  if (!res.ok) throw new Error(`TCB API HTTP ${res.status}`);
  const json = await res.json();
  const rows = Array.isArray(json?.exchangeRate?.data) ? json.exchangeRate.data : [];

  const rates = {};
  let latestInputDate = '';

  for (const row of rows) {
    const code = String(row.sourceCurrency || row.label || '').trim().toUpperCase().split(/[\s(]/)[0];
    if (!['USD', 'CNY', 'EUR', 'GBP'].includes(code)) continue;

    const label = String(row.label || '').toUpperCase();
    // Với USD tại Techcombank: chỉ lấy mệnh giá chuẩn thương mại USD (50,100) có Mua CK & Bán CK
    if (code === 'USD' && !label.includes('50') && !label.includes('100') && !row.bidRateCK) {
      continue;
    }

    const cash = parseBankNum(row.bidRateTM);
    const transfer = parseBankNum(row.bidRateCK);
    const sell = parseBankNum(row.askRate || row.askRateTM);
    const sellCash = parseBankNum(row.askRateTM || row.askRate);
    if (!isValidRate(code, sell)) continue;

    if (!rates[code] || transfer > rates[code].transfer || (transfer === rates[code].transfer && sell >= rates[code].sell)) {
      rates[code] = normalizeRateEntry(code, cash, transfer, sell, { sellCash });
      if (row.inputDate) latestInputDate = row.inputDate;
    }
  }

  if (!rates.USD?.sell || !rates.EUR?.sell) {
    throw new Error('Không đọc được bảng tỷ giá Techcombank');
  }

  return {
    bank: 'techcombank',
    bankName: 'Techcombank (TCB)',
    officialUrl: 'https://techcombank.com/cong-cu-tien-ich/ty-gia',
    sourceLabel: 'TCB Chính thức',
    updatedAt: latestInputDate || new Date().toISOString(),
    updatedDisplay: formatClockFromIsoPrefix(latestInputDate),
    rates
  };
}

// 3. BIDV, VIETINBANK & AGRIBANK (VNAppMob Open API + WebGia trực tiếp từ Edge)
function parseHtmlRateTable(html) {
  const rates = {};
  const trMatches = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trMatches) {
    const cellMatches = tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || [];
    if (cellMatches.length < 3) continue;
    const cells = cellMatches.map(c =>
      c.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim()
    );
    const c0 = cells[0].toUpperCase();
    const head = (cells[0] + ' ' + (cells[1] || '')).toUpperCase();

    for (const code of ['USD', 'CNY', 'EUR', 'GBP']) {
      const matched =
        c0 === code ||
        c0.startsWith(code + ' ') ||
        c0.startsWith(code + '(') ||
        c0.startsWith(code + ',') ||
        (c0.length <= 16 && new RegExp(`\\b${code}\\b`).test(head) && !/USDT|USDC/.test(head));
      if (!matched) continue;

      const validNums = cells.map(parseBankNum).filter(n => isValidRate(code, n));
      if (validNums.length < 2) continue;

      let cash = 0, transfer = 0, sell = 0;
      if (validNums.length >= 4) {
        cash = validNums[0];
        transfer = validNums[1];
        sell = Math.max(validNums[2], validNums[3]);
      } else if (validNums.length === 3) {
        cash = validNums[0];
        transfer = validNums[1];
        sell = validNums[2];
      } else {
        cash = 0;
        transfer = Math.min(validNums[0], validNums[1]);
        sell = Math.max(validNums[0], validNums[1]);
      }

      if (!rates[code] || sell > rates[code].sell || (sell === rates[code].sell && transfer > rates[code].transfer)) {
        rates[code] = normalizeRateEntry(code, cash, transfer, sell);
      }
    }
  }
  return (rates.USD?.sell && rates.EUR?.sell) ? rates : null;
}

async function fetchFromVnAppMob(vapiCode) {
  const keyRes = await fetchWithTimeout('https://vapi.vnappmob.com/api/request_api_key?scope=exchange_rate', {}, 4500);
  if (!keyRes.ok) return null;
  const keyJson = await keyRes.json();
  const token = keyJson?.results;
  if (!token) return null;

  const res = await fetchWithTimeout(`https://vapi.vnappmob.com/api/v2/exchange_rate/${vapiCode}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }
  }, 5500);
  if (!res.ok) return null;
  const json = await res.json();
  const list = Array.isArray(json?.results) ? json.results : [];
  const rates = {};
  for (const row of list) {
    const rawCur = String(row.currency || '').trim().toUpperCase();
    for (const code of ['USD', 'CNY', 'EUR', 'GBP']) {
      if (rawCur === code || rawCur.startsWith(code + ' ') || rawCur.startsWith(code + '(')) {
        const sell = parseBankNum(row.sell);
        if (!isValidRate(code, sell)) continue;
        const cash = parseBankNum(row.buy_cash);
        const transfer = parseBankNum(row.buy_transfer ?? row.buy);
        if (!rates[code] || sell > rates[code].sell || (sell === rates[code].sell && transfer > rates[code].transfer)) {
          rates[code] = normalizeRateEntry(code, cash, transfer, sell);
        }
      }
    }
  }
  return (rates.USD?.sell && rates.EUR?.sell) ? rates : null;
}

async function fetchOtherBig4Bank(bankKey) {
  const meta = {
    bidv:       { bankName: 'BIDV',             slug: 'bidv',       vapi: 'bid', officialUrl: 'https://bidv.com.vn/vn/ty-gia-ngoai-te' },
    vietinbank: { bankName: 'VietinBank (CTG)', slug: 'vietinbank', vapi: 'ctg', officialUrl: 'https://www.vietinbank.vn/ca-nhan/ty-gia-khcn' },
    agribank:   { bankName: 'Agribank',         slug: 'agribank',   vapi: '',    officialUrl: 'https://www.agribank.com.vn/vn/ty-gia' }
  }[bankKey];

  let rates = null;
  if (meta.vapi) {
    try { rates = await fetchFromVnAppMob(meta.vapi); } catch (e) {}
  }
  if (!rates) {
    const res = await fetchWithTimeout(`https://webgia.com/ty-gia/${meta.slug}/`);
    if (res.ok) {
      const html = await res.text();
      rates = parseHtmlRateTable(html);
    }
  }
  if (!rates) throw new Error(`Không lấy được tỷ giá ${meta.bankName}`);

  // Bổ sung CNY tham chiếu VCB nếu ngân hàng (như Agribank Hội sở) không niêm yết CNY trực tuyến
  if (!rates.CNY || !isValidRate('CNY', rates.CNY.sell)) {
    try {
      const vcb = await fetchVietcombankOfficial();
      if (vcb?.rates?.CNY) {
        rates.CNY = { ...vcb.rates.CNY, refBank: 'VCB' };
      }
    } catch (e) {}
  }

  const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
  const hh = String(vnNow.getUTCHours()).padStart(2, '0');
  const mm = String(vnNow.getUTCMinutes()).padStart(2, '0');
  const dd = String(vnNow.getUTCDate()).padStart(2, '0');
  const mo = String(vnNow.getUTCMonth() + 1).padStart(2, '0');
  const yy = vnNow.getUTCFullYear();

  return {
    bank: bankKey,
    bankName: meta.bankName,
    officialUrl: meta.officialUrl,
    sourceLabel: `${meta.bankName.split(' ')[0]} Thực tế`,
    updatedAt: new Date().toISOString(),
    updatedDisplay: `${hh}:${mm} ${dd}/${mo}/${yy}`,
    rates
  };
}

async function handleBankRateRequest(bankKey) {
  if (bankKey === 'vietcombank' || bankKey === 'vcb') return fetchVietcombankOfficial();
  if (bankKey === 'techcombank' || bankKey === 'tcb') return fetchTechcombankOfficial();
  if (['bidv', 'vietinbank', 'agribank'].includes(bankKey)) return fetchOtherBig4Bank(bankKey);
  throw new Error('Ngân hàng không được hỗ trợ');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // CORS Preflight cho API
    if (url.pathname === '/api/ty-gia' && request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        }
      });
    }

    // API lấy tỷ giá thực tế trực tiếp từ máy chủ Cloudflare Edge
    if (url.pathname === '/api/ty-gia') {
      const bankParam = (url.searchParams.get('bank') || 'vietcombank').toLowerCase().trim();
      const corsHeaders = {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=180'
      };

      try {
        if (bankParam === 'all') {
          const keys = ['vietcombank', 'techcombank', 'bidv', 'vietinbank', 'agribank'];
          const settled = await Promise.allSettled(keys.map(k => handleBankRateRequest(k)));
          const results = {};
          settled.forEach((s, idx) => {
            if (s.status === 'fulfilled') results[keys[idx]] = s.value;
          });
          return new Response(JSON.stringify({ ok: true, date: getVietnamDateISO(), results }), {
            status: 200,
            headers: corsHeaders
          });
        }

        const payload = await handleBankRateRequest(bankParam);
        return new Response(JSON.stringify({ ok: true, date: getVietnamDateISO(), ...payload }), {
          status: 200,
          headers: corsHeaders
        });
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: err?.message || 'Lỗi lấy tỷ giá' }), {
          status: 502,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store'
          }
        });
      }
    }

    // Mọi đường dẫn khác phục vụ file web tĩnh của ứng dụng ERP
    return env.ASSETS.fetch(request);
  }
};
