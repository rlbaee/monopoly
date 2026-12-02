const ROOM_KEY = 'monopoly-active';
const SUPABASE_URL = 'https://srcvvnkfumcqpzcbvgoh.supabase.co';
const SUPABASE_KEY = 'sb_publishable_JVrxb5WapL61UkZ1XEMLFw_6TwSmSHU';
const $ = selector => document.querySelector(selector);
const state = {
  client: window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY),
  user: null,
  userId: null,
  room: null,
  channel: null,
  dialogKind: null,
  busy: false,
  toastTimer: null
};

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money = value => '$' + new Intl.NumberFormat('en-US', {maximumFractionDigits:0}).format(Number(value)||0);
const toast = message => {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => element.classList.remove('show'), 2600);
};
const getName = user => {
  const stored = user?.user_metadata?.username;
  if (stored) return stored;
  const localPart = (user?.email || 'Игрок').split('@')[0].replace(/[._+-]+/g, ' ').trim();
  return (localPart.length >= 2 ? localPart : 'Игрок').slice(0, 18);
};
const roomCode = () => Math.random().toString(36).slice(2, 8).toUpperCase();

function showAuth(session) {
  state.user = session?.user || null;
  state.userId = state.user?.id || null;
  const signedIn = Boolean(state.user);
  if (signedIn) {
    const name = getName(state.user);
    $('#username').value = state.user.email || '';
    $('#auth-label').textContent = `Вы вошли как ${name}`;
    $('#profile-button').textContent = name.slice(0, 1).toUpperCase();
    $('#auth-actions').classList.add('hidden');
    $('.password-field').classList.add('hidden');
    $('#auth-state').classList.remove('hidden');
    $('#room-actions').classList.remove('hidden');
    $('#profile-button').classList.remove('hidden');
  } else {
    state.room = null;
    $('#auth-actions').classList.remove('hidden');
    $('.password-field').classList.remove('hidden');
    $('#auth-state').classList.add('hidden');
    $('#room-actions').classList.add('hidden');
    $('#profile-button').classList.add('hidden');
  }
}

function render() {
  const room = state.room;
  if (!room) return;
  const players = room.players || [];
  const me = players.find(player => player.userId === state.userId);
  if (!me) {
    toast('Твой аккаунт не найден в этой комнате.');
    return;
  }
  $('#room-title').textContent = room.title || 'Банк комнаты';
  $('#room-code-view').textContent = room.code;
  $('#my-balance').textContent = money(me.money);
  $('#my-avatar').textContent = getName(state.user).slice(0, 1).toUpperCase();
  $('#connection-label').textContent = 'Общий банк онлайн';
  $('#player-count').textContent = `${players.length} ${players.length === 1 ? 'участник' : players.length < 5 ? 'участника' : 'участников'}`;
  const others = players.filter(player => player.userId !== state.userId);
  $('#recipient').innerHTML = others.length
    ? others.map(player => `<option value="${esc(player.userId)}">${esc(player.name)}</option>`).join('')
    : '<option value="">Пока нет других игроков</option>';
  $('#transfer-button').disabled = others.length === 0 || state.busy;
  $('#request-button').disabled = others.length === 0 || state.busy;
  $('#request-recipient').innerHTML = others.map(player => `<option value="${esc(player.userId)}">${esc(player.name)}</option>`).join('');
  $('#players-list').innerHTML = players.map(player => `
    <div class="player-row ${player.userId === state.userId ? 'is-you' : ''}">
      <div class="player-avatar">${esc((player.name || '?').slice(0,1).toUpperCase())}</div>
      <div class="player-info"><div class="player-name">${esc(player.name)}${player.userId === state.userId ? ' <span>вы</span>' : ''}</div><div class="player-meta">Баланс</div></div>
      <strong class="player-balance">${money(player.money)}</strong>
    </div>`).join('');
  const history = (room.log || []).slice(0, 30);
  $('#activity-list').innerHTML = history.map(item => `
    <div class="history-row"><span class="history-mark ${item.kind === 'receive' ? 'positive' : item.kind === 'return' ? 'negative' : 'transfer'}">${item.kind === 'receive' ? '+' : item.kind === 'return' ? '−' : '↗'}</span><div class="history-copy"><div>${esc(item.text)}</div><time>${esc(item.time || '')}</time></div><strong class="history-amount">${item.amount ? money(item.amount) : ''}</strong></div>`).join('') || '<div class="empty-state">Операций пока нет.</div>';
  const requests = (room.requests || []).filter(request => request.to === state.userId && request.status === 'pending');
  $('#requests-card').classList.toggle('hidden', requests.length === 0);
  $('#requests-list').innerHTML = requests.map(request => `<div class="request-row"><div><strong>${esc(playerName(players, request.from))}</strong><span>просит ${money(request.amount)}</span></div><div class="request-actions"><button class="request-accept" data-pay-request="${esc(request.id)}">Оплатить</button><button class="request-decline" data-decline-request="${esc(request.id)}" aria-label="Отклонить запрос">×</button></div></div>`).join('');
}

