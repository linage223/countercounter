const SUPABASE_URL = 'https://mdbqzzmzhieogsvctvqs.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_P6IgbC3lnP7p6PVqu-Nf9Q_7DgPH5O6';
const denominations = [2, 6, 10, 20, 50, 100, 500, 1000];
const starterNames = ['Toby', 'Eddie', 'Maksym', 'Nathan', 'Sam', 'Oscar', 'Elliot', 'Seth', 'Nick', 'Henry'];
const storageKey = 'casino-chip-counter-state-v1';
const savedState = (() => {
  try {
    return JSON.parse(localStorage.getItem(storageKey) || 'null');
  } catch {
    return null;
  }
})();

const players = Array.isArray(savedState?.players)
  ? savedState.players.map((player, index) => ({
      id: Number(player.id) || index + 1,
      name: String(player.name ?? `Player ${index + 1}`),
      counts: denominations.map((_, countIndex) => Math.max(0, Math.floor(Number(player.counts?.[countIndex]) || 0))),
      previous: Math.max(0, Math.round(Number(player.previous) || 0)),
      debtPence: Math.max(0, Math.round(Number(player.debtPence) || 0)),
      rouletteAdjustmentPence: Math.round(Number(player.rouletteAdjustmentPence) || 0)
    }))
  : starterNames.map((name, index) => ({ id: index + 1, name, counts: denominations.map(() => 0), previous: 0, rouletteAdjustmentPence: 0 }));
const tickets = Array.isArray(savedState?.tickets)
  ? savedState.tickets.map((ticket, index) => ({
      id: Number(ticket.id) || index + 1,
      name: String(ticket.name ?? 'Ticket'),
      playerId: ticket.playerId == null ? null : Number(ticket.playerId),
      quantity: Math.max(0, Math.floor(Number(ticket.quantity) || 0)),
      price: Math.max(0, Math.round(Number(ticket.price) || 0))
    }))
  : [];
let sessionStartedAt = Number(savedState?.sessionStartedAt) || null;
let sessionElapsedMs = Math.max(0, Number(savedState?.sessionElapsedMs) || 0);
let nextPlayerId = Math.max(0, ...players.map((player) => player.id)) + 1;
let nextTicketId = Math.max(0, ...tickets.map((ticket) => ticket.id)) + 1;

const supabaseReady = SUPABASE_URL.startsWith('https://') && !SUPABASE_URL.includes('YOUR_') && !SUPABASE_ANON_KEY.includes('YOUR_');
const supabaseClient = supabaseReady ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
let currentUser = null;
let cloudSaveTimer;
let introTimer;
let dustAnimationFrame;
let viewOnly = true;
let selectedRouletteBet = null;
let rouletteSpinning = false;
const rouletteRedNumbers = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const authShell = document.getElementById('authShell');
const appShell = document.getElementById('appShell');
const authMessage = document.getElementById('authMessage');
const rows = document.getElementById('playerRows');
const ticketRows = document.getElementById('ticketRows');
const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const formatMoney = (pence) => pounds.format(pence / 100);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function saveState() {
  const data = JSON.stringify({ players, tickets, sessionStartedAt, sessionElapsedMs });
  try {
    localStorage.setItem(`${storageKey}:${currentUser?.id || 'local'}`, data);
  } catch {
    // The tracker remains usable if browser storage is unavailable.
  }
  if (!currentUser || !supabaseClient) return;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(async () => {
    const { error } = await supabaseClient
      .from('chip_counter_data')
      .upsert({ user_id: currentUser.id, data: JSON.parse(data), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) setAuthMessage(`Could not save to Supabase: ${error.message}`, 'error');
    else setAuthMessage('Saved to your Supabase account.', 'success');
  }, 400);
}

function setAuthMessage(message, type = '') {
  authMessage.textContent = message;
  authMessage.className = `auth-message${type ? ` ${type}` : ''}`;
}

function updateSessionDisplay() {
  const elapsed = sessionElapsedMs + (sessionStartedAt ? Date.now() - sessionStartedAt : 0);
  const totalSeconds = Math.floor(elapsed / 1000);
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  document.getElementById('sessionTimer').textContent = `Session: ${hours}:${minutes}:${seconds}`;
  document.getElementById('startSession').disabled = Boolean(sessionStartedAt) || viewOnly;
  document.getElementById('endSession').disabled = !sessionStartedAt || viewOnly;
}

function playIntro() {
  const overlay = document.getElementById('introOverlay');
  const title = document.getElementById('introTitle');
  const skip = document.getElementById('introSkip');
  const canvas = document.getElementById('introDust');
  if (!overlay || !title || !skip || !canvas) {
    appShell.hidden = false;
    return;
  }

  const titleText = title.textContent;
  title.textContent = '';
  [...titleText].forEach((character, index) => {
    const letter = document.createElement('span');
    letter.textContent = character;
    letter.style.animationDelay = `${1.4 + index * 0.065}s`;
    title.appendChild(letter);
  });

  const context = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let motes = [];
  const resizeDust = () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
    motes = Array.from({ length: 50 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: Math.random() * 1.6 + .3,
      vx: (Math.random() - .5) * .25,
      vy: -Math.random() * .35 - .1,
      alpha: Math.random() * .5 + .1
    }));
  };
  const drawDust = () => {
    context.clearRect(0, 0, width, height);
    motes.forEach((mote) => {
      context.beginPath();
      context.arc(mote.x, mote.y, mote.radius, 0, Math.PI * 2);
      context.fillStyle = `rgba(252, 246, 186, ${mote.alpha})`;
      context.fill();
      mote.x += mote.vx;
      mote.y += mote.vy;
      if (mote.y < 0) mote.y = height;
      if (mote.x < 0) mote.x = width;
      if (mote.x > width) mote.x = 0;
    });
    dustAnimationFrame = requestAnimationFrame(drawDust);
  };
  resizeDust();
  drawDust();
  window.addEventListener('resize', resizeDust);

  let ended = false;
  const finishIntro = () => {
    if (ended) return;
    ended = true;
    clearTimeout(introTimer);
    cancelAnimationFrame(dustAnimationFrame);
    window.removeEventListener('resize', resizeDust);
    overlay.classList.add('is-ending');
    introTimer = setTimeout(() => {
      overlay.hidden = true;
      appShell.hidden = false;
    }, 1150);
  };
  skip.addEventListener('click', finishIntro, { once: true });
  introTimer = setTimeout(finishIntro, 5400);
}

