const STORE = 'friends-monopoly-v1';
const SUPABASE_URL = 'https://srcvvnkfumcqpzcbvgoh.supabase.co';
const SUPABASE_KEY = 'sb_publishable_JVrxb5WapL61UkZ1XEMLFw_6TwSmSHU';
const COLORS = ['#597a58','#bb765e','#7c8eaa','#bd9860','#82729d','#648d8a'];
const TOKENS = ['☕','🛋','🦞','🦆','🐈','🎸'];
const PROPERTIES = [
  {name:'Зубы Росса',price:200,rent:25,color:'#8caec4'},
  {name:'Пирсон с полицией',price:180,rent:22,color:'#8caec4'},
  {name:'Квартира 19',price:260,rent:32,color:'#d8bd74'},
  {name:'Все благодарности',price:200,rent:25,color:'#d8bd74'},
  {name:'Такси бабушки Фиби',price:240,rent:30,color:'#d8bd74'},
  {name:'Свадебные платья',price:160,rent:20,color:'#c58b9b'},
  {name:'Кот',price:140,rent:18,color:'#c58b9b'},
  {name:'Электричество Трибиани',price:150,rent:20,color:'#a2a27b'},
  {name:'Пляж',price:140,rent:18,color:'#a2a27b'},
  {name:'Квартира 20',price:260,rent:32,color:'#d8bd74'},
  {name:'Кухонный гарнитур',price:240,rent:30,color:'#b97c62'},
  {name:'Квартира Джо',price:280,rent:35,color:'#b97c62'},
  {name:'Пончик',price:200,rent:25,color:'#81a090'},
  {name:'Рейчел готовит',price:180,rent:22,color:'#81a090'},
  {name:'Центральная кофейня',price:220,rent:28,color:'#81a090'},
  {name:'Такси расслабления',price:240,rent:30,color:'#bb765e'},
  {name:'Такси Джо',price:220,rent:28,color:'#bb765e'},
  {name:'Квартира Моники',price:320,rent:40,color:'#786d9e'},
  {name:'Вечеринка Джо',price:280,rent:35,color:'#786d9e'},
  {name:'Ботинки Джо',price:260,rent:32,color:'#786d9e'},
  {name:'Гетцель',price:320,rent:40,color:'#d8bd74'},
  {name:'Квартира 14',price:300,rent:38,color:'#d8bd74'},
  {name:'Гараж',price:280,rent:35,color:'#8caec4'},
  {name:'Квартира 19',price:300,rent:38,color:'#8caec4'},
  {name:'Квартира 20',price:320,rent:40,color:'#8caec4'},
  {name:'Смена работы',price:240,rent:30,color:'#c58b9b'},
  {name:'Гель для волос',price:200,rent:25,color:'#c58b9b'},
  {name:'Росс и динозавры',price:260,rent:32,color:'#81a090'},
  {name:'Обезьяна Марсель',price:280,rent:35,color:'#81a090'},
  {name:'Трёхногий стол',price:300,rent:38,color:'#b97c62'},
];
// Approximate 40-square route: ten squares per side, with corners and event spaces.
const PROPERTY_ON_SPACE = new Map([1,3,5,6,8,9,11,12,13,14,15,16,18,19,21,23,24,25,26,27,28,29,31,32,34,35,37,39].map((space,index)=>[space,index]));
const CARD_SPACES = new Set([2,7,17,22,33,36]);
const $ = s => document.querySelector(s);
const state = {user:localStorage.getItem('friends-monopoly-user')||'',userId:null,room:null,pending:null,toastTimer:null,client:window.supabase?.createClient(SUPABASE_URL,SUPABASE_KEY),remote:false,channel:null};
function readRooms(){try{return JSON.parse(localStorage.getItem(STORE)||'{}')}catch{return {}}}
function writeRoom(){if(!state.room)return;if(state.remote){const {id,...game_state}=state.room;state.client.rpc('save_game',{p_room_id:id,p_state:game_state}).then(({error})=>{if(error)toast('Не удалось сохранить ход: '+error.message)});return}const all=readRooms();all[state.room.code]=state.room;localStorage.setItem(STORE,JSON.stringify(all));render()}
function code(){return Math.random().toString(36).slice(2,8).toUpperCase()}
function safe(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function money(n){return new Intl.NumberFormat('ru-RU').format(n)+' ₽'}
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>el.classList.remove('show'),2300)}
function log(text){state.room.log.unshift({text,time:new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})});state.room.log=state.room.log.slice(0,12)}
async function makeRoom(name){if(!state.client||!state.userId){toast('Сервис пока недоступен. Обнови страницу.');return}const id=code(),player={name,userId:state.userId,money:1500,pos:0,props:[],color:COLORS[0],token:TOKENS[0],jail:false};const initial={code:id,title:'Вечер у '+name,host:name,players:[player],turn:0,rolled:false,log:[],created:Date.now()};const {data,error}=await state.client.rpc('create_room',{p_room_code:id,p_title:initial.title,p_state:initial});if(error){toast('Не удалось создать комнату: '+error.message);return}state.remote=true;state.room={...data.game_state,id:data.id,code:data.code};subscribeRoom();showGame()}
async function enterRoom(id,name){if(!state.client||!state.userId){toast('Сначала войди в аккаунт.');return}const player={name,userId:state.userId,money:1500,pos:0,props:[],color:COLORS[Math.floor(Math.random()*(COLORS.length-1))+1],token:TOKENS[Math.floor(Math.random()*(TOKENS.length-1))+1],jail:false};const {data,error}=await state.client.rpc('join_room',{p_room_code:id,p_player:player});if(error){toast('Не удалось войти: '+error.message);return}state.remote=true;state.room={...data.game_state,id:data.id,code:data.code};subscribeRoom();showGame()}
function subscribeRoom(){if(state.channel)state.client.removeChannel(state.channel);state.channel=state.client.channel('room-'+state.room.id).on('postgres_changes',{event:'UPDATE',schema:'public',table:'rooms',filter:'id=eq.'+state.room.id},payload=>{if(payload.new?.game_state){state.room={...payload.new.game_state,id:payload.new.id,code:payload.new.code};render()}}).subscribe()}
function showGame(){if(!state.room)return;$('#lobby').classList.add('hidden');$('#game').classList.remove('hidden');$('#game-title').textContent=state.room.title;$('#room-code-view').textContent=state.room.code;$('#connection-label').textContent=state.remote?'Общая игра · онлайн':'Локальная партия';$('#add-player').classList.toggle('hidden',state.remote);localStorage.setItem('friends-monopoly-active',state.room.code);render()}
function isMyTurn(player){return player?.userId?player.userId===state.userId:player?.name===state.user}
function render(){const r=state.room;if(!r)return;const active=r.players[r.turn];$('#current-player').textContent=active?.name||'—';$('#turn-status').textContent=isMyTurn(active)?'Ваш ход':'Ход игрока';$('#roll-dice').disabled=!isMyTurn(active);$('#roll-dice').style.opacity=$('#roll-dice').disabled?'.5':'1';$('#roll-dice').innerHTML=r.rolled?'Передать ход <span>↗</span>':'Бросить кубики <span>↗</span>';$('#players-list').innerHTML=r.players.map((p,i)=>`<article class="player-card"><div class="player-token" style="background:${p.color}20;color:${p.color}">${p.token}</div><div class="player-info"><div class="player-name">${safe(p.name)}${p.name===r.host?' · банк':''}</div><div class="player-meta">${p.props.length} участков${i===r.turn?' · ходит':''}</div></div><div class="player-money">${money(p.money)}</div></article>`).join('');$('#bank-list').innerHTML=r.players.map(p=>`<div class="bank-row"><div class="bank-person"><i style="--token:${p.color}"></i>${safe(p.name)}</div><span class="bank-value">${money(p.money)}</span></div>`).join('');const owned=new Set(r.players.flatMap(p=>p.props));const available=PROPERTIES.map((p,i)=>({...p,index:i})).filter(p=>!owned.has(p.index));$('#properties-count').textContent=`${available.length} свободно`;$('#property-list').innerHTML=available.map(p=>`<div class="property-row"><div class="property-color" style="--prop:${p.color}"></div><div><div class="property-name">${safe(p.name)}</div><div class="property-rent">Аренда ${money(p.rent)}</div></div><div class="property-side"><span class="property-price">${money(p.price)}</span><button class="buy-button" data-buy="${p.index}" ${!isMyTurn(active)||!r.rolled||r.landIndex!==p.index||active.money<p.price?'disabled':''}>Купить</button></div></div>`).join('')||'<div class="empty-activity">Свободных участков не осталось.</div>';$('#activity-list').innerHTML=r.log.map(x=>`<div class="activity-item"><span class="activity-time">${safe(x.time)}</span><span class="activity-text">${safe(x.text)}</span></div>`).join('')||'<div class="empty-activity">Пока тихо. Бросайте кубики!</div>'}
function roll(){const r=state.room,p=r?.players[r.turn];if(!p||!isMyTurn(p)||r.rolled)return;const a=1+Math.floor(Math.random()*6),b=1+Math.floor(Math.random()*6),steps=a+b;$('#die-one').textContent=['⚀','⚁','⚂','⚃','⚄','⚅'][a-1];$('#die-two').textContent=['⚀','⚁','⚂','⚃','⚄','⚅'][b-1];const old=p.pos;p.pos=(p.pos+steps)%40;const propIndex=PROPERTY_ON_SPACE.get(p.pos);r.landIndex=propIndex??null;let msg=`${p.name} выбросил(а) ${a+b} и переместился(ась) на клетку ${p.pos+1}.`;if(old+steps>=40){p.money+=200;msg+=' Старт: +200 ₽.'}if(propIndex!==undefined){const landing=PROPERTIES[propIndex];const owner=r.players.find(q=>q.props.includes(propIndex));if(owner&&owner!==p){p.money-=landing.rent;owner.money+=landing.rent;msg+=` Аренда ${money(landing.rent)} игроку ${owner.name}.`}else if(!owner){msg+=` Здесь «${landing.name}» за ${money(landing.price)}.`}else{msg+=' Ваш участок.'}}else if(p.pos===10){msg+=' Вы на визите у Джо — отдыхай.'}else if(p.pos===20){msg+=' Свободная парковка. Можно выдохнуть.'}else if(p.pos===30){p.pos=10;msg+=' Пора в гости к Джо.'}else if(p.pos===4){p.money-=200;msg+=' Налог: −200 ₽.'}else if(p.pos===38){p.money-=100;msg+=' Непредвиденные расходы: −100 ₽.'}else if(CARD_SPACES.has(p.pos)){const draw=Math.random();if(draw<.5){p.money+=50;msg+=' Карта удачи: +50 ₽.'}else{p.money-=50;msg+=' Карта расходов: −50 ₽.'}}$('#landing-message').textContent=msg;r.rolled=true;log(msg);writeRoom()}
function buy(index){const r=state.room,p=r.players[r.turn],prop=PROPERTIES[index];if(!r.rolled||r.landIndex!==index||!isMyTurn(p)||p.money<prop.price)return;state.pending=index;$('#purchase-title').textContent='Купить участок?';$('#purchase-copy').textContent=`«${prop.name}» стоит ${money(prop.price)}. После покупки у тебя останется ${money(p.money-prop.price)}.`;$('#purchase-dialog').showModal()}
function confirmBuy(){if(state.pending===null)return;const r=state.room,p=r.players[r.turn],index=state.pending,prop=PROPERTIES[index];if(p.money<prop.price)return;p.money-=prop.price;p.props.push(index);log(`${p.name} купил(а) «${prop.name}» за ${money(prop.price)}`);state.pending=null;writeRoom();$('#landing-message').textContent=`«${prop.name}» теперь твой участок. Следующий игрок может бросать кубики.`}
function nextTurn(){const r=state.room;r.turn=(r.turn+1)%r.players.length;r.rolled=false;r.landIndex=null;$('#landing-message').textContent=`Теперь ходит ${r.players[r.turn].name}. Передай телефон или открой партию на своём устройстве.`;log(`Ход игрока ${r.players[r.turn].name}`);writeRoom()}
function usernameEmail(name){const bytes=new TextEncoder().encode(name.trim().toLowerCase());const local=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');return 'u'+local+'@players.friends.app'}
function showAuth(session){const user=session?.user;if(user){state.user=user.user_metadata?.username||state.user;state.userId=user.id;$('#username').value=state.user;$('#auth-label').textContent='Вы вошли как '+state.user;$('#auth-actions').classList.add('hidden');$('.password-field').classList.add('hidden');$('#auth-state').classList.remove('hidden');$('#room-actions').classList.remove('hidden');$('#profile-button').textContent=state.user.slice(0,1).toUpperCase();localStorage.setItem('friends-monopoly-user',state.user)}else{state.userId=null;$('#auth-actions').classList.remove('hidden');$('.password-field').classList.remove('hidden');$('#auth-state').classList.add('hidden');$('#room-actions').classList.add('hidden')}}
async function login(){if(!state.client){toast('Не удалось загрузить Supabase. Обнови страницу.');return}const name=$('#username').value.trim(),password=$('#password').value;if(!name||!password){toast('Введи имя и пароль.');return}const {data,error}=await state.client.auth.signInWithPassword({email:usernameEmail(name),password});if(error){toast(error.message);return}showAuth(data.session);toast('Рады видеть, '+state.user)}
async function register(){if(!state.client){toast('Не удалось загрузить Supabase. Обнови страницу.');return}const name=$('#username').value.trim(),password=$('#password').value;if(!name||name.length<2||!password||password.length<8){toast('Имя от 2 символов, пароль от 8.');return}const {data,error}=await state.client.auth.signUp({email:usernameEmail(name),password,options:{data:{username:name}}});if(error){toast(error.message);return}if(!data.session){toast('Регистрация создана. Для входа администратору проекта нужно выключить подтверждение email в настройках Auth.');return}showAuth(data.session);toast('Аккаунт создан')}
$('#login-button').addEventListener('click',login);$('#register-button').addEventListener('click',register);
$('#password').addEventListener('keydown',e=>{if(e.key==='Enter')login()});
$('#logout-button').addEventListener('click',async()=>{if(state.client)await state.client.auth.signOut();if(state.channel)state.client.removeChannel(state.channel);state.channel=null;state.room=null;state.remote=false;$('#game').classList.add('hidden');$('#lobby').classList.remove('hidden');showAuth(null)});
$('#create-room').addEventListener('click',()=>{const name=$('#username').value.trim();if(!state.userId){toast('Сначала войди в аккаунт.');return}state.user=name;localStorage.setItem('friends-monopoly-user',name);makeRoom(name)});
$('#join-room').addEventListener('click',()=>{const name=$('#username').value.trim(),id=$('#room-code').value.trim().toUpperCase();if(!name||!id){toast('Введи имя и код комнаты.');return}state.user=name;enterRoom(id,name)});
$('#roll-dice').addEventListener('click',()=>{if(state.room?.rolled)nextTurn();else roll()});
$('#property-list').addEventListener('click',e=>{const b=e.target.closest('[data-buy]');if(b)buy(Number(b.dataset.buy))});
$('#confirm-purchase').addEventListener('click',e=>{e.preventDefault();confirmBuy();$('#purchase-dialog').close('buy')});
$('#share-room').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(state.room.code);toast('Код скопирован')}catch{toast('Код комнаты: '+state.room.code)}});
$('#add-player').addEventListener('click',()=>{const name=prompt('Имя нового игрока');if(!name?.trim())return;const r=state.room;if(r.players.length>=6){toast('За столом уже 6 игроков.');return}if(r.players.some(p=>p.name.toLowerCase()===name.trim().toLowerCase())){toast('Такой игрок уже за столом.');return}const i=r.players.length;r.players.push({name:name.trim(),money:1500,pos:0,props:[],color:COLORS[i],token:TOKENS[i],jail:false});log(name.trim()+' сел(а) за стол');writeRoom()});
$('#exit-room').addEventListener('click',()=>{localStorage.removeItem('friends-monopoly-active');if(state.channel)state.client.removeChannel(state.channel);state.channel=null;state.room=null;state.remote=false;$('#game').classList.add('hidden');$('#lobby').classList.remove('hidden');$('#room-code').value='';});
$('#profile-button').addEventListener('click',()=>{if(state.userId){$('#logout-button').click();return}const name=prompt('Твоё имя',state.user);if(name?.trim()){state.user=name.trim();localStorage.setItem('friends-monopoly-user',state.user);$('#username').value=state.user;if(state.room)render()}});
window.addEventListener('storage',e=>{if(e.key===STORE&&state.room){const updated=readRooms()[state.room.code];if(updated){state.room=updated;render()}}});
window.addEventListener('storage',e=>{if(e.key===STORE&&state.room&&state.room.rolled){const updated=readRooms()[state.room.code];if(updated&&updated.turn!==state.room.turn){state.room=updated;render()}}});
$('#username').value=state.user;
$('#die-one').textContent='⚀';$('#die-two').textContent='⚀';
const active=localStorage.getItem('friends-monopoly-active');if(active){const r=readRooms()[active];if(r){state.room=r;showGame()}}
if(state.client)state.client.auth.getSession().then(async({data})=>{showAuth(data.session);const activeCode=localStorage.getItem('friends-monopoly-active');if(data.session&&activeCode){const {data:room}=await state.client.from('rooms').select('id,code,game_state').eq('code',activeCode).maybeSingle();if(room){state.remote=true;state.room={...room.game_state,id:room.id,code:room.code};subscribeRoom();showGame()}}});