function playerName(players, id) { return players.find(player => player.userId === id)?.name || 'Игрок'; }

function showBank() {
  $('#lobby').classList.add('hidden');
  $('#bank').classList.remove('hidden');
  localStorage.setItem(ROOM_KEY, state.room.code);
  render();
}

function subscribeRoom() {
  if (!state.room || !state.client) return;
  if (state.channel) state.client.removeChannel(state.channel);
  state.channel = state.client.channel('bank-' + state.room.id)
    .on('postgres_changes', {event:'UPDATE', schema:'public', table:'rooms', filter:`id=eq.${state.room.id}`}, payload => {
      if (payload.new?.game_state) {
        state.room = {...payload.new.game_state, id:payload.new.id, code:payload.new.code};
        render();
      }
    })
    .subscribe(status => {
      if (status === 'SUBSCRIBED') $('#connection-label').textContent = 'Общий банк онлайн';
    });
}

async function createRoom() {
  if (!state.client || !state.userId) return toast('Сначала войди в аккаунт.');
  const code = roomCode();
  const name = getName(state.user);
  const player = {name, userId:state.userId, money:1500};
  const roomState = {title:'Банк · ' + name, players:[player], log:[], created:Date.now()};
  const {data,error} = await state.client.rpc('create_room', {p_room_code:code, p_title:roomState.title, p_state:roomState});
  if (error) return toast('Не удалось создать комнату: ' + error.message);
  state.room = {...data.game_state, id:data.id, code:data.code};
  subscribeRoom();
  showBank();
}

async function joinRoom() {
  if (!state.client || !state.userId) return toast('Сначала войди в аккаунт.');
  const code = $('#room-code').value.trim().toUpperCase();
  if (code.length !== 6) return toast('Введи шестизначный код комнаты.');
  const player = {name:getName(state.user), userId:state.userId, money:1500};
  const {data,error} = await state.client.rpc('join_room', {p_room_code:code, p_player:player});
  if (error) return toast('Не удалось присоединиться: ' + error.message);
  state.room = {...data.game_state, id:data.id, code:data.code};
  subscribeRoom();
  showBank();
}

async function transact(kind, amount, recipientId = null, requestId = null) {
  if (!state.room || !state.client || state.busy) return;
  const value = Number(amount);
  if (!Number.isSafeInteger(value) || value <= 0) return toast('Введи сумму больше нуля.');
  if (kind === 'transfer' && !recipientId) return toast('Выбери игрока для перевода.');
  state.busy = true;
  render();
  const {data,error} = await state.client.rpc('bank_transaction', {
    p_room_id:state.room.id,
    p_kind:kind,
    p_amount:value,
    p_recipient_id:recipientId,
    p_request_id:requestId || (kind === 'request' ? crypto.randomUUID() : null)
  });
  state.busy = false;
  if (error) {
    render();
    return toast(error.message.includes('Недостаточно') ? 'Недостаточно денег на балансе.' : 'Операция не прошла: ' + error.message);
  }
  state.room = {...data.game_state, id:data.id, code:data.code};
  render();
  $('#money-dialog').close();
  $('#transfer-amount').value = '';
  toast(kind === 'request' ? 'Запрос отправлен.' : 'Готово. Баланс обновлён у всех в комнате.');
}

