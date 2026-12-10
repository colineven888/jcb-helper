// ==UserScript==
// @name         JCB 悠遊自動加值 - 卡號與PID自動帶入助手
// @namespace    local.jcb.easycard.autofill
// @version      1.1.0
// @description  接收自建 JCB 管理頁的 # Hash 參數，自動區分「查詢頁」與「登錄頁」，精準帶入卡號與 16 碼悠遊卡 PID
// @match        https://ezweb.easycard.com.tw/Event01/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const SESSION_KEY = 'JCB_AUTOFILL_PAYLOAD_V1';

  // 若未來官方網頁大幅改版，可點懸浮條「查欄位」取得 name/id 並填在這裡覆寫
  const CUSTOM_SELECTORS = {
    first6: '',
    last4: '',
    pidFull: '',
    pidParts: []
  };

  function readPayload() {
    const rawHash = window.location.hash.replace(/^#/, '');
    if (rawHash) {
      const p = new URLSearchParams(rawHash);
      const f6 = (p.get('f6') || '').replace(/\D/g, '');
      const l4 = (p.get('l4') || '').replace(/\D/g, '');
      const pid = (p.get('pid') || '').replace(/\D/g, '');
      if (f6 || l4 || pid) {
        const data = {
          f6,
          l4,
          pid,
          name: p.get('name') || `末四碼 ${l4}`,
          cid: p.get('cid') || '',
          ym: p.get('ym') || '',
          ret: p.get('ret') || ''
        };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
        history.replaceState(null, '', window.location.pathname + window.location.search);
        return data;
      }
    }
    try {
      const saved = sessionStorage.getItem(SESSION_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  }

  function setInputValue(el, val) {
    if (!el || !val) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, val);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  function isVisibleTextInput(el) {
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (!['text', 'tel', 'number', 'search'].includes(type)) return false;
    if (el.disabled || el.readOnly) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const hint = `${el.name || ''} ${el.id || ''} ${el.placeholder || ''}`.toLowerCase();
    if (/captcha|verify|vcode|checkcode|rand|authcode|驗證/.test(hint)) return false;
    return true;
  }

  function fillPid4(targets, pid) {
    if (!pid || pid.length !== 16 || targets.length < 4) return 0;
    let count = 0;
    for (let i = 0; i < 4; i++) {
      if (setInputValue(targets[i], pid.slice(i * 4, i * 4 + 4))) count++;
    }
    return count;
  }

  function fillForm(data) {
    let filledCount = 0;

    // 優先套用自訂選擇器
    if (CUSTOM_SELECTORS.first6 && setInputValue(document.querySelector(CUSTOM_SELECTORS.first6), data.f6)) filledCount++;
    if (CUSTOM_SELECTORS.last4 && setInputValue(document.querySelector(CUSTOM_SELECTORS.last4), data.l4)) filledCount++;
    if (CUSTOM_SELECTORS.pidFull && setInputValue(document.querySelector(CUSTOM_SELECTORS.pidFull), data.pid)) {
      filledCount++;
    } else if (CUSTOM_SELECTORS.pidParts.length === 4) {
      const els = CUSTOM_SELECTORS.pidParts.map(sel => document.querySelector(sel));
      filledCount += fillPid4(els, data.pid);
    }
    if (filledCount > 0) return filledCount;

    const inputs = Array.from(document.querySelectorAll('input')).filter(isVisibleTextInput);
    if (inputs.length === 0) return 0;

    // 規則 1：查詢紀錄頁（只需填 16 碼悠遊卡卡號，不需信用卡號）
    const isRecordPage = /JCBLoginRecord/i.test(window.location.pathname) ||
      /查詢.*登錄紀錄/.test(document.body.innerText || '');

    if (isRecordPage || (inputs.length === 4 && !inputs.some(el => el.maxLength === 6))) {
      const len4 = inputs.filter(el => el.maxLength === 4);
      if (len4.length === 4) return fillPid4(len4, data.pid);
      if (inputs.length === 4) return fillPid4(inputs, data.pid);
      if (inputs.length === 1 && data.pid.length === 16) {
        return setInputValue(inputs[0], data.pid) ? 1 : 0;
      }
    }

    // 規則 2：登錄表單頁（信用卡前6 + 末4 + 悠遊卡16碼）
    const used = new Set();

    // A. 尋找前 6 碼欄位（嚴格排除 maxLength === 4，避免誤填進悠遊卡格）
    const f6El = inputs.find(el => el.maxLength === 6) ||
      inputs.find(el => el.maxLength !== 4 && /credit.*1|first6|bin/i.test(`${el.name} ${el.id}`) && !/easy|pid/i.test(`${el.name} ${el.id}`));
    if (f6El && data.f6.length === 6) {
      if (setInputValue(f6El, data.f6)) { used.add(f6El); filledCount++; }
    } else if (inputs.length >= 7 && inputs[0].maxLength === 4 && inputs[1].maxLength === 2 && data.f6.length === 6) {
      if (setInputValue(inputs[0], data.f6.slice(0, 4))) { used.add(inputs[0]); filledCount++; }
      if (setInputValue(inputs[1], data.f6.slice(4, 6))) { used.add(inputs[1]); filledCount++; }
    }

    // B. 尋找單一 16 碼悠遊卡 PID 欄位
    const pidFullEl = inputs.find(el => !used.has(el) && el.maxLength === 16) ||
      inputs.find(el => !used.has(el) && /easy|pid/i.test(`${el.name} ${el.id}`) && (el.maxLength >= 16 || el.maxLength === -1));
    if (pidFullEl && data.pid.length === 16) {
      if (setInputValue(pidFullEl, data.pid)) { used.add(pidFullEl); filledCount++; }
    }

    // C. 處理長度為 4 的欄位
    const len4Inputs = inputs.filter(el => !used.has(el) && el.maxLength === 4);

    if (pidFullEl) {
      const l4El = len4Inputs[0] || inputs.find(el => !used.has(el) && /credit.*4|last4|end4/i.test(`${el.name} ${el.id}`));
      if (l4El && data.l4.length === 4) {
        if (setInputValue(l4El, data.l4)) { used.add(l4El); filledCount++; }
      }
    } else if (len4Inputs.length >= 5) {
      if (setInputValue(len4Inputs[0], data.l4)) { used.add(len4Inputs[0]); filledCount++; }
      filledCount += fillPid4(len4Inputs.slice(1, 5), data.pid);
    } else if (len4Inputs.length === 4) {
      filledCount += fillPid4(len4Inputs, data.pid);
    } else if (len4Inputs.length === 1 && data.l4.length === 4) {
      if (setInputValue(len4Inputs[0], data.l4)) { used.add(len4Inputs[0]); filledCount++; }
    }

    // D. 備援：若網頁未設 maxlength 屬性且剛好有 6 個可見欄位（前6 + 末4 + 4格PID）
    if (filledCount === 0 && inputs.length === 6) {
      if (setInputValue(inputs[0], data.f6)) filledCount++;
      if (setInputValue(inputs[1], data.l4)) filledCount++;
      filledCount += fillPid4(inputs.slice(2, 6), data.pid);
    }

    return filledCount;
  }

  function inspectInputs() {
    const list = Array.from(document.querySelectorAll('input'))
      .filter(el => (el.getAttribute('type') || 'text').toLowerCase() !== 'hidden')
      .map((el, i) => `${i + 1}. name="${el.name || ''}" id="${el.id || ''}" maxlength="${el.maxLength}"`);
    alert(list.length ? `本頁偵測到的輸入框：\n\n${list.join('\n')}` : '本頁未偵測到可見的 input 欄位');
  }

  function renderFloatingBar(data, initialFilled) {
    const old = document.getElementById('jcb-helper-bar');
    if (old) old.remove();

    const bar = document.createElement('div');
    bar.id = 'jcb-helper-bar';
    Object.assign(bar.style, {
      position: 'fixed',
      left: '10px',
      right: '10px',
      bottom: '10px',
      zIndex: '999999',
      background: 'rgba(15, 23, 42, 0.95)',
      color: '#f8fafc',
      border: '1px solid #334155',
      borderRadius: '14px',
      padding: '10px 12px',
      boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Noto Sans TC", sans-serif',
      fontSize: '13px'
    });

    const statusText = initialFilled > 0
      ? `✅ 已自動填入 ${initialFilled} 格（請勾選「我不是機器人」後送出）`
      : '⚠️ 本頁未自動命中欄位（可點下方重填或複製）';

    bar.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;">
        <strong style="font-size:13px;color:#93c5fd;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
          JCB 助手：${data.name}
        </strong>
        <button id="jcb-hb-close" style="background:#334155;color:#cbd5e1;border:none;border-radius:6px;padding:2px 8px;font-size:12px;">✕</button>
      </div>
      <div id="jcb-hb-status" style="font-size:12px;color:#cbd5e1;margin-bottom:8px;">${statusText}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button id="jcb-hb-refill" style="background:#3b82f6;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-weight:600;font-size:12px;">⚡ 重填</button>
        <button id="jcb-hb-c6" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:8px;padding:6px 9px;font-size:12px;">複製前6</button>
        <button id="jcb-hb-c4" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:8px;padding:6px 9px;font-size:12px;">複製末4</button>
        <button id="jcb-hb-cpid" style="background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:8px;padding:6px 9px;font-size:12px;">複製PID</button>
        <button id="jcb-hb-inspect" style="background:#1e293b;color:#fde68a;border:1px solid #475569;border-radius:8px;padding:6px 9px;font-size:12px;">🔍 查欄位</button>
        ${data.ret ? '<button id="jcb-hb-done" style="background:#10b981;color:#052e16;border:none;border-radius:8px;padding:6px 10px;font-weight:700;font-size:12px;">✅ 完成並回管理頁打勾</button>' : ''}
      </div>
    `;

    document.body.appendChild(bar);

    const setStatus = msg => {
      const s = document.getElementById('jcb-hb-status');
      if (s) s.textContent = msg;
    };

    const copyFallback = (val, label) => {
      navigator.clipboard.writeText(val).then(
        () => setStatus(`📋 已複製 ${label}：${val}`),
        () => setStatus(`複製失敗，請手動輸入：${val}`)
      );
    };

    document.getElementById('jcb-hb-refill').onclick = () => {
      const n = fillForm(data);
      setStatus(n > 0 ? `✅ 重新填入完成（共 ${n} 格）` : '⚠️ 仍找不到輸入框，請點「🔍 查欄位」確認名稱');
    };
    document.getElementById('jcb-hb-c6').onclick = () => copyFallback(data.f6, '前6碼');
    document.getElementById('jcb-hb-c4').onclick = () => copyFallback(data.l4, '末4碼');
    document.getElementById('jcb-hb-cpid').onclick = () => copyFallback(data.pid, '16碼PID');
    document.getElementById('jcb-hb-inspect').onclick = inspectInputs;
    document.getElementById('jcb-hb-close').onclick = () => {
      sessionStorage.removeItem(SESSION_KEY);
      bar.remove();
    };

    const doneBtn = document.getElementById('jcb-hb-done');
    if (doneBtn) {
      doneBtn.onclick = () => {
        sessionStorage.removeItem(SESSION_KEY);
        const retParams = new URLSearchParams({
          mark_done: '1',
          cid: data.cid,
          ym: data.ym
        });
        window.location.href = `${data.ret}#${retParams.toString()}`;
      };
    }
  }

  const payload = readPayload();
  if (!payload) return;

  let attempts = 0;
  let filled = fillForm(payload);
  renderFloatingBar(payload, filled);

  if (filled === 0) {
    const timer = setInterval(() => {
      attempts++;
      const n = fillForm(payload);
      if (n > 0) {
        clearInterval(timer);
        renderFloatingBar(payload, n);
      } else if (attempts >= 10) {
        clearInterval(timer);
      }
    }, 500);
  }
})();