function applyTrackerData(data) {
  const sourcePlayers = Array.isArray(data?.players) ? data.players : [];
  const sourceTickets = Array.isArray(data?.tickets) ? data.tickets : [];
  players.splice(0, players.length, ...sourcePlayers.map((player, index) => ({
    id: Number(player.id) || index + 1,
    name: String(player.name ?? `Player ${index + 1}`),
    counts: denominations.map((_, countIndex) => Math.max(0, Math.floor(Number(player.counts?.[countIndex]) || 0))),
    previous: Math.max(0, Math.round(Number(player.previous) || 0)),
    debtPence: Math.max(0, Math.round(Number(player.debtPence) || 0)),
    rouletteAdjustmentPence: Math.round(Number(player.rouletteAdjustmentPence) || 0)
  })));
  tickets.splice(0, tickets.length, ...sourceTickets.map((ticket, index) => ({
    id: Number(ticket.id) || index + 1,
    name: String(ticket.name ?? 'Ticket'),
    playerId: ticket.playerId == null ? null : Number(ticket.playerId),
    quantity: Math.max(0, Math.floor(Number(ticket.quantity) || 0)),
    price: Math.max(0, Math.round(Number(ticket.price) || 0))
  })));
  sessionStartedAt = Number(data?.sessionStartedAt) || null;
  sessionElapsedMs = Math.max(0, Number(data?.sessionElapsedMs) || 0);
  updateSessionDisplay();
  nextPlayerId = Math.max(0, ...players.map((player) => player.id)) + 1;
  nextTicketId = Math.max(0, ...tickets.map((ticket) => ticket.id)) + 1;
  renderPlayers();
  renderTickets();
}

async function handleAuthSession(session) {
  currentUser = session?.user || null;
  if (!currentUser) {
    authShell.hidden = true;
    appShell.hidden = false;
    viewOnly = true;
    applyViewMode();
    return;
  }
  authShell.hidden = true;
  appShell.hidden = false;
  viewOnly = false;
  setAuthMessage('Loading your saved data…');
  const { data, error } = await supabaseClient
    .from('chip_counter_data')
    .select('data')
    .eq('user_id', currentUser.id)
    .maybeSingle();
  if (currentUser !== session.user) return;
  if (error) {
    setAuthMessage(`Could not load your Supabase data: ${error.message}`, 'error');
    return;
  }
  if (data?.data) {
    applyTrackerData(data.data);
  } else {
    applyTrackerData({ players: starterNames.map((name, index) => ({ id: index + 1, name, counts: denominations.map(() => 0), previous: 0, rouletteAdjustmentPence: 0 })), tickets: [] });
    saveState();
  }
  setAuthMessage('');
}

