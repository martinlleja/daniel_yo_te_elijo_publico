async function getAgentEmail() {
  const { agentEmailFallback } = await chrome.storage.sync.get({ agentEmailFallback: '' });
  return agentEmailFallback || '';
}

function buildChatUrl(clientId, agentEmail) {
  const u = new URL('https://agente-feedback-frontend.onrender.com/');
  u.searchParams.set('client_id', String(clientId));
  u.searchParams.set('agent_id', String(agentEmail));
  return u.toString();
}

function setStatus(text, ok = true) {
  const el = document.getElementById('status');
  el.textContent = text;
  el.className = ok ? 'ok' : 'err';
  setTimeout(() => (el.textContent = ''), 1800);
}

async function copyViaBackground(content) {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'OFFSCREEN_COPY', payload: { text: content } });
    if (res && res.ok) return res;
  } catch (e) {
    // ignore
  }
  // fallback: try clipboard API in popup context
  try {
    await navigator.clipboard.writeText(content);
    return { ok: true, method: 'popup-clipboard' };
  } catch (e1) {
    try {
      const ta = document.createElement('textarea');
      ta.value = content;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (!ok) throw new Error('execCommand copy failed');
      return { ok: true, method: 'popup-execCommand' };
    } catch (e2) {
      return { ok: false, error: e2?.message || String(e2) };
    }
  }
}

async function init() {
  const agent = await getAgentEmail();
  const input = document.getElementById('customerId');

  // Prellenar client_id desde la URL activa si se puede
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url || '';
    const candidate = url ? (new URL(url).pathname + (new URL(url).hash || '')) : '';
    const m = candidate.match(/\/(customer|customers)\/(\d+)/i);
    if (m && m[2]) {
      input.value = `500${m[2]}`;
    }
  } catch {}

  document.getElementById('copyBtn').addEventListener('click', async () => {
    const clientId = (input.value.match(/\d+/) || [''])[0];
    if (!clientId) { setStatus('Ingresa el client_id', false); return; }
    if (!agent) { setStatus('Configura tu email en Opciones', false); return; }
    const url = buildChatUrl(clientId, agent);
    const res = await copyViaBackground(url);
    if (res && res.ok) {
      setStatus('Copiado');
      try { chrome.runtime.sendMessage({ type: 'RESET_POPUP' }); } catch {}
      try {
        // Telemetría desde popup si está habilitada
        const { telemetryEnabled, telemetryEndpoint } = await chrome.storage.sync.get({ telemetryEnabled: false, telemetryEndpoint: '' });
        if (telemetryEnabled && telemetryEndpoint) {
          fetch(telemetryEndpoint, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ts: Date.now(), agent_id: agent, client_id: clientId, chat_url: url, event: 'copy_chat_link_popup', source: 'chrome_extension_mv3' })
          }).catch(() => {});
        }
      } catch {}
      window.close();
    } else {
      setStatus('Error al copiar', false);
    }
  });
}

init();


