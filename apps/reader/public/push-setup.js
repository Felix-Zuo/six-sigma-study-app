(() => {
  'use strict';
  window.addEventListener('hashchange', () => { if (location.hash) location.reload(); });
  const params = new URLSearchParams(location.hash.slice(1));
  const ticket = /^[A-Za-z0-9_-]{43}$/.test(params.get('ticket') || '') ? params.get('ticket') : null;
  const materialId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,179}$/.test(params.get('material') || '') ? params.get('material') : null;
  // Erase the one-use credential before any asynchronous work or navigation.
  history.replaceState(null, '', location.pathname);
  const status = document.getElementById('status'), error = document.getElementById('error');
  const subscribe = document.getElementById('subscribe'), unsubscribe = document.getElementById('unsubscribe');
  const test = document.getElementById('test'), complete = document.getElementById('complete-native');
  const receiptKey = 'fly-view:web-push-registration:v1';
  let registration, publicKey, receipt;
  const showError = reason => { error.hidden = false; error.textContent = reason instanceof Error ? reason.message : '通知设置暂未完成，请重试。'; };
  async function api(body) {
    const response = await fetch(body ? '/api/push' : '/api/push?action=key', { method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(20000), ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || '通知服务暂时不可用。');
    return result;
  }
  function bytes(value) { return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)), char => char.charCodeAt(0)); }
  const readReceipt = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(receiptKey) || 'null');
      return saved && /^[a-f0-9]{64}$/.test(saved.id) && /^[A-Za-z0-9_-]{43}$/.test(saved.revokeToken) ? saved : null;
    } catch {return null;}
  };
  function unchanged(a, b) { return (a?.id || '') === (b?.id || '') && (a?.revokeToken || '') === (b?.revokeToken || ''); }
  const assertCurrent = expected => { if (!unchanged(readReceipt(), expected)) throw new Error('另一个窗口已变更通知设置，请重新打开本页。'); };
  const locked = task => navigator.locks?.request ? navigator.locks.request('fly-view:browser-push-registration', task) : task();
  function usesKey(subscription, encoded) {
    const raw = subscription?.options?.applicationServerKey;
    if (!raw || !encoded) return false;
    const present = ArrayBuffer.isView(raw) ? new Uint8Array(raw.buffer,raw.byteOffset,raw.byteLength) : new Uint8Array(raw);
    const expected = bytes(encoded);
    return present.length === expected.length && present.every((v,i)=>v===expected[i]);
  }
  async function subscriptionId(subscription) {
    const endpoint = subscription?.endpoint || subscription?.toJSON?.()?.endpoint;
    if (!endpoint) return '';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
    return Array.from(new Uint8Array(digest), value=>value.toString(16).padStart(2,'0')).join('');
  }
  const requireCurrentKey = (subscription,key) => { if (!usesKey(subscription,key)) throw new Error('浏览器未能确认当前通知密钥，请从应用重新连接。'); };
  if (materialId) {
    document.getElementById('setup-view').hidden = true; document.getElementById('arrival-view').hidden = false;
    document.getElementById('open-native').href = `flyview://material?id=${encodeURIComponent(materialId)}`;
    document.getElementById('open-web').href = `/?pushMaterial=${encodeURIComponent(materialId)}`;
    status.textContent = '若网页尚未连接个人空间，请直接使用上方应用入口。';
    return;
  }
  async function initialize() {
    if (!isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('这个浏览器暂不支持云端通知。Android 请使用最新版 Chrome；iPhone/iPad 需先添加到主屏幕后打开。');
    receipt = readReceipt();
    const workers = navigator.serviceWorker;
    const previous = receipt ? await workers.getRegistration('/push.html') : null;
    if (previous?.active && receipt && await subscriptionId(await previous.pushManager.getSubscription()) === receipt.id) {
      registration = previous;
    } else {
      registration = await workers.register('/push-worker.js', {scope: '/push.html', updateViaCache: 'none'});
      const worker = registration.installing || registration.waiting || registration.active;
      if (!worker) throw new Error('通知组件尚未启动，请重新打开设置页。');
      if (worker.state !== 'activated') await new Promise((resolve, reject) => {
        const finish = error => {
          clearTimeout(timer);
          worker.removeEventListener('statechange', changed);
          if (error) reject(error); else resolve();
        };
        const changed = () => {
          if (worker.state === 'activated') finish();
          if (worker.state === 'redundant') finish(new Error('通知组件加载失败，请重新打开设置页。'));
        };
        const timer = setTimeout(() => finish(new Error('通知组件仍在准备，请稍后重新打开设置页。')), 30000);
        worker.addEventListener('statechange', changed);
        changed();
      });
    }
    const current = await registration.pushManager.getSubscription();
    if (Notification.permission === 'denied') throw new Error('浏览器通知目前被关闭。请在此网站的通知权限中改为允许，再重新打开。');
    if (!ticket && !receipt) { status.textContent = '请从 FLY view 的“云端内容通知”入口打开新设置链接。'; return; }
    publicKey = (await api()).publicKey;
    const confirmed = unchanged(receipt, readReceipt()) && receipt && usesKey(current, publicKey)
      && await subscriptionId(current) === receipt.id && (await api({action:'receipt', id:receipt.id, revokeToken:receipt.revokeToken})).registered === true;
    assertCurrent(receipt);
    test.hidden = !confirmed; unsubscribe.hidden = !confirmed;
    subscribe.disabled = !ticket;
    subscribe.textContent = confirmed ? '重新确认这个浏览器' : current ? '重新连接云端通知' : '允许云端通知';
    status.textContent = confirmed ? '这个浏览器已登记云端通知。'
      : current && ticket ? '原登记需要更新。点“重新连接云端通知”后会为这个浏览器重新登记。'
      : ticket ? '点上方按钮完成授权。设置链接仅在几分钟内有效。' : '当前登记尚未确认，请从应用打开新的通知设置链接。';
  }
  subscribe.addEventListener('click', async () => {
    subscribe.disabled = true; error.hidden = true;
    complete.hidden = true; document.getElementById('complete-help').hidden = true;
    unsubscribe.hidden = true; test.hidden = true;
    const expected = receipt;
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('未获得通知权限，尚未登记云端通知。');
      await locked(async () => {
        assertCurrent(expected);
        // Check the one-use ticket while the prior subscription is still intact.
        const intent = await api({action:'inspect-ticket',ticket});
        publicKey = intent.publicKey;
        let subscription = await registration.pushManager.getSubscription();
        if (subscription && !subscription.options) throw new Error('此浏览器无法检查现有通知密钥，请升级浏览器后重新连接。');
        if (subscription && !usesKey(subscription,publicKey)) {
          if (intent.used) throw new Error('设置链接已使用，请回应用打开新链接。');
          const prior = await subscriptionId(subscription);
          if (registration.scope && new URL(registration.scope).pathname !== '/push.html' && prior !== expected?.id) {
            throw new Error('无法确认旧订阅属于此应用，请重新打开设置链接。');
          }
          assertCurrent(expected);
          if (!prior || await subscriptionId(await registration.pushManager.getSubscription()) !== prior) throw new Error('另一个窗口已更换通知订阅，请刷新后重试。');
          assertCurrent(expected);
          if (!await subscription.unsubscribe()) throw new Error('旧通知连接尚未关闭，请重试。');
          subscription = await registration.pushManager.getSubscription();
        }
        assertCurrent(expected);
        subscription ||= await registration.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:bytes(publicKey)});
        requireCurrentKey(subscription, publicKey);
        const id = await subscriptionId(subscription);
        const result = await api({action:'subscribe',ticket,applicationServerKey:publicKey,subscription:subscription.toJSON()});
        if (result.subscribed !== true || result.id !== id || !/^[A-Za-z0-9_-]{43}$/.test(result.revokeToken || '') || result.publicKey !== publicKey) {
          throw new Error('服务端登记与此订阅不一致，请从应用重新确认。');
        }
        assertCurrent(expected);
        const current = await registration.pushManager.getSubscription();
        requireCurrentKey(current,publicKey);
        if (await subscriptionId(current) !== id) throw new Error('另一个窗口已更换通知订阅，请刷新后重试。');
        assertCurrent(expected);
        const saved = {id, revokeToken:result.revokeToken};
        try { localStorage.setItem(receiptKey, JSON.stringify(saved)); } catch { throw new Error('通知已登记，但浏览器无法保存关闭凭证。请使用网站通知权限管理，或重新登记后再关闭。'); }
        receipt = saved;
        unsubscribe.hidden = false; subscribe.textContent = '已开启云端通知'; test.hidden = false;
        if (/^flyview:\/\/push-ready\?ticket=[A-Za-z0-9_-]{43}$/.test(result.completionUrl || '')) {
          complete.href = result.completionUrl; complete.hidden = false; document.getElementById('complete-help').hidden = false;
        }
        status.textContent = '登记成功。现在可以关闭页面；新内容到达时会收到通用提醒。点通知后可用 FLY view 打开。';
      });
    } catch (reason) { showError(reason); subscribe.disabled = !ticket; test.hidden = true; unsubscribe.hidden = true; }
  });
  test.addEventListener('click', async () => {
    test.disabled = true; error.hidden = true;
    try { assertCurrent(receipt); await api({ action:'test', id:receipt.id, revokeToken:receipt.revokeToken }); status.textContent = '测试消息已交给通知服务。请查看系统通知栏；这不等于设备已经收到。'; }
    catch (reason) { showError(reason); }
    finally { test.disabled = false; }
  });
  unsubscribe.addEventListener('click', async () => {
    unsubscribe.disabled = true; error.hidden = true;
    const expected = receipt;
    try {
      await locked(async () => {
        assertCurrent(expected);
        if (!expected) throw new Error('请从应用重新确认当前登记。');
        const before = await registration.pushManager.getSubscription();
        if (before && await subscriptionId(before) !== expected.id) throw new Error('此窗口显示的是旧登记，请重新打开。');
        await api({action:'unsubscribe',id:expected.id,revokeToken:expected.revokeToken});
        assertCurrent(expected);
        const current = await registration.pushManager.getSubscription();
        if (current && await subscriptionId(current) === expected.id && unchanged(readReceipt(),expected)) await current.unsubscribe();
        assertCurrent(expected);
        localStorage.removeItem(receiptKey); receipt = null;
        unsubscribe.hidden = true; subscribe.disabled = true; test.hidden = true; complete.hidden = true; document.getElementById('complete-help').hidden = true;
        status.textContent = '这个浏览器的云端通知已关闭。如需开启，请回应用打开新的设置链接。';
      });
    } catch (reason) { showError(reason); }
    finally { unsubscribe.disabled = false; }
  });
  window.addEventListener('storage', event => {
    if ((event.key === receiptKey || event.key === null) && !unchanged(receipt,readReceipt())) {
      subscribe.disabled = true; unsubscribe.hidden = true; test.hidden = true; complete.hidden = true; document.getElementById('complete-help').hidden = true;
      status.textContent = '另一个窗口已变更通知登记。请从应用重新打开此页查看。';
    }
  });
  void initialize().catch(showError);
})();