function rowMarkup(player) {
  const countLabels = ['Red / Gray', 'Gold', 'Chrome', 'Black', 'Orange', 'Light blue', 'Yellow', 'Silver + stars'];
  const countInputs = denominations.map((_, index) => `
    <td data-label="${countLabels[index]}"><input class="count-input" type="number" min="0" step="1" value="${player.counts[index]}" data-count="${index}" aria-label="${escapeHtml(player.name)} chip count"></td>
  `).join('');
  return `
    <tr data-player-id="${player.id}">
      <th scope="row">
        <div class="player-identity">
          <button class="debt-bubble" type="button" aria-label="Confirm ${escapeHtml(player.name)}'s debt is paid" hidden></button>
          <button class="player-name-trigger" type="button" aria-label="Add debt for ${escapeHtml(player.name)}">${escapeHtml(player.name)}</button>
          <button class="edit-player-name" type="button" aria-label="Rename ${escapeHtml(player.name)}">✎</button>
          <input class="name-input" type="text" value="${escapeHtml(player.name)}" aria-label="Player name" hidden>
        </div>
      </th>
      ${countInputs}
      <td class="total-cell debt-cell" data-label="Debt">${formatMoney(player.debtPence || 0)}</td>
      <td class="total-cell total-chip-count" data-label="Total chips">0</td>
      <td class="total-cell round-total" data-label="Round total">£0.00</td>
      <td class="session-profit-loss" data-label="Session profit / loss">£0.00</td>
      <td data-label="Previous total"><input class="previous-input" type="number" min="0" step="0.01" value="${(player.previous / 100).toFixed(2)}" aria-label="${escapeHtml(player.name)} previous total in pounds"></td>
      <td class="running-total player-running-total" data-label="Running total">£0.00</td>
      <td data-label="Remove"><button class="remove-player" type="button" aria-label="Remove ${escapeHtml(player.name)}">×</button></td>
    </tr>
  `;
}

function playerOptions(selectedId) {
  if (!players.length) return '<option value="">No players</option>';
  return players.map((player) => `<option value="${player.id}" ${player.id === selectedId ? 'selected' : ''}>${escapeHtml(player.name || 'Unnamed player')}</option>`).join('');
}

function ticketMarkup(ticket) {
  const selectedPlayerId = players.some((player) => player.id === ticket.playerId) ? ticket.playerId : (players[0]?.id ?? null);
  return `
    <article class="ticket-card" data-ticket-id="${ticket.id}">
      <label class="ticket-name-field">Ticket name<input type="text" value="${escapeHtml(ticket.name)}" data-ticket-field="name" aria-label="Ticket name"></label>
      <label>Player<select data-ticket-field="player" aria-label="Ticket player" ${players.length ? '' : 'disabled'}>${playerOptions(selectedPlayerId)}</select></label>
      <label>Quantity<input type="number" min="0" step="1" value="${ticket.quantity}" data-ticket-field="quantity" aria-label="Ticket quantity"></label>
      <label>Price each (£)<input type="number" min="0" step="0.01" value="${(ticket.price / 100).toFixed(2)}" data-ticket-field="price" aria-label="Price per ticket in pounds"></label>
      <div class="ticket-line-total"><span>Line total</span><strong class="ticket-subtotal">£0.00</strong></div>
      <button class="remove-ticket" type="button" aria-label="Remove ${escapeHtml(ticket.name)}">Remove</button>
    </article>
  `;
}

function isAdmin() {
  const metadata = currentUser?.app_metadata;
  return metadata?.role === 'admin' || metadata?.is_admin === true || metadata?.roles?.includes('admin') === true;
}

function applyViewMode() {
  appShell.classList.toggle('view-only', viewOnly);
  updateRouletteControls();
  document.getElementById('spinRoulette').title = isAdmin() ? '' : 'Only admins can spin the roulette wheel.';
  rows.querySelectorAll('.debt-bubble').forEach((button) => {
    const player = players.find((item) => item.id === Number(button.closest('tr')?.dataset.playerId));
    button.disabled = viewOnly || !isAdmin() || !player || player.debtPence <= 0;
  });
  document.getElementById('editMode').setAttribute('aria-pressed', String(!viewOnly));
  document.getElementById('viewMode').setAttribute('aria-pressed', String(viewOnly));
  document.getElementById('modeDescription').textContent = viewOnly
    ? 'Viewing only — editing is disabled'
    : 'Manage players and tickets';
  ['addPlayer', 'resetCounts', 'addTicket', 'clearTickets', 'exportData', 'importData', 'startSession', 'endSession'].forEach((id) => {
    document.getElementById(id).hidden = viewOnly;
  });
  document.getElementById('signOut').hidden = !currentUser;
  rows.querySelectorAll('input, button').forEach((control) => { control.disabled = viewOnly; });
  rows.querySelectorAll('.name-input').forEach((input) => { input.disabled = viewOnly; });
  ticketRows.querySelectorAll('input, select, button').forEach((control) => {
    control.disabled = viewOnly || (control.matches('[data-ticket-field="player"]') && !players.length);
  });
  updateSessionDisplay();
}

