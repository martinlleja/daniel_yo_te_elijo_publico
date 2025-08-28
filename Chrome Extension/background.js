const DEFAULT_CHAT_BASE_URL = "https://agente-feedback-frontend.onrender.com/";

async function setDynamicIcon() {
  try {
    const fonts = {
      16: 'bold 10px system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      32: 'bold 20px system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      48: 'bold 30px system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      128: 'bold 78px system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    };
    const sizes = [16, 32, 48, 128];
    const imageData = {};
    for (const s of sizes) {
      const c = new OffscreenCanvas(s, s);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#4285F4';
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, s / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = fonts[s];
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // pequeño ajuste vertical para centrado perceptivo
      ctx.fillText('D', s / 2, s / 2 + (s >= 32 ? 1 : 0));
      imageData[s] = ctx.getImageData(0, 0, s, s);
    }
    await chrome.action.setIcon({ imageData });
  } catch (e) {
    // ignore icon errors
  }
}

async function resetActionPopup() {
  try {
    await chrome.action.setPopup({ popup: '' });
  } catch (e) {
    // ignore
  }
}

/**
 * Obtiene el email del perfil de Chrome (Google Workspace) si está disponible.
 * Fallback: lee desde almacenamiento de opciones (agentEmailFallback).
 */
async function getAgentEmail() {
  const { agentEmailFallback } = await chrome.storage.sync.get({ agentEmailFallback: "" });
  return agentEmailFallback || null;
}

/**
 * Extrae client_id desde la URL de la pestaña. Regla: si la URL es de billing.dentalink.cl
 * y el hash contiene "/customer/{N}", retorna "500" + N.
 */
function extractClientIdFromUrl(tabUrlString) {
  try {
    const url = new URL(tabUrlString);
    const isDentalinkBilling = /(^|\.)billing\.dentalink\.cl$/i.test(url.hostname);
    if (isDentalinkBilling) {
      // Soportar hash y pathname: '#/customer/1147', '#/customers/1147', '/#/customer/1147', '/customer/1147'
      const candidate = `${url.pathname || ''}${url.hash || ''}`;
      const match = candidate.match(/\/(customer|customers)\/(\d+)/i);
      if (match && match[2]) return `500${match[2]}`;
    }
  } catch (e) {
    // ignorar
  }
  return null;
}

/**
 * Solicita al usuario el ID de cliente base (numérico) y aplica la regla 500+N.
 * Retorna null si el usuario cancela.
 */
async function promptClientIdWithRule(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const raw = window.prompt("Ingresa el Customer ID numérico (por ejemplo 1147)");
      if (!raw) return null;
      const digits = String(raw).match(/\d+/)?.[0];
      if (!digits) return null;
      return `500${digits}`;
    },
  });
  return result || null;
}

// --- Offscreen clipboard helpers ---

async function ensureOffscreenDocument() {
  const hasOffscreen = !!chrome.offscreen?.createDocument;
  if (!hasOffscreen) return false;
  try {
    const existing = await chrome.offscreen.hasDocument?.();
    if (!existing) {
      await chrome.offscreen.createDocument({
        url: chrome.runtime.getURL('offscreen.html'),
        reasons: [chrome.offscreen.Reason.CLIPBOARD],
        justification: 'Copiar texto al portapapeles desde background en MV3',
      });
    }
    return true;
  } catch (e) {
    return false;
  }
}

async function copyTextToClipboardOffscreen(text) {
  const ok = await ensureOffscreenDocument();
  if (!ok) throw new Error('offscreen_unavailable');
  return await chrome.runtime.sendMessage({ type: 'OFFSCREEN_COPY', payload: { text } });
}

function buildChatUrl(clientId, agentEmail, chatBaseUrl) {
  const base = chatBaseUrl || DEFAULT_CHAT_BASE_URL;
  const urlObj = new URL(base);
  urlObj.searchParams.set("client_id", String(clientId));
  urlObj.searchParams.set("agent_id", String(agentEmail));
  return urlObj.toString();
}

async function setBadge(text, color = "#40C057", clearAfterMs = 1500) {
  try {
    await chrome.action.setBadgeText({ text });
    await chrome.action.setBadgeBackgroundColor({ color });
    if (clearAfterMs > 0) {
      setTimeout(() => {
        chrome.action.setBadgeText({ text: "" });
      }, clearAfterMs);
    }
  } catch (e) {
    // ignorar
  }
}

async function incrementUsage(agentEmail) {
  const key = `usageCount__${agentEmail || "unknown"}`;
  const data = await chrome.storage.local.get({ [key]: 0 });
  const newValue = (data[key] || 0) + 1;
  await chrome.storage.local.set({ [key]: newValue });
  return newValue;
}

