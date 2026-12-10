const ADMIN_PIN = '99756684';
const denominations = [2, 6, 10, 20, 50, 100, 500, 1000];
const starterNames = ['Toby', 'Eddie', 'Maksym', 'Nathan', 'Sam', 'Oscar', 'Elliot', 'Seth', 'Nick', 'Henry'];
const storageKey = 'casino-chip-counter-state-v1:local';
const savedState = (() => {
  try {
    return JSON.parse(localStorage.getItem(storageKey) || localStorage.getItem('casino-chip-counter-state-v1') || 'null');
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
      cashAdjustmentPence: Math.round(Number(player.cashAdjustmentPence) || 0),
      rouletteAdjustmentPence: Math.round(Number(player.rouletteAdjustmentPence) || 0),
      strikeCount: Math.min(2, Math.max(0, Math.floor(Number(player.strikeCount) || 0)))
    }))
  : starterNames.map((name, index) => ({ id: index + 1, name, counts: denominations.map(() => 0), previous: 0, rouletteAdjustmentPence: 0, strikeCount: 0 }));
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

let currentUser = null;
let adminUnlocked = false;
let introTimer;
let dustAnimationFrame;
let viewOnly = true;
let pachinkoDropping = false;
let rouletteSpinning = false;
let rouletteSelection = null;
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
    localStorage.setItem(storageKey, data);
  } catch {
    setAuthMessage('Could not save data in this browser.', 'error');
  }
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
        rouletteAdjustmentPence: Math.round(Number(player.rouletteAdjustmentPence) || 0),
    strikeCount: Math.min(2, Math.max(0, Math.floor(Number(player.strikeCount) || 0)))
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
          <div class="strike-controls"><span class="strike-count" aria-live="polite">Strikes ${player.strikeCount || 0}/3</span><button class="add-strike" type="button" aria-label="Add a strike for ${escapeHtml(player.name)}">＋ Strike</button></div>
        </div>
      </th>
      <td class="total-cell debt-cell" data-label="Debt"><input class="debt-input" type="number" min="0" step="0.01" value="${((player.debtPence || 0) / 100).toFixed(2)}" aria-label="${escapeHtml(player.name)} debt in pounds"></td>
      <td class="money-action-cell" data-label="Add money"><div><input class="money-action-input" type="number" min="0.01" step="0.01" placeholder="£0.00" aria-label="Amount to add for ${escapeHtml(player.name)}"><button class="money-action-button" type="button" data-money-action="add" aria-label="Add money for ${escapeHtml(player.name)}">Add</button></div></td>
      <td class="money-action-cell" data-label="Take out"><div><input class="money-action-input" type="number" min="0.01" step="0.01" placeholder="£0.00" aria-label="Amount to take out for ${escapeHtml(player.name)}"><button class="money-action-button" type="button" data-money-action="take" aria-label="Take money out for ${escapeHtml(player.name)}">Take</button></div></td>
      ${countInputs}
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
  return adminUnlocked
    || currentUser?.id === 'local-admin'
    || metadata?.role === 'admin'
    || metadata?.is_admin === true
    || (Array.isArray(metadata?.roles) && metadata.roles.includes('admin'));
}