document.getElementById('startSession').addEventListener('click', () => {
  if (viewOnly || sessionStartedAt) return;
  sessionStartedAt = Date.now();
  sessionElapsedMs = 0;
  updateSessionDisplay();
  saveState();
});
document.getElementById('endSession').addEventListener('click', () => {
  if (viewOnly || !sessionStartedAt) return;
  sessionElapsedMs += Date.now() - sessionStartedAt;
  sessionStartedAt = null;
  updateSessionDisplay();
  saveState();
});
setInterval(updateSessionDisplay, 1000);

document.getElementById('editMode').addEventListener('click', () => {
  if (!currentUser) {
    authShell.hidden = false;
    appShell.hidden = true;
    document.getElementById('authEmail').focus();
    return;
  }
  viewOnly = false;
  applyViewMode();
});
document.getElementById('authBack').addEventListener('click', () => {
  authShell.hidden = true;
  appShell.hidden = false;
  viewOnly = true;
  applyViewMode();
});
document.getElementById('viewMode').addEventListener('click', () => {
  viewOnly = true;
  applyViewMode();
});

document.getElementById('trackerTabButton').addEventListener('click', () => {
  document.getElementById('trackerTab').hidden = false;
  document.getElementById('rouletteTab').hidden = true;
  document.getElementById('trackerTabButton').setAttribute('aria-selected', 'true');
  document.getElementById('rouletteTabButton').setAttribute('aria-selected', 'false');
});
document.getElementById('rouletteTabButton').addEventListener('click', () => {
  document.getElementById('trackerTab').hidden = true;
  document.getElementById('rouletteTab').hidden = false;
  document.getElementById('trackerTabButton').setAttribute('aria-selected', 'false');
  document.getElementById('rouletteTabButton').setAttribute('aria-selected', 'true');
});

function updateRoulettePlayerOptions() {
  const select = document.getElementById('roulettePlayer');
  const selectedId = Number(select.value) || players[0]?.id;
  select.innerHTML = players.length
    ? players.map((player) => `<option value="${player.id}">${escapeHtml(player.name || 'Unnamed player')}</option>`).join('')
    : '<option value="">No players</option>';
  if (players.some((player) => player.id === selectedId)) select.value = selectedId;
  select.disabled = !players.length;
}

function updateRouletteBalance() {
  const player = players.find((item) => item.id === Number(document.getElementById('roulettePlayer').value));
  const balance = player
    ? player.counts.reduce((sum, count, index) => sum + count * denominations[index], 0) + player.previous + player.rouletteAdjustmentPence - player.debtPence
    : 0;
  document.getElementById('rouletteBalance').textContent = formatMoney(balance);
  document.getElementById('rouletteDebtNotice').hidden = !player || player.debtPence <= 0;
}

function updateRouletteControls() {
  const player = players.find((item) => item.id === Number(document.getElementById('roulettePlayer').value));
  const debtFrozen = Boolean(player && player.debtPence > 0);
  const disabled = !isAdmin() || !player || debtFrozen || rouletteSpinning;
  document.getElementById('spinRoulette').disabled = disabled;
  document.querySelectorAll('.roulette-bet-choice, [data-wager-chip], #clearRouletteWager, #rouletteWager').forEach((control) => {
    control.disabled = !player || debtFrozen || rouletteSpinning;
  });
}

document.getElementById('roulettePlayer').addEventListener('change', () => {
  updateRouletteBalance();
  updateRouletteControls();
});
document.querySelectorAll('.roulette-bet-choice').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.roulette-bet-choice').forEach((choice) => {
      choice.setAttribute('aria-pressed', String(choice === button));
    });
    selectedRouletteBet = { type: button.dataset.rouletteBet, value: button.dataset.betValue };
    document.getElementById('rouletteSelection').textContent = button.dataset.rouletteBet === 'number'
      ? `Number ${button.dataset.betValue}`
      : button.textContent.trim();
  });
});

