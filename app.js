// ==========================================
// 1. KONFIGURASI SUPABASE
// ==========================================
const SUPABASE_URL = 'https://zvajyshirahmvseltawx.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Og2SshE4z9k29-30ytNbQA_oz-d-eUr';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ==========================================
// 2. STATE APLIKASI
// ==========================================
let myNick = '';
let currentTab = '#indonesia';
let openTabs = []; // Bisa berisi '#channel' atau '@NamaUser' (japri)
let unreadTabs = {};
let channelObjects = {};
let tabLogs = {};
let pmBus = null; // Jalur khusus pesan pribadi (japri)
let soundEnabled = true;

// DOM Elements
const connectModal = document.getElementById('connect-modal');
const connectForm = document.getElementById('connect-form');
const inputNick = document.getElementById('input-nick');
const inputAlt = document.getElementById('input-alt');
const inputChannel = document.getElementById('input-channel');
const connectStatus = document.getElementById('connect-status');
const btnConnect = document.getElementById('btn-connect');

const mainWindow = document.getElementById('main-window');
const windowTitle = document.getElementById('window-title');
const chatMessages = document.getElementById('chat-messages');
const usersUl = document.getElementById('users-ul');
const userCountSpan = document.getElementById('user-count');
const channelTabs = document.getElementById('channel-tabs');
const currentNickSpan = document.getElementById('current-nick');
const chatForm = document.getElementById('chat-form');
const chatInput = document.getElementById('chat-input');
const nickPanel = document.getElementById('nick-panel');

// Muat nickname tersimpan dari kunjungan sebelumnya
inputNick.value = localStorage.getItem('mirchat_nick') || '';
inputAlt.value = localStorage.getItem('mirchat_alt') || '';

// ==========================================
// 3. EFEK SUARA KLASIK
// ==========================================
function playBeep(freq = 620, duration = 0.07) {
  if (!soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch (e) {}
}

document.getElementById('btn-sound').onclick = (e) => {
  soundEnabled = !soundEnabled;
  e.target.textContent = soundEnabled ? '🔊' : '🔇';
};

document.getElementById('btn-users-toggle').onclick = () => {
  nickPanel.classList.toggle('show-mobile');
};

document.getElementById('btn-disconnect').onclick = () => {
  location.reload();
};

// ==========================================
// 4. PROSES CONNECT & CEK NICKNAME KEMBAR
// ==========================================
function sanitizeNick(raw) {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').substring(0, 16);
}

connectForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  let chosen = sanitizeNick(inputNick.value.trim());
  let alt = sanitizeNick(inputAlt.value.trim());
  let startCh = inputChannel.value.trim().toLowerCase();
  if (!startCh.startsWith('#')) startCh = '#' + startCh;

  if (!chosen) {
    connectStatus.textContent = 'Nickname hanya boleh huruf, angka, _ atau -';
    return;
  }

  btnConnect.disabled = true;
  connectStatus.style.color = '#000080';
  connectStatus.textContent = 'Menghubungkan ke server mIRChat...';

  // Masuk ke lobi global untuk cek nickname yang sedang online
  const lobby = supabaseClient.channel('mirchat:global_lobby');

  lobby.subscribe(async (status) => {
    if (status === 'SUBSCRIBED') {
      // Beri jeda singkat agar state presence tersinkronisasi
      setTimeout(async () => {
        const state = lobby.presenceState();
        const activeNicks = [];
        for (const k in state) {
          state[k].forEach(p => { if (p.nick) activeNicks.push(p.nick.toLowerCase()); });
        }

        if (activeNicks.includes(chosen.toLowerCase())) {
          if (alt && !activeNicks.includes(alt.toLowerCase())) {
            chosen = alt;
          } else {
            connectStatus.style.color = '#cc0000';
            connectStatus.textContent = `Nickname "${chosen}" sedang dipakai! Pilih nama lain.`;
            btnConnect.disabled = false;
            await supabaseClient.removeChannel(lobby);
            return;
          }
        }

        // Nickname valid & tersedia
        myNick = chosen;
        localStorage.setItem('mirchat_nick', myNick);
        if (alt) localStorage.setItem('mirchat_alt', alt);

        await lobby.track({ nick: myNick });
        channelObjects['global_lobby'] = lobby;

        // Aktifkan jalur Private Message (Japri)
        initPrivateMessageBus();

        // Buka jendela utama
        connectModal.classList.add('hidden');
        mainWindow.classList.remove('hidden');
        currentNickSpan.textContent = myNick;

        joinChannel(startCh);
        appendLog(startCh, `<span class="msg-sys">*** Connected sebagai <b>${myNick}</b>. Ketik /help untuk daftar perintah.</span>`);
      }, 600);
    }
  });
});

