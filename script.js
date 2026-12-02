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
      previous: Math.max(0, Math.round(Number(player.previous) || 0))
    }))
  : starterNames.map((name, index) => ({ id: index + 1, name, counts: denominations.map(() => 0), previous: 0 }));
const tickets = Array.isArray(savedState?.tickets)
  ? savedState.tickets.map((ticket, index) => ({
      id: Number(ticket.id) || index + 1,
      name: String(ticket.name ?? 'Ticket'),
      playerId: ticket.playerId == null ? null : Number(ticket.playerId),
      quantity: Math.max(0, Math.floor(Number(ticket.quantity) || 0)),
      price: Math.max(0, Math.round(Number(ticket.price) || 0))
    }))
  : [];
let nextPlayerId = Math.max(0, ...players.map((player) => player.id)) + 1;
let nextTicketId = Math.max(0, ...tickets.map((ticket) => ticket.id)) + 1;

const rows = document.getElementById('playerRows');
const ticketRows = document.getElementById('ticketRows');
const pounds = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const formatMoney = (pence) => pounds.format(pence / 100);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function saveState() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ players, tickets }));
  } catch {
    // The tracker remains usable if browser storage is unavailable.
  }
}

function rowMarkup(player) {
  const countLabels = ['Red / Gray', 'Gold', 'Chrome', 'Black', 'Orange', 'Light blue', 'Yellow', 'Silver + stars'];
  const countInputs = denominations.map((_, index) => `
    <td data-label="${countLabels[index]}"><input class="count-input" type="number" min="0" step="1" value="${player.counts[index]}" data-count="${index}" aria-label="${escapeHtml(player.name)} chip count"></td>
  `).join('');
  return `
    <tr data-player-id="${player.id}">
      <th scope="row"><input class="name-input" type="text" value="${escapeHtml(player.name)}" aria-label="Player name"></th>
      ${countInputs}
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
      <button class="remove-ticket" type="button" aria-label="Remove ${escapeHtml(ticket.name)}">×</button>
    </article>
  `;
}

function renderPlayers() {
  rows.innerHTML = players.map(rowMarkup).join('');
  updateTotals();
}

function renderTickets() {
  ticketRows.innerHTML = tickets.map(ticketMarkup).join('');
  document.getElementById('emptyTickets').hidden = tickets.length > 0;
  updateTicketTotals();
}

function refreshTicketPlayerOptions() {
  ticketRows.querySelectorAll('[data-ticket-field="player"]').forEach((select) => {
    const selectedId = Number(select.value) || null;
    select.innerHTML = playerOptions(selectedId);
    if (selectedId && players.some((player) => player.id === selectedId)) select.value = selectedId;
  });
}

function updateTotals() {
  let allRound = 0;
  let allSessionProfitLoss = 0;
  let allRunning = 0;
  players.forEach((player) => {
    const row = rows.querySelector(`[data-player-id="${player.id}"]`);
    if (!row) return;
    const round = player.counts.reduce((sum, count, index) => sum + count * denominations[index], 0);
    const sessionProfitLoss = round - player.previous;
    const running = round + player.previous;
    const profitLossCell = row.querySelector('.session-profit-loss');
    profitLossCell.textContent = formatMoney(sessionProfitLoss);
    profitLossCell.classList.toggle('profit', sessionProfitLoss > 0);
    profitLossCell.classList.toggle('loss', sessionProfitLoss < 0);
    row.querySelector('.round-total').textContent = formatMoney(round);
    row.querySelector('.player-running-total').textContent = formatMoney(running);
    allRound += round;
    allSessionProfitLoss += sessionProfitLoss;
    allRunning += running;
  });
  const allProfitLossCell = document.getElementById('allSessionProfitLoss');
  allProfitLossCell.textContent = formatMoney(allSessionProfitLoss);
  allProfitLossCell.classList.toggle('profit', allSessionProfitLoss > 0);
  allProfitLossCell.classList.toggle('loss', allSessionProfitLoss < 0);
  document.getElementById('allRoundTotal').textContent = formatMoney(allRound);
  document.getElementById('allRunningTotal').textContent = formatMoney(allRunning);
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

rows.addEventListener('click', (event) => {
  const button = event.target.closest('.remove-player');
  if (!button) return;
  const row = button.closest('tr');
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
      previous: Math.max(0, Math.round(Number(player.previous) || 0))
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

document.getElementById('addPlayer').addEventListener('click', () => {
  players.push({ id: nextPlayerId++, name: `Player ${players.length + 1}`, counts: denominations.map(() => 0), previous: 0 });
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

renderPlayers();
renderTickets();