document.querySelectorAll('[data-wager-chip]').forEach((button) => {
  button.addEventListener('click', () => {
    const input = document.getElementById('rouletteWager');
    const current = Math.max(0, Math.round((Number(input.value) || 0) * 100));
    input.value = ((current + Number(button.dataset.wagerChip)) / 100).toFixed(2);
  });
});
document.getElementById('clearRouletteWager').addEventListener('click', () => {
  document.getElementById('rouletteWager').value = '0.00';
});

document.getElementById('spinRoulette').addEventListener('click', () => {
  if (!isAdmin()) {
    document.getElementById('rouletteResult').textContent = 'Only admins can spin the roulette wheel.';
    return;
  }
  const player = players.find((item) => item.id === Number(document.getElementById('roulettePlayer').value));
  const wagerInput = document.getElementById('rouletteWager');
  const wager = Math.round(Number(wagerInput.value) * 100);
  const result = document.getElementById('rouletteResult');
  if (!selectedRouletteBet) {
    result.textContent = 'Choose a number or outside bet first.';
    return;
  }
  if (!player) {
    result.textContent = 'Add a player before placing a bet.';
    return;
  }
  const balance = player.counts.reduce((sum, count, index) => sum + count * denominations[index], 0) + player.previous + player.rouletteAdjustmentPence - player.debtPence;
  if (!Number.isFinite(wager) || wager < 10) {
    result.textContent = 'The minimum wager is 10p.';
    return;
  }
  if (wager > balance) {
    result.textContent = `Not enough balance. ${formatMoney(balance)} available.`;
    return;
  }

  const number = Math.floor(Math.random() * 37);
  const bet = selectedRouletteBet;
  const spinButton = document.getElementById('spinRoulette');
  const wheel = document.querySelector('.roulette-wheel');
  const wheelResult = document.getElementById('rouletteWheelResult');
  rouletteSpinning = true;
  updateRouletteControls();
  wheelResult.textContent = '✦';
  wheel.classList.remove('is-spinning');
  void wheel.offsetWidth;
  wheel.classList.add('is-spinning');
  result.textContent = 'Spinning…';
  const spinDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 2400;
  setTimeout(() => {
    wheel.classList.remove('is-spinning');
    wheelResult.textContent = number;
    rouletteSpinning = false;
    updateRouletteControls();
    if (!players.includes(player)) {
      result.textContent = 'The selected player is no longer available; the spin was cancelled.';
      return;
    }
    if (player.debtPence > 0) {
      result.textContent = 'This player has outstanding debt. An admin must confirm it is paid before they can play.';
      updateRouletteControls();
      return;
    }
  let won = false;
  if (bet.type === 'number') won = number === Number(bet.value);
  else if (number !== 0) {
    const isRed = rouletteRedNumbers.has(number);
    won = bet.value === 'red' ? isRed
      : bet.value === 'black' ? !isRed
      : bet.value === 'even' ? number % 2 === 0
      : bet.value === 'odd' ? number % 2 === 1
      : bet.value === 'low' ? number <= 18
      : number >= 19;
  }

  const color = number === 0 ? 'green' : rouletteRedNumbers.has(number) ? 'red' : 'black';
  let balanceChange = -wager;
  if (won) {
    const profit = wager * (bet.type === 'number' ? 35 : 1);
    const rake = Math.ceil((profit * 0.05) / denominations[0]) * denominations[0];
    balanceChange = profit - rake;
    result.textContent = `${number} ${color} — ${player.name} wins ${formatMoney(balanceChange)} after 5% rake (${formatMoney(rake)}).`;
  } else {
    result.textContent = `${number} ${color} — ${player.name} loses ${formatMoney(wager)}.`;
  }
  player.rouletteAdjustmentPence += balanceChange;
  const history = document.getElementById('rouletteHistory');
  if (history.querySelector('li')?.textContent === 'No spins yet.') history.innerHTML = '';
  const item = document.createElement('li');
  item.textContent = `${number} ${color} · ${player.name} · ${won ? `won ${formatMoney(balanceChange)} after rake` : `lost ${formatMoney(wager)}`}`;
  history.prepend(item);
  while (history.children.length > 8) history.lastElementChild.remove();
  updateTotals();
  saveState();
  }, spinDuration);
});

function renderPlayers() {
  rows.innerHTML = players.map(rowMarkup).join('');
  updateTotals();
  applyViewMode();
}

