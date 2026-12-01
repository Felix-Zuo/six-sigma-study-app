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
  if (materialId) {
    document.getElementById('setup-view').hidden = true; document.getElementById('arrival-view').hidden = false;
    document.getElementById('open-native').href = `flyview://material?id=${encodeURIComponent(materialId)}`;
    document.getElementById('open-web').href = `/?pushMaterial=${encodeURIComponent(materialId)}`;
    status.textContent = '若网页尚未连接个人空间，请直接使用上方应用入口。';
    return;
  }
  async function initialize() {
    if (!isSecureContext || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('这个浏览器暂不支持云端通知。Android 请使用最新版 Chrome；iPhone/iPad 需先添加到主屏幕后打开。');
    try { receipt = JSON.parse(localStorage.getItem(receiptKey) || 'null'); } catch { receipt = null; }
    const workers = navigator.serviceWorker;
    const previous = receipt ? await workers.getRegistration('/push.html') : null;
    if (previous?.active && await previous.pushManager.getSubscription()) {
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
    unsubscribe.hidden = !receipt;
    test.hidden = !(receipt && current);
    if (Notification.permission === 'denied') throw new Error('浏览器通知目前被关闭。请在此网站的通知权限中改为允许，再重新打开。');
    if (!ticket) {
      status.textContent = receipt && current ? '这个浏览器已登记云端通知。' : '请从 FLY view 的“云端内容通知”入口打开新设置链接。';
      return;
    }
    publicKey = (await api()).publicKey;
    subscribe.disabled = false; subscribe.textContent = current && receipt ? '重新确认这个浏览器' : '允许云端通知';
    status.textContent = current && receipt ? '这个浏览器已登记。你可以重新确认或关闭通知。' : '点上方按钮完成授权。设置链接仅在几分钟内有效。';
  }
  subscribe.addEventListener('click', async () => {
    subscribe.disabled = true; error.hidden = true;
    try {
      // This is intentionally invoked directly from the user's click.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('未获得通知权限，尚未登记云端通知。');
      const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
      const result = await api({ action: 'subscribe', ticket, subscription: subscription.toJSON() });
      receipt = { id: result.id, revokeToken: result.revokeToken };
      try { localStorage.setItem(receiptKey, JSON.stringify(receipt)); } catch { throw new Error('通知已登记，但浏览器无法保存关闭凭证。请使用网站通知权限管理，或重新登记后再关闭。'); }
      unsubscribe.hidden = false; subscribe.textContent = '已开启云端通知';
      test.hidden = false;
      if (/^flyview:\/\/push-ready\?ticket=[A-Za-z0-9_-]{43}$/.test(result.completionUrl || '')) {
        complete.href = result.completionUrl; complete.hidden = false; document.getElementById('complete-help').hidden = false;
      }
      status.textContent = '登记成功。现在可以关闭页面；新内容到达时会收到通用提醒。点通知后可用 FLY view 打开。';
    } catch (reason) { showError(reason); subscribe.disabled = false; }
  });
  test.addEventListener('click', async () => {
    test.disabled = true; error.hidden = true;
    try { await api({ action: 'test', ...receipt }); status.textContent = '测试消息已交给通知服务。请查看系统通知栏；这不等于设备已经收到。'; }
    catch (reason) { showError(reason); }
    finally { test.disabled = false; }
  });
  unsubscribe.addEventListener('click', async () => {
    unsubscribe.disabled = true; error.hidden = true;
    try {
      await api({ action: 'unsubscribe', ...receipt });
      const subscription = await registration.pushManager.getSubscription();
      await subscription?.unsubscribe();
      localStorage.removeItem(receiptKey); receipt = null;
      unsubscribe.hidden = true; subscribe.disabled = true; test.hidden = true; complete.hidden = true; document.getElementById('complete-help').hidden = true;
      status.textContent = '这个浏览器的云端通知已关闭。如需开启，请回应用打开新的设置链接。';
    } catch (reason) { showError(reason); }
    finally { unsubscribe.disabled = false; }
  });
  void initialize().catch(showError);
})();
