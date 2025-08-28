const DEFAULTS = {
  telemetryEnabled: false,
  telemetryEndpoint: "",
  agentEmailFallback: "",
};

async function load() {
  const data = await chrome.storage.sync.get(DEFAULTS);
  document.getElementById("telemetryEnabled").checked = Boolean(data.telemetryEnabled);
  document.getElementById("telemetryEndpoint").value = data.telemetryEndpoint || "";
  document.getElementById("agentEmailFallback").value = data.agentEmailFallback || "";
}

async function save() {
  const telemetryEnabled = document.getElementById("telemetryEnabled").checked;
  const telemetryEndpoint = document.getElementById("telemetryEndpoint").value.trim();
  const agentEmailFallback = document.getElementById("agentEmailFallback").value.trim();

  try {
    if (telemetryEndpoint) new URL(telemetryEndpoint);
  } catch (e) {
    setStatus("URL inválida", false);
    return;
  }

  if (!agentEmailFallback) {
    setStatus("El email del agente es obligatorio", false);
    return;
  }

  await chrome.storage.sync.set({
    telemetryEnabled,
    telemetryEndpoint,
    agentEmailFallback,
  });
  setStatus("Guardado");
}

async function resetToDefaults() {
  await chrome.storage.sync.set(DEFAULTS);
  await load();
  setStatus("Restablecido a valores por defecto");
}

function setStatus(text, ok = true) {
  const el = document.getElementById("status");
  el.textContent = text;
  el.style.color = ok ? "#2f9e44" : "#fa5252";
  setTimeout(() => (el.textContent = ""), 2000);
}

document.getElementById("saveBtn").addEventListener("click", save);
document.getElementById("resetBtn").addEventListener("click", resetToDefaults);

load();