// ==========================================
// 5. PRIVATE MESSAGE (JAPRI / /msg)
// ==========================================
function initPrivateMessageBus() {
  pmBus = supabaseClient.channel('mirchat:pm_bus');
  pmBus.on('broadcast', { event: 'pm' }, ({ payload }) => {
    if (payload.to.toLowerCase() === myNick.toLowerCase()) {
      const pmTab = '@' + payload.from;
      openTab(pmTab, false);
      appendLog(pmTab, `<span class="msg-time">${getTime()}</span> &lt;<span class="msg-nick">${payload.from}</span>&gt; ${escapeHtml(payload.text)}`);
      playBeep(820, 0.1);
    }
  });
  pmBus.subscribe();
}

function openPrivateChat(targetNick) {
  if (targetNick.toLowerCase() === myNick.toLowerCase()) return;
  const pmTab = '@' + targetNick;
  openTab(pmTab, true);
}

// ==========================================
// 6. MANAJEMEN TAB & TAMPILAN CHAT
// ==========================================
function getTime() {
  const now = new Date();
  return `[${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}]`;
}

function openTab(tabName, switchTo = true) {
  if (!openTabs.includes(tabName)) {
    openTabs.push(tabName);
  }
  if (!tabLogs[tabName]) {
    tabLogs[tabName] = [];
  }
  if (switchTo) {
    switchTab(tabName);
  } else {
    renderTabs();
  }
}

function switchTab(tabName) {
  currentTab = tabName;
  unreadTabs[tabName] = false;
  windowTitle.textContent = `mIRChat - [${tabName}]`;
  renderTabs();
  renderMessages();
  updateNickList();
}

function renderTabs() {
  channelTabs.innerHTML = '';
  openTabs.forEach((tab) => {
    const btn = document.createElement('button');
    let cls = 'tab-btn';
    if (tab === currentTab) cls += ' active';
    else if (unreadTabs[tab]) cls += ' unread';

    btn.className = cls;
    btn.textContent = tab;
    btn.onclick = () => switchTab(tab);
    channelTabs.appendChild(btn);
  });
}

function appendLog(tabName, htmlText) {
  if (!tabLogs[tabName]) tabLogs[tabName] = [];
  tabLogs[tabName].push(htmlText);
  if (tabName === currentTab) {
    renderMessages();
  } else {
    unreadTabs[tabName] = true;
    renderTabs();
  }
}

function renderMessages() {
  chatMessages.innerHTML = (tabLogs[currentTab] || []).join('<br>');
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function updateNickList() {
  if (!currentTab.startsWith('#')) {
    userCountSpan.textContent = 'PM';
    usersUl.innerHTML = `<li>${currentTab.substring(1)}</li><li>${myNick}</li>`;
    return;
  }

  const room = channelObjects[currentTab];
  if (!room) return;
  const state = room.presenceState();
  const users = [];

  for (const key in state) {
    state[key].forEach((p) => {
      if (p.nick) users.push(p.nick);
    });
  }

  const uniqueUsers = [...new Set(users)].sort((a, b) => a.localeCompare(b));
  userCountSpan.textContent = uniqueUsers.length;
  usersUl.innerHTML = uniqueUsers.map(u =>
    `<li title="Klik untuk japri ${u}" onclick="openPrivateChat('${u}')">${u}</li>`
  ).join('');
}

// ==========================================
// 7. JOIN CHANNEL SUPABASE REALTIME
// ==========================================
function joinChannel(channelName) {
  if (!channelName.startsWith('#')) channelName = '#' + channelName;
  channelName = channelName.toLowerCase().replace(/[^a-z0-9#_-]/g, '');

  openTab(channelName, true);

  if (!channelObjects[channelName]) {
    const room = supabaseClient.channel(`mirchat:${channelName}`, {
      config: { presence: { key: myNick } }
    });

    room.on('broadcast', { event: 'chat' }, ({ payload }) => {
      appendLog(channelName, `<span class="msg-time">${getTime()}</span> &lt;<span class="msg-nick">${payload.nick}</span>&gt; ${escapeHtml(payload.text)}`);
      if (payload.nick !== myNick) playBeep(580, 0.06);
    });

    room.on('broadcast', { event: 'action' }, ({ payload }) => {
      appendLog(channelName, `<span class="msg-time">${getTime()}</span> <span class="msg-action">* ${payload.nick} ${escapeHtml(payload.text)}</span>`);
    });

    room.on('broadcast', { event: 'nick_change' }, ({ payload }) => {
      appendLog(channelName, `<span class="msg-time">${getTime()}</span> <span class="msg-sys">*** ${payload.oldNick} is now known as ${payload.newNick}</span>`);
    });

    room.on('presence', { event: 'sync' }, () => {
      if (channelName === currentTab) updateNickList();
    });

    room.on('presence', { event: 'join' }, ({ newPresences }) => {
      newPresences.forEach(p => {
        if (p.nick) appendLog(channelName, `<span class="msg-time">${getTime()}</span> <span class="msg-join">*** ${p.nick} has joined ${channelName}</span>`);
      });
    });

    room.on('presence', { event: 'leave' }, ({ leftPresences }) => {
      leftPresences.forEach(p => {
        if (p.nick) appendLog(channelName, `<span class="msg-time">${getTime()}</span> <span class="msg-join">*** ${p.nick} has left ${channelName}</span>`);
      });
    });

    room.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await room.track({ nick: myNick });
      }
    });

    channelObjects[channelName] = room;
  }
}