function openMoneyDialog(kind) {
  state.dialogKind = kind;
  const isRequest = kind === 'request';
  const receive = kind === 'receive';
  $('#request-person').classList.toggle('hidden', !isRequest);
  $('#dialog-eyebrow').textContent = isRequest ? 'ЗАПРОС ДЕНЕГ' : receive ? 'ИЗ БАНКА' : 'В БАНК';
  $('#dialog-title').textContent = isRequest ? 'Запросить деньги' : receive ? 'Взять из банка' : 'Вернуть в банк';
  $('#dialog-copy').textContent = isRequest ? 'Игрок увидит запрос и сможет оплатить его одним нажатием.' : receive ? 'Сумма будет добавлена к твоему балансу.' : 'Сумма будет списана с твоего баланса.';
  $('#confirm-money').textContent = isRequest ? 'Отправить запрос' : receive ? 'Взять' : 'Вернуть';
  $('#dialog-amount').value = '';
  $('#money-dialog').showModal();
  $('#dialog-amount').focus();
}

async function auth(mode) {
  if (!state.client) return toast('Не удалось загрузить сервис. Обнови страницу.');
  const email = $('#username').value.trim();
  const password = $('#password').value;
  if (!email || !password) return toast('Введи email и пароль.');
  const response = mode === 'login'
    ? await state.client.auth.signInWithPassword({email,password})
    : await state.client.auth.signUp({email,password,options:{data:{username:getName({email})}}});
  if (response.error) return toast('Ошибка входа: ' + response.error.message);
  if (mode === 'register' && !response.data.session) toast('Аккаунт создан. Если появится запрос, подтверди email и войди.');
}

async function leaveRoom() {
  if (state.channel && state.client) await state.client.removeChannel(state.channel);
  state.channel = null;
  state.room = null;
  localStorage.removeItem(ROOM_KEY);
  $('#bank').classList.add('hidden');
  $('#lobby').classList.remove('hidden');
  $('#room-code').value = '';
  $('#connection-label').textContent = 'Общий банк';
}

$('#login-button').addEventListener('click', () => auth('login'));
$('#register-button').addEventListener('click', () => auth('register'));
$('#password').addEventListener('keydown', event => {if (event.key === 'Enter') auth('login');});
$('#create-room').addEventListener('click', createRoom);
$('#join-room').addEventListener('click', joinRoom);
$('#room-code').addEventListener('keydown', event => {if (event.key === 'Enter') joinRoom();});
$('#receive-button').addEventListener('click', () => openMoneyDialog('receive'));
$('#return-button').addEventListener('click', () => openMoneyDialog('return'));
$('#confirm-money').addEventListener('click', event => {
  event.preventDefault();
  const to = state.dialogKind === 'request' ? $('#request-recipient').value : null;
  transact(state.dialogKind, $('#dialog-amount').value, to);
});
$('#transfer-button').addEventListener('click', () => transact('transfer', $('#transfer-amount').value, $('#recipient').value));
$('#request-button').addEventListener('click', () => openMoneyDialog('request'));
$('#requests-list').addEventListener('click', event => {
  const pay = event.target.closest('[data-pay-request]');
  const decline = event.target.closest('[data-decline-request]');
  if (pay) {
    const request = (state.room.requests || []).find(item => item.id === pay.dataset.payRequest);
    if (request) transact('pay_request', request.amount, request.from, request.id);
  }
  if (decline) transact('reject_request', 1, null, decline.dataset.declineRequest);
});
$('#transfer-amount').addEventListener('keydown', event => {if (event.key === 'Enter') $('#transfer-button').click();});
$('#share-room').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(state.room.code); toast('Код комнаты скопирован.'); }
  catch { toast('Код комнаты: ' + state.room.code); }
});
$('#exit-room').addEventListener('click', leaveRoom);
$('#logout-button').addEventListener('click', async () => {
  if (state.room) await leaveRoom();
  await state.client.auth.signOut();
  showAuth(null);
});
$('#profile-button').addEventListener('click', async () => {
  if (state.room) await leaveRoom();
  await state.client.auth.signOut();
  showAuth(null);
});

if (state.client) {
  state.client.auth.getSession().then(async ({data}) => {
    showAuth(data.session);
    const savedCode = localStorage.getItem(ROOM_KEY);
    if (data.session && savedCode) {
      $('#room-code').value = savedCode;
      await joinRoom();
    }
  });
  state.client.auth.onAuthStateChange((_event, session) => showAuth(session));
}

