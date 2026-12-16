const $ = (id) => document.getElementById(id);

function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}

async function refresh() {
  const status = $('status');
  try {
    const res = await fetch('/api/info', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const info = await res.json();
    $('version').textContent = info.version;
    $('commit').textContent = info.commit.slice(0, 12);
    $('environment').textContent = info.environment;
    $('host').textContent = info.host;
    $('started').textContent = new Date(info.startedAt).toLocaleString();
    $('uptime').textContent = formatUptime(info.uptimeSeconds);
    status.textContent = 'live';
    status.className = 'badge badge-ok';
  } catch {
    status.textContent = 'unreachable';
    status.className = 'badge badge-bad';
  }
}

refresh();
setInterval(refresh, 5_000);