// ==========================================
// 8. KIRIM PESAN & PARSER PERINTAH (/nick, /join, /msg, /part, /me)
// ==========================================
chatForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const raw = chatInput.value.trim();
  if (!raw) return;
  chatInput.value = '';

  if (raw.startsWith('/')) {
    const parts = raw.split(' ');
    const cmd = parts[0].toLowerCase();
    const arg1 = parts[1] || '';
    const rest = parts.slice(1).join(' ').trim();

    if (cmd === '/nick' && arg1) {
      const newNick = sanitizeNick(arg1);
      if (!newNick || newNick === myNick) return;
      const oldNick = myNick;
      myNick = newNick;
      currentNickSpan.textContent = myNick;
      localStorage.setItem('mirchat_nick', myNick);

      await channelObjects['global_lobby'].track({ nick: myNick });
      for (const tab of openTabs) {
        if (tab.startsWith('#') && channelObjects[tab]) {
          await channelObjects[tab].track({ nick: myNick });
          await channelObjects[tab].send({
            type: 'broadcast',
            event: 'nick_change',
            payload: { oldNick, newNick: myNick }
          });
        }
      }
    } else if (cmd === '/join' && arg1) {
      joinChannel(arg1);
    } else if (cmd === '/part') {
      if (openTabs.length <= 1) {
        appendLog(currentTab, `<span class="msg-error">*** Tidak bisa menutup tab terakhir.</span>`);
        return;
      }
      if (currentTab.startsWith('#') && channelObjects[currentTab]) {
        await supabaseClient.removeChannel(channelObjects[currentTab]);
        delete channelObjects[currentTab];
      }
      openTabs = openTabs.filter(t => t !== currentTab);
      switchTab(openTabs[0]);
    } else if (cmd === '/msg' && arg1) {
      const target = sanitizeNick(arg1);
      const pmText = parts.slice(2).join(' ').trim();
      if (!target || !pmText) return;
      const pmTab = '@' + target;
      openTab(pmTab, true);
      appendLog(pmTab, `<span class="msg-time">${getTime()}</span> &lt;<span class="msg-nick">${myNick}</span>&gt; ${escapeHtml(pmText)}`);
      await pmBus.send({ type: 'broadcast', event: 'pm', payload: { from: myNick, to: target, text: pmText } });
    } else if (cmd === '/me' && rest && currentTab.startsWith('#')) {
      await channelObjects[currentTab].send({
        type: 'broadcast',
        event: 'action',
        payload: { nick: myNick, text: rest }
      });
    } else if (cmd === '/clear') {
      tabLogs[currentTab] = [];
      renderMessages();
    } else if (cmd === '/help') {
      appendLog(currentTab, `<span class="msg-sys">*** Perintah: /nick [nama], /join [#channel], /part, /msg [user] [pesan], /me [aksi], /clear</span>`);
    } else {
      appendLog(currentTab, `<span class="msg-error">*** Perintah tidak dikenal. Ketik /help</span>`);
    }
    return;
  }

  // Kirim pesan biasa (ke Channel atau ke Tab Japri @user)
  if (currentTab.startsWith('@')) {
    const target = currentTab.substring(1);
    appendLog(currentTab, `<span class="msg-time">${getTime()}</span> &lt;<span class="msg-nick">${myNick}</span>&gt; ${escapeHtml(raw)}`);
    await pmBus.send({ type: 'broadcast', event: 'pm', payload: { from: myNick, to: target, text: raw } });
  } else {
    await channelObjects[currentTab].send({
      type: 'broadcast',
      event: 'chat',
      payload: { nick: myNick, text: raw }
    });
  }
});

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}