function renderTickets() {
  ticketRows.innerHTML = tickets.map(ticketMarkup).join('');
  document.getElementById('emptyTickets').hidden = tickets.length > 0;
  updateTicketTotals();
  applyViewMode();
}

function refreshTicketPlayerOptions() {
  ticketRows.querySelectorAll('[data-ticket-field="player"]').forEach((select) => {
    const selectedId = Number(select.value) || null;
    select.innerHTML = playerOptions(selectedId);
    if (selectedId && players.some((player) => player.id === selectedId)) select.value = selectedId;
  });
}

function updateTotals() {
  let allChipCount = 0;
  let allRound = 0;
  let allSessionProfitLoss = 0;
  let allDebt = 0;
  let allRunning = 0;
  players.forEach((player) => {
    const row = rows.querySelector(`[data-player-id="${player.id}"]`);
    if (!row) return;
    const chipCount = player.counts.reduce((sum, count) => sum + count, 0);
    const round = player.counts.reduce((sum, count, index) => sum + count * denominations[index], 0);
    const sessionProfitLoss = round - player.previous;
    const debt = player.debtPence || 0;
    const running = round + player.previous + player.rouletteAdjustmentPence - debt;
    row.querySelector('.debt-cell').textContent = formatMoney(debt);
    const profitLossCell = row.querySelector('.session-profit-loss');
    profitLossCell.textContent = formatMoney(sessionProfitLoss);
    profitLossCell.classList.toggle('profit', sessionProfitLoss > 0);
    profitLossCell.classList.toggle('loss', sessionProfitLoss < 0);
    row.querySelector('.total-chip-count').textContent = chipCount.toLocaleString('en-GB');
    row.querySelector('.round-total').textContent = formatMoney(round);
    const debtBubble = row.querySelector('.debt-bubble');
    debtBubble.textContent = debt >= 500
      ? `${formatMoney(debt)} debt · Pay off`
      : `${formatMoney(debt)} debt · Confirm paid`;
    debtBubble.hidden = debt <= 0;
    debtBubble.disabled = viewOnly || !isAdmin() || debt <= 0;
    row.querySelector('.player-name-trigger').textContent = player.name || 'Unnamed player';
    row.querySelector('.player-name-trigger').setAttribute('aria-label', `Add debt for ${player.name || 'unnamed player'}`);
    row.querySelector('.edit-player-name').setAttribute('aria-label', `Rename ${player.name || 'unnamed player'}`);
    row.querySelector('.player-running-total').textContent = formatMoney(running);
    allChipCount += chipCount;
    allRound += round;
    allSessionProfitLoss += sessionProfitLoss;
    allDebt += debt;
    allRunning += running;
  });
  document.getElementById('allDebtTotal').textContent = formatMoney(allDebt);
  const allProfitLossCell = document.getElementById('allSessionProfitLoss');
  allProfitLossCell.textContent = formatMoney(allSessionProfitLoss);
  allProfitLossCell.classList.toggle('profit', allSessionProfitLoss > 0);
  allProfitLossCell.classList.toggle('loss', allSessionProfitLoss < 0);
  document.getElementById('allChipCount').textContent = allChipCount.toLocaleString('en-GB');
  document.getElementById('allRoundTotal').textContent = formatMoney(allRound);
  document.getElementById('allRunningTotal').textContent = formatMoney(allRunning);
  updateRoulettePlayerOptions();
  updateRouletteBalance();
  updateRouletteControls();
}

function updateTicketTotals() {
  let grandTotal = 0;
  tickets.forEach((ticket) => {
    const card = ticketRows.querySelector(`[data-ticket-id="${ticket.id}"]`);
    const subtotal = ticket.quantity * ticket.price;
    if (card) card.querySelector('.ticket-subtotal').textContent = formatMoney(subtotal);
    grandTotal += subtotal;
  });
  document.getElementById('ticketGrandTotal').textContent = formatMoney(grandTotal);
}

rows.addEventListener('input', (event) => {
  const input = event.target;
  const row = input.closest('tr');
  if (!row) return;
  const player = players.find((item) => item.id === Number(row.dataset.playerId));
  if (!player) return;

  if (input.classList.contains('name-input')) {
    player.name = input.value;
    row.querySelector('.player-name-trigger').textContent = player.name || 'Unnamed player';
    row.querySelector('.player-name-trigger').setAttribute('aria-label', `Add debt for ${player.name || 'unnamed player'}`);
    row.querySelector('.edit-player-name').setAttribute('aria-label', `Rename ${player.name || 'unnamed player'}`);
    refreshTicketPlayerOptions();
  } else if (input.hasAttribute('data-count')) {
    const index = Number(input.dataset.count);
    player.counts[index] = Math.max(0, Math.floor(Number(input.value) || 0));
    if (input.value !== '' && Number(input.value) !== player.counts[index]) input.value = player.counts[index];
  } else if (input.classList.contains('previous-input')) {
    player.previous = Math.max(0, Math.round((Number(input.value) || 0) * 100));
  }
  updateTotals();
  saveState();
});