async function sendTelemetryIfEnabled({ agentEmail, clientId, pageUrl, chatUrl }) {
  const { telemetryEnabled, telemetryEndpoint } = await chrome.storage.sync.get({
    telemetryEnabled: false,
    telemetryEndpoint: "",
  });
  if (!telemetryEnabled || !telemetryEndpoint) return;
  try {
    await fetch(telemetryEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ts: Date.now(),
        agent_id: agentEmail || null,
        client_id: clientId || null,
        page_url: pageUrl || null,
        chat_url: chatUrl || null,
        event: "copy_chat_link",
        source: "chrome_extension_mv3",
      }),
      // No esperamos respuesta; fire-and-forget
    });
  } catch (e) {
    // ignorar errores de red
  }
}

async function handleCopyFlow(tab) {
  await resetActionPopup();
  const tabUrl = tab.url || "";
  const agentEmail = await getAgentEmail();
  const chatBaseUrl = DEFAULT_CHAT_BASE_URL;

  // Onboarding: si no hay email guardado, abrir Opciones
  if (!agentEmail) {
    await chrome.runtime.openOptionsPage();
    await setBadge("ERR", "#FA5252");
    console.warn("Configura tu email en Opciones para continuar.");
    return;
  }

  let clientId = extractClientIdFromUrl(tabUrl);
  // Si no pudimos detectar el ID, abrimos el popup anclado al icono
  if (!clientId) {
    await chrome.action.setPopup({ popup: 'popup.html' });
    await chrome.action.openPopup();
    await setBadge("ERR", "#FA5252");
    return;
  }

  // ya tenemos clientId y agentEmail => construir y copiar

  const chatUrl = buildChatUrl(clientId, agentEmail, chatBaseUrl);
  let copyResult;
  try {
    copyResult = await copyTextToClipboardOffscreen(chatUrl);
  } catch (e) {
    // Fallback: inyectar sólo si no es página restringida
    const isRestricted = /^(chrome|chrome-extension|edge):\/\//i.test(tabUrl);
    if (!isRestricted) {
      copyResult = await (async () => {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: async (content) => {
            try {
              await navigator.clipboard.writeText(content);
              return { ok: true, method: 'clipboard-fallback' };
            } catch (e1) {
              try {
                const ta = document.createElement('textarea');
                ta.value = content;
                document.body.appendChild(ta);
                ta.select();
                const ok = document.execCommand('copy');
                document.body.removeChild(ta);
                if (!ok) throw new Error('execCommand copy failed');
                return { ok: true, method: 'execCommand-fallback' };
              } catch (e2) {
                return { ok: false, error: e2?.message || String(e2) };
              }
            }
          },
          args: [chatUrl],
        });
        return result;
      })();
    } else {
      copyResult = { ok: false, error: 'restricted_url' };
    }
  }
  if (copyResult && copyResult.ok) {
    await setBadge("OK");
    const count = await incrementUsage(agentEmail);
    await sendTelemetryIfEnabled({ agentEmail, clientId, pageUrl: tabUrl, chatUrl });
    console.log(`Copiado: ${chatUrl} | método: ${copyResult.method} | usos: ${count}`);
    await resetActionPopup();
  } else {
    await setBadge("ERR", "#FA5252");
    console.warn("Fallo al copiar al portapapeles", copyResult);
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  try {
    const tabUrl = tab.url || '';
    const isRestricted = /^(chrome|chrome-extension|edge):\/\//i.test(tabUrl);
    // En páginas restringidas, igual intentamos flujo (onboarding abre opciones; si falta ID, abrimos popup propio)
    await handleCopyFlow(tab);
  } catch (e) {
    await setBadge("ERR", "#FA5252");
    console.error(e);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "copy_chat_link") return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) await handleCopyFlow(tab);
  } catch (e) {
    await setBadge("ERR", "#FA5252");
    console.error(e);
  }
});

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await chrome.contextMenus.create({
      id: "copy_chat_link_ctx",
      title: "Copiar link - Daniel, yo te elijo",
      contexts: ["all"],
    });
  } catch (e) {
    // puede fallar en reinstalación; ignorar
  }

  // Inicializa valores por defecto si no existen
  const defaults = await chrome.storage.sync.get({
    chatBaseUrl: DEFAULT_CHAT_BASE_URL,
    telemetryEnabled: false,
    telemetryEndpoint: "",
    agentEmailFallback: "",
  });
  await chrome.storage.sync.set(defaults);
  await setDynamicIcon();
  await resetActionPopup();
});

chrome.runtime.onStartup.addListener(async () => {
  await setDynamicIcon();
  await resetActionPopup();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'RESET_POPUP') {
    resetActionPopup().then(() => sendResponse({ ok: true }));
    return true; // async
  }
  return false;
});

// Limpia cualquier popup residual al cambiar de pestaña o tras cargar
chrome.tabs.onActivated.addListener(async () => {
  await resetActionPopup();
});

chrome.tabs.onUpdated.addListener(async (_tabId, changeInfo, _tab) => {
  if (changeInfo.status === 'complete') {
    await resetActionPopup();
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "copy_chat_link_ctx" || !tab) return;
  try {
    await handleCopyFlow(tab);
  } catch (e) {
    await setBadge("ERR", "#FA5252");
    console.error(e);
  }
});