function applyViewMode() {
  appShell.classList.toggle('view-only', viewOnly);
  updateRouletteControls();
  updatePachinkoControls();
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
  document.getElementById('chipExchangeForm').hidden = viewOnly;
  document.getElementById('signOut').hidden = !currentUser;
  rows.querySelectorAll('input, button').forEach((control) => { control.disabled = viewOnly; });
  rows.querySelectorAll('.name-input').forEach((input) => { input.disabled = viewOnly; });
  rows.querySelectorAll('.money-action-button').forEach((button) => { button.disabled = viewOnly; });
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
    document.getElementById('authPin').focus();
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

function activateAppTab(activeTab) {
  const tabs = [
    { button: 'trackerTabButton', panel: 'trackerTab' },
    { button: 'rouletteTabButton', panel: 'rouletteTab' },
    { button: 'pachinkoTabButton', panel: 'pachinkoTab' }
  ];
  tabs.forEach(({ button, panel }) => {
    const selected = button === activeTab;
    document.getElementById(panel).hidden = !selected;
    document.getElementById(button).setAttribute('aria-selected', String(selected));
  });
}
document.getElementById('trackerTabButton').addEventListener('click', () => activateAppTab('trackerTabButton'));
document.getElementById('rouletteTabButton').addEventListener('click', () => activateAppTab('rouletteTabButton'));
document.getElementById('pachinkoTabButton').addEventListener('click', () => activateAppTab('pachinkoTabButton'));

function updateChipExchangePlayerOptions() {
  const select = document.getElementById('chipExchangePlayer');
  const selectedId = Number(select.value) || players[0]?.id;
  select.innerHTML = players.length
    ? players.map((player) => `<option value="${player.id}">${escapeHtml(player.name || 'Unnamed player')}</option>`).join('')
    : '<option value="">No players</option>';
  if (players.some((player) => player.id === selectedId)) select.value = selectedId;
  select.disabled = !players.length || viewOnly;
  document.getElementById('chipExchangeAmount').disabled = !players.length || viewOnly;
  document.querySelector('#chipExchangeForm button').disabled = !players.length || viewOnly;
}

function updateRoulettePlayerOptions() {
  const select = document.getElementById('roulettePlayer');
  const selectedId = Number(select.value) || players[0]?.id;
  select.innerHTML = players.length
    ? players.map((player) => `<option value="${player.id}">${escapeHtml(player.name || 'Unnamed player')}</option>`).join('')
    : '<option value="">No players</option>';
  if (players.some((player) => player.id === selectedId)) select.value = selectedId;
  select.disabled = !players.length || rouletteSpinning;
  updateRouletteControls();
}

function updatePachinkoPlayerOptions() {
  const select = document.getElementById('pachinkoPlayer');
  const selectedId = Number(select.value) || players[0]?.id;
  select.innerHTML = players.length
    ? players.map((player) => `<option value="${player.id}">${escapeHtml(player.name || 'Unnamed player')}</option>`).join('')
    : '<option value="">No players</option>';
  if (players.some((player) => player.id === selectedId)) select.value = selectedId;
  select.disabled = !players.length;
  updatePachinkoControls();
}

function getPlayerBalance(player) {
  return player
    ? player.counts.reduce((sum, count, index) => sum + count * denominations[index], 0) + player.previous + (player.cashAdjustmentPence || 0) + player.rouletteAdjustmentPence - player.debtPence
    : 0;
}

function changePlayerFunds(player, amountPence) {
  let remaining = Math.abs(amountPence);
  const sign = Math.sign(amountPence);
  if (!sign) return;

  for (let index = denominations.length - 1; index >= 0; index -= 1) {
    if (sign > 0) {
      const chips = Math.floor(remaining / denominations[index]);
      player.counts[index] += chips;
      remaining -= chips * denominations[index];
    } else {
      const chips = Math.min(player.counts[index], Math.floor(remaining / denominations[index]));
      player.counts[index] -= chips;
      remaining -= chips * denominations[index];
    }
  }
  player.cashAdjustmentPence = (player.cashAdjustmentPence || 0) + sign * remaining;
  const row = rows.querySelector(`[data-player-id="${player.id}"]`);
  row?.querySelectorAll('.count-input').forEach((input) => {
    input.value = player.counts[Number(input.dataset.count)];
  });
}

function settleGameBalance() {
  updateTotals();
  saveState();
}

function updateRouletteControls() {
  const player = players.find((item) => item.id === Number(document.getElementById('roulettePlayer').value));
  const balance = getPlayerBalance(player);
  document.getElementById('rouletteBalance').textContent = formatMoney(balance);
  document.getElementById('rouletteDebtNotice').hidden = !player || player.debtPence <= 0;
  const wager = Math.round(Number(document.getElementById('rouletteWager').value) * 100);
  const disabled = !isAdmin() || !player || player.debtPence > 0 || rouletteSpinning;
  document.getElementById('spinRoulette').disabled = disabled || !rouletteSelection || !Number.isFinite(wager) || wager < 1 || wager > balance;
  document.getElementById('spinRoulette').title = !isAdmin()
    ? 'Unlock admin controls to spin Roulette.'
    : player?.debtPence > 0 ? 'This player has outstanding debt.'
      : wager > balance ? 'The wager is higher than the available balance.' : '';
  document.getElementById('roulettePlayer').disabled = !player || rouletteSpinning;
  document.getElementById('rouletteWager').disabled = !player || player.debtPence > 0 || rouletteSpinning;
  document.querySelectorAll('[data-roulette-chip], #clearRouletteWager, [data-roulette-bet]').forEach((button) => {
    button.disabled = !player || player.debtPence > 0 || rouletteSpinning;
  });
}

function updatePachinkoControls() {
  const player = players.find((item) => item.id === Number(document.getElementById('pachinkoPlayer').value));
  const balance = getPlayerBalance(player);
  document.getElementById('pachinkoBalance').textContent = formatMoney(balance);
  document.getElementById('pachinkoDebtNotice').hidden = !player || player.debtPence <= 0;
  const disabled = !isAdmin() || !player || player.debtPence > 0 || pachinkoDropping;
  document.getElementById('dropPachinkoBall').disabled = disabled;
  document.getElementById('pachinkoWager').disabled = !player || player.debtPence > 0 || pachinkoDropping;
  document.querySelectorAll('[data-pachinko-chip], #clearPachinkoWager').forEach((button) => {
    button.disabled = !player || player.debtPence > 0 || pachinkoDropping;
  });
}

document.getElementById('roulettePlayer').addEventListener('change', updateRouletteControls);
document.getElementById('rouletteWager').addEventListener('input', updateRouletteControls);
document.querySelectorAll('[data-roulette-chip]').forEach((button) => {
  button.addEventListener('click', () => {
    const input = document.getElementById('rouletteWager');
    const current = Math.max(0, Math.round((Number(input.value) || 0) * 100));
    input.value = ((current + Number(button.dataset.rouletteChip)) / 100).toFixed(2);
    updateRouletteControls();
  });
});
document.getElementById('clearRouletteWager').addEventListener('click', () => {
  document.getElementById('rouletteWager').value = '0.00';
  updateRouletteControls();
});

document.getElementById('rouletteNumbers').innerHTML = Array.from({ length: 36 }, (_, index) => {
  const number = index + 1;
  const redNumbers = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
  const color = redNumbers.includes(number) ? 'roulette-red' : 'roulette-black';
  return `<button class="roulette-bet-choice ${color}" type="button" data-roulette-bet="number:${number}" aria-pressed="false">${number}</button>`;
}).join('');

document.querySelector('.roulette-board-wrap').addEventListener('click', (event) => {
  const button = event.target.closest('[data-roulette-bet]');
  if (!button || rouletteSpinning) return;
  rouletteSelection = button.dataset.rouletteBet;
  document.querySelectorAll('[data-roulette-bet]').forEach((choice) => {
    choice.setAttribute('aria-pressed', String(choice === button));
  });
  const names = { red: 'Red', black: 'Black', even: 'Even', odd: 'Odd', low: '1–18', high: '19–36' };
  document.getElementById('rouletteSelection').textContent = rouletteSelection.startsWith('number:')
    ? `Number ${rouletteSelection.split(':')[1]} (35:1)`
    : `${names[rouletteSelection]} (1:1)`;
  updateRouletteControls();
});

document.getElementById('spinRoulette').addEventListener('click', () => {
  const player = players.find((item) => item.id === Number(document.getElementById('roulettePlayer').value));
  const wager = Math.round(Number(document.getElementById('rouletteWager').value) * 100);
  const message = document.getElementById('rouletteMessage');
  if (!isAdmin()) {
    message.textContent = 'Unlock admin controls before spinning Roulette.';
    return;
  }
  if (!player || !rouletteSelection) {
    message.textContent = 'Choose a player and a bet before spinning.';
    return;
  }
  if (player.debtPence > 0) {
    message.textContent = 'This player has outstanding debt and cannot bet.';
    return;
  }
  if (!Number.isFinite(wager) || wager < 1 || wager > getPlayerBalance(player)) {
    message.textContent = 'Enter a wager of at least 1p within the available balance.';
    return;
  }

  const bet = rouletteSelection;
  const resultNumber = Math.floor(Math.random() * 37);
  const redNumbers = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
  const isRed = redNumbers.includes(resultNumber);
  let won = false;
  let payout = 0;
  if (bet.startsWith('number:')) {
    won = resultNumber === Number(bet.split(':')[1]);
    if (won) payout = wager * 36;
  } else {
    won = resultNumber !== 0 && (
      (bet === 'red' && isRed)
      || (bet === 'black' && !isRed)
      || (bet === 'even' && resultNumber % 2 === 0)
      || (bet === 'odd' && resultNumber % 2 === 1)
      || (bet === 'low' && resultNumber <= 18)
      || (bet === 'high' && resultNumber >= 19)
    );
    if (won) payout = wager * 2;
  }

  rouletteSpinning = true;
  changePlayerFunds(player, -wager);
  settleGameBalance();
  updateRouletteControls();
  const wheel = document.getElementById('rouletteWheel');
  const resultDisplay = document.getElementById('rouletteResultNumber');
  resultDisplay.textContent = '…';
  resultDisplay.className = '';
  wheel.classList.remove('is-spinning');
  void wheel.offsetWidth;
  wheel.classList.add('is-spinning');
  message.textContent = 'The wheel is spinning…';
  const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 3600;
  setTimeout(() => {
    wheel.classList.remove('is-spinning');
    rouletteSpinning = false;
    if (payout > 0) changePlayerFunds(player, payout);
    const color = resultNumber === 0 ? 'green' : isRed ? 'red' : 'black';
    resultDisplay.textContent = String(resultNumber);
    resultDisplay.className = `result-${color}`;
    const net = payout - wager;
    message.textContent = won
      ? `${player.name || 'Player'} won ${formatMoney(net)} — ${formatMoney(payout)} returned to their balance.`
      : `${player.name || 'Player'} lost ${formatMoney(wager)}.`;
    const history = document.getElementById('rouletteHistory');
    if (history.querySelector('li')?.textContent === 'No spins yet.') history.innerHTML = '';
    const entry = document.createElement('li');
    entry.textContent = `${player.name || 'Player'} · ${formatMoney(wager)} on ${bet.startsWith('number:') ? `number ${bet.split(':')[1]}` : bet} · ${resultNumber} ${color} · ${won ? `won ${formatMoney(net)}` : `lost ${formatMoney(wager)}`}`;
    history.prepend(entry);
    while (history.children.length > 8) history.lastElementChild.remove();
    settleGameBalance();
    updateRouletteControls();
  }, duration);
});

document.getElementById('pachinkoPlayer').addEventListener('change', updatePachinkoControls);

document.querySelectorAll('[data-pachinko-chip]').forEach((button) => {
  button.addEventListener('click', () => {
    const input = document.getElementById('pachinkoWager');
    const current = Math.max(0, Math.round((Number(input.value) || 0) * 100));
    input.value = ((current + Number(button.dataset.pachinkoChip)) / 100).toFixed(2);
  });
});
document.getElementById('clearPachinkoWager').addEventListener('click', () => {
  document.getElementById('pachinkoWager').value = '0.00';
});
document.getElementById('dropPachinkoBall').addEventListener('click', () => {
  const player = players.find((item) => item.id === Number(document.getElementById('pachinkoPlayer').value));
  const wager = Math.round(Number(document.getElementById('pachinkoWager').value) * 100);
  const result = document.getElementById('pachinkoResult');
  if (!isAdmin()) {
    result.textContent = 'Only admins can play Pachinko.';
    return;
  }
  if (!player) {
    result.textContent = 'Select a player before playing.';
    return;
  }
  if (player.debtPence > 0) {
    result.textContent = 'This player has outstanding debt and cannot play.';
    return;
  }
  if (!Number.isFinite(wager) || wager < 1) {
    result.textContent = 'The minimum wager is 1p.';
    return;
  }
  if (wager > getPlayerBalance(player)) {
    result.textContent = `Not enough balance. ${formatMoney(Math.max(0, getPlayerBalance(player)))} available.`;
    return;
  }

  const prizeSlots = [10, 0.5, 1, 2, 5, 2, 5, 2, 1, 0.5, 10];
  const weights = [1, 80, 45, 18, 8, 3, 8, 18, 45, 80, 1];
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  let draw = Math.random() * totalWeight;
  let slotIndex = 0;
  for (; slotIndex < weights.length - 1; slotIndex += 1) {
    draw -= weights[slotIndex];
    if (draw < 0) break;
  }
  const multiplier = prizeSlots[slotIndex];
  const payout = Math.round(wager * multiplier);
  const balanceChange = payout - wager;
  changePlayerFunds(player, -wager);
  settleGameBalance();
  pachinkoDropping = true;
  const machine = document.querySelector('.pachinko-machine');
  const pegField = machine.querySelector('.pachinko-pegs');
  while (pegField.children.length < 72) pegField.appendChild(document.createElement('i'));
  machine.style.setProperty('--pachinko-target-x', `${((slotIndex + 0.5) / prizeSlots.length) * 100}%`);
  machine.classList.remove('is-dropping');
  void machine.offsetWidth;
  machine.classList.add('is-dropping');
  result.textContent = 'The ball is bouncing…';
  updatePachinkoControls();
  const dropDuration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 2400;
  setTimeout(() => {
    machine.classList.remove('is-dropping');
    pachinkoDropping = false;
    if (payout > 0) changePlayerFunds(player, payout);
    const netText = balanceChange >= 0 ? `won ${formatMoney(balanceChange)}` : `lost ${formatMoney(-balanceChange)}`;
    result.textContent = `${player.name || 'Player'} landed on ${multiplier}× — ${netText}.`;
    const history = document.getElementById('pachinkoHistory');
    if (history.querySelector('li')?.textContent === 'No drops yet.') history.innerHTML = '';
    const entry = document.createElement('li');
    entry.textContent = `${player.name || 'Player'} · ${formatMoney(wager)} wager · ${multiplier}× · ${netText}`;
    history.prepend(entry);
    while (history.children.length > 8) history.lastElementChild.remove();
    settleGameBalance();
  }, dropDuration);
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
    const chipValue = player.counts.reduce((sum, count, index) => sum + count * denominations[index], 0);
    const round = chipValue + (player.cashAdjustmentPence || 0) + player.rouletteAdjustmentPence;
    const sessionProfitLoss = round - player.previous;
    const debt = player.debtPence || 0;
    const running = round + player.previous - debt;
    const debtInput = row.querySelector('.debt-input');
    if (document.activeElement !== debtInput) debtInput.value = (debt / 100).toFixed(2);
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
  updateChipExchangePlayerOptions();
  updateRoulettePlayerOptions();
  updatePachinkoPlayerOptions();
  updateRouletteControls();
  updatePachinkoControls();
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

function applyMoneyAction(row, action) {
  const player = players.find((item) => item.id === Number(row.dataset.playerId));
  if (!player || viewOnly) return;
  const inputs = [...row.querySelectorAll('.money-action-input')];
  const input = action === 'add' ? inputs[0] : inputs[1];
  const amount = Math.round(Number(input.value) * 100);
  input.setCustomValidity('');
  if (!Number.isFinite(amount) || amount < 1) {
    input.setCustomValidity('Enter an amount of at least £0.01.');
    input.reportValidity();
    return;
  }
  if (action === 'take') {
    const available = getPlayerBalance(player);
    if (amount > available) {
      input.setCustomValidity(`Only ${formatMoney(Math.max(0, available))} is available to take out.`);
      input.reportValidity();
      return;
    }
  }
  let remaining = amount;
  for (let index = denominations.length - 1; index >= 0; index -= 1) {
    if (action === 'add') {
      const chipCount = Math.floor(remaining / denominations[index]);
      player.counts[index] += chipCount;
      remaining -= chipCount * denominations[index];
    } else {
      const chipCount = Math.min(player.counts[index], Math.floor(remaining / denominations[index]));
      player.counts[index] -= chipCount;
      remaining -= chipCount * denominations[index];
    }
  }
  player.cashAdjustmentPence = (player.cashAdjustmentPence || 0) + (action === 'add' ? remaining : -remaining);
  row.querySelectorAll('.count-input').forEach((countInput) => {
    countInput.value = player.counts[Number(countInput.dataset.count)];
  });
  inputs.forEach((field) => { field.value = ''; field.setCustomValidity(''); });
  updateTotals();
  saveState();
}

rows.addEventListener('keydown', (event) => {
  if (!event.target.classList.contains('money-action-input') || event.key !== 'Enter') return;
  event.preventDefault();
  const row = event.target.closest('tr');
  const action = event.target.closest('td')?.dataset.label === 'Add money' ? 'add' : 'take';
  applyMoneyAction(row, action);
});

rows.addEventListener('click', (event) => {
  const button = event.target.closest('.money-action-button');
  if (!button) return;
  applyMoneyAction(button.closest('tr'), button.dataset.moneyAction);
});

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
  } else if (input.classList.contains('debt-input')) {
    player.debtPence = Math.max(0, Math.round((Number(input.value) || 0) * 100));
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

     const strikeButton = event.target.closest('.add-strike');
   if (strikeButton) {
     if (viewOnly) return;
     player.strikeCount = (player.strikeCount || 0) + 1;
     const strikeCount = row.querySelector('.strike-count');
     if (player.strikeCount >= 3) {
       player.strikeCount = 0;
       changePlayerFunds(player, -100);
       strikeCount.textContent = '£1 penalty applied';
     } else {
       strikeCount.textContent = `Strikes ${player.strikeCount}/3`;
     }
     updateTotals();
     saveState();
     return;
   }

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
       cashAdjustmentPence: Math.round(Number(player.cashAdjustmentPence) || 0),
       rouletteAdjustmentPence: Math.round(Number(player.rouletteAdjustmentPence) || 0),
       strikeCount: Math.min(2, Math.max(0, Math.floor(Number(player.strikeCount) || 0)))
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

document.getElementById('chipExchangeForm').addEventListener('submit', (event) => {
  event.preventDefault();
  if (viewOnly) return;
  const player = players.find((item) => item.id === Number(document.getElementById('chipExchangePlayer').value));
  const amount = Math.round(Number(document.getElementById('chipExchangeAmount').value) * 100);
  if (!player || !Number.isFinite(amount) || amount < 0) return;
  if (amount % denominations[0] !== 0) {
    document.getElementById('chipExchangeAmount').setCustomValidity('Enter an amount in 2p increments.');
    document.getElementById('chipExchangeAmount').reportValidity();
    return;
  }
  document.getElementById('chipExchangeAmount').setCustomValidity('');
  let remaining = amount;
  player.counts = denominations.map((value) => {
    const count = Math.floor(remaining / value);
    remaining %= value;
    return count;
  });
  renderPlayers();
  saveState();
});
document.getElementById('chipExchangeAmount').addEventListener('input', (event) => {
  event.target.setCustomValidity('');
});

document.getElementById('addPlayer').addEventListener('click', () => {
  players.push({ id: nextPlayerId++, name: `Player ${players.length + 1}`, counts: denominations.map(() => 0), previous: 0, cashAdjustmentPence: 0, rouletteAdjustmentPence: 0, strikeCount: 0 });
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

document.getElementById('authForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const pin = document.getElementById('authPin').value;
  if (pin !== ADMIN_PIN) {
    setAuthMessage('That PIN is not correct.', 'error');
    return;
  }
  currentUser = { id: 'local-admin', app_metadata: { role: 'admin' } };
  adminUnlocked = true;
  viewOnly = false;
  authShell.hidden = true;
  appShell.hidden = false;
  document.getElementById('authPin').value = '';
  applyViewMode();
  setAuthMessage('Admin controls unlocked on this device.', 'success');
});

document.getElementById('signOut').addEventListener('click', () => {
  currentUser = null;
  adminUnlocked = false;
  viewOnly = true;
  applyViewMode();
});

document.addEventListener('pointermove', (event) => {
  document.documentElement.style.setProperty('--pointer-x', `${event.clientX}px`);
  document.documentElement.style.setProperty('--pointer-y', `${event.clientY}px`);
}, { passive: true });

renderPlayers();
renderTickets();
updateSessionDisplay();
playIntro();