rows.addEventListener('focusout', (event) => {
  const input = event.target;
  if (!input.classList.contains('name-input')) return;
  const row = input.closest('tr');
  input.hidden = true;
  row.querySelector('.player-name-trigger').hidden = false;
  row.querySelector('.edit-player-name').hidden = false;
});

rows.addEventListener('click', (event) => {
  const row = event.target.closest('tr');
  if (!row) return;
  const player = players.find((item) => item.id === Number(row.dataset.playerId));
  if (!player) return;

  const debtBubble = event.target.closest('.debt-bubble');
  if (debtBubble) {
    if (!isAdmin() || viewOnly || player.debtPence <= 0) return;
    const message = player.debtPence >= 500
      ? `Confirm ${player.name || 'this player'} has paid off their ${formatMoney(player.debtPence)} debt?`
      : `Confirm ${player.name || 'this player'} has paid their ${formatMoney(player.debtPence)} debt?`;
    if (!confirm(message)) return;
    player.debtPence = 0;
    updateTotals();
    saveState();
    return;
  }

  if (event.target.closest('.player-name-trigger')) {
    if (!isAdmin() || viewOnly) return;
    openDebtDialog(player.id);
    return;
  }

  const editNameButton = event.target.closest('.edit-player-name');
  if (editNameButton) {
    if (viewOnly) return;
    const nameInput = row.querySelector('.name-input');
    nameInput.hidden = false;
    row.querySelector('.player-name-trigger').hidden = true;
    editNameButton.hidden = true;
    nameInput.focus();
    nameInput.select();
    return;
  }

  const button = event.target.closest('.remove-player');
  if (!button) return;
  const removedId = Number(row.dataset.playerId);
  const index = players.findIndex((player) => player.id === removedId);
  if (index !== -1) players.splice(index, 1);
  tickets.forEach((ticket) => {
    if (ticket.playerId === removedId) ticket.playerId = players[0]?.id ?? null;
  });
  renderPlayers();
  renderTickets();
  saveState();
});

document.getElementById('exportData').addEventListener('click', () => {
  const backup = new Blob([JSON.stringify({ players, tickets }, null, 2)], { type: 'application/json' });
  const downloadUrl = URL.createObjectURL(backup);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = `game-counter-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(downloadUrl);
});

document.getElementById('importData').addEventListener('click', () => {
  document.getElementById('importFile').click();
});

document.getElementById('importFile').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported.players) || !Array.isArray(imported.tickets)) {
      throw new Error('The file does not contain player and ticket data.');
    }

    const importedPlayers = imported.players.map((player, index) => ({
      id: Number(player.id) || index + 1,
      name: String(player.name ?? `Player ${index + 1}`),
      counts: denominations.map((_, countIndex) => Math.max(0, Math.floor(Number(player.counts?.[countIndex]) || 0))),
      previous: Math.max(0, Math.round(Number(player.previous) || 0)),
      debtPence: Math.max(0, Math.round(Number(player.debtPence) || 0)),
      rouletteAdjustmentPence: Math.round(Number(player.rouletteAdjustmentPence) || 0)
    }));
    const importedTickets = imported.tickets.map((ticket, index) => ({
      id: Number(ticket.id) || index + 1,
      name: String(ticket.name ?? 'Ticket'),
      playerId: ticket.playerId == null ? null : Number(ticket.playerId),
      quantity: Math.max(0, Math.floor(Number(ticket.quantity) || 0)),
      price: Math.max(0, Math.round(Number(ticket.price) || 0))
    }));

    players.splice(0, players.length, ...importedPlayers);
    tickets.splice(0, tickets.length, ...importedTickets);
    nextPlayerId = Math.max(0, ...players.map((player) => player.id)) + 1;
    nextTicketId = Math.max(0, ...tickets.map((ticket) => ticket.id)) + 1;
    renderPlayers();
    renderTickets();
    saveState();
  } catch (error) {
    alert(`Could not upload this data: ${error.message}`);
  } finally {
    event.target.value = '';
  }
});

function openDebtDialog(playerId) {
  if (!isAdmin() || viewOnly) return;
  const select = document.getElementById('debtPlayer');
  select.innerHTML = playerOptions(playerId);
  if (players.some((player) => player.id === playerId)) select.value = playerId;
  document.getElementById('debtDialog').showModal();
  document.getElementById('debtAmount').focus();
}
document.getElementById('cancelDebt').addEventListener('click', () => {
  document.getElementById('debtDialog').close();
});
document.getElementById('debtForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!isAdmin() || viewOnly) return;
  const player = players.find((item) => item.id === Number(document.getElementById('debtPlayer').value));
  const amount = Math.round(Number(document.getElementById('debtAmount').value) * 100);
  if (!player || !Number.isFinite(amount) || amount < 1) return;
  player.debtPence = (player.debtPence || 0) + amount;
  document.getElementById('debtDialog').close();
  document.getElementById('debtAmount').value = '0.01';
  updateTotals();
  saveState();
});

document.getElementById('addPlayer').addEventListener('click', () => {
  players.push({ id: nextPlayerId++, name: `Player ${players.length + 1}`, counts: denominations.map(() => 0), previous: 0, rouletteAdjustmentPence: 0 });
  renderPlayers();
  renderTickets();
  saveState();
  rows.lastElementChild?.querySelector('.name-input')?.focus();
});

document.getElementById('resetCounts').addEventListener('click', () => {
  players.forEach((player) => { player.counts = denominations.map(() => 0); });
  renderPlayers();
  saveState();
});

document.getElementById('addTicket').addEventListener('click', () => {
  tickets.push({ id: nextTicketId++, name: 'New ticket', playerId: players[0]?.id ?? null, quantity: 1, price: 0 });
  renderTickets();
  saveState();
  ticketRows.lastElementChild?.querySelector('[data-ticket-field="name"]')?.focus();
});

ticketRows.addEventListener('input', (event) => {
  const input = event.target;
  const card = input.closest('.ticket-card');
  if (!card) return;
  const ticket = tickets.find((item) => item.id === Number(card.dataset.ticketId));
  if (!ticket) return;
  const field = input.dataset.ticketField;
  if (field === 'name') ticket.name = input.value;
  if (field === 'quantity') ticket.quantity = Math.max(0, Math.floor(Number(input.value) || 0));
  if (field === 'price') ticket.price = Math.max(0, Math.round((Number(input.value) || 0) * 100));
  if (field === 'player') ticket.playerId = Number(input.value) || null;
  if ((field === 'quantity' || field === 'price') && input.value !== '') {
    const normalized = field === 'quantity' ? ticket.quantity : (ticket.price / 100).toFixed(2);
    if (Number(input.value) !== Number(normalized)) input.value = normalized;
  }
  updateTicketTotals();
  saveState();
});

ticketRows.addEventListener('click', (event) => {
  const button = event.target.closest('.remove-ticket');
  if (!button) return;
  const card = button.closest('.ticket-card');
  const index = tickets.findIndex((ticket) => ticket.id === Number(card.dataset.ticketId));
  if (index !== -1) tickets.splice(index, 1);
  renderTickets();
  saveState();
});

document.getElementById('clearTickets').addEventListener('click', () => {
  tickets.splice(0, tickets.length);
  renderTickets();
  saveState();
});

document.getElementById('authForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!supabaseReady) {
    setAuthMessage('Add your Supabase project URL and anon key in script.js to enable sign-in.', 'error');
    return;
  }
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value;
  const submitButton = document.getElementById('authSubmit');
  submitButton.disabled = true;
  setAuthMessage('Signing in…');
  const result = await supabaseClient.auth.signInWithPassword({ email, password });
  submitButton.disabled = false;
  if (result.error) {
    setAuthMessage(result.error.message, 'error');
  } else {
    setAuthMessage('Signed in. Loading your tracker…', 'success');
  }
});

document.getElementById('signOut').addEventListener('click', async () => {
  const { error } = await supabaseClient.auth.signOut();
  if (error) setAuthMessage(error.message, 'error');
});

if (!supabaseReady) {
  setAuthMessage('Setup required: add your Supabase project URL and anon key in script.js.', 'error');
} else {
  supabaseClient.auth.onAuthStateChange((_event, session) => {
    void handleAuthSession(session);
  });
}

document.addEventListener('pointermove', (event) => {
  document.documentElement.style.setProperty('--pointer-x', `${event.clientX}px`);
  document.documentElement.style.setProperty('--pointer-y', `${event.clientY}px`);
}, { passive: true });

renderPlayers();
renderTickets();
updateSessionDisplay();
playIntro();
