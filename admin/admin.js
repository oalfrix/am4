/* Nexus Arcade — admin panel logic */

const $ = sel => document.querySelector(sel);
let games = [];
let orders = [];
const GAME_COVERS_BUCKET = 'game-covers';
const MAX_COVER_SIZE = 5 * 1024 * 1024;
const COVER_IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
};

function toast(msg){
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(()=> el.classList.remove('show'), 2600);
}

/* ================= AUTH ================= */
async function isAdmin(userId){
  const { data, error } = await sb.from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return !!data;
}

function showLoginError(message){
  const msg = $('#loginMsg');
  msg.textContent = message;
  msg.className = 'checkout-msg show err';
}

async function checkSession(){
  try {
    const { data: { session }, error } = await sb.auth.getSession();
    if (error) throw error;
    if (!session){
      showLogin();
      return;
    }
    if (await isAdmin(session.user.id)){
      showDashboard();
      return;
    }
    await sb.auth.signOut();
    showLogin();
    showLoginError('This account is not registered as a store admin.');
  } catch (error) {
    showLogin();
    showLoginError('Could not verify admin access: ' + error.message);
  }
}

function showLogin(){
  $('#loginView').style.display = '';
  $('#dashboardView').style.display = 'none';
}
function showDashboard(){
  $('#loginView').style.display = 'none';
  $('#dashboardView').style.display = 'flex';
  loadGames();
  loadOrders();
}

$('#loginBtn').addEventListener('click', async ()=>{
  const email = $('#loginEmail').value.trim();
  const password = $('#loginPassword').value;
  const msg = $('#loginMsg');
  const button = $('#loginBtn');
  msg.className = 'checkout-msg';
  msg.textContent = '';
  button.disabled = true;

  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error){
      showLoginError(error.message);
      return;
    }
    let allowedAdmin;
    try {
      allowedAdmin = await isAdmin(data.user.id);
    } catch (error) {
      await sb.auth.signOut();
      showLoginError('Could not verify admin access: ' + error.message);
      return;
    }
    if (!allowedAdmin){
      await sb.auth.signOut();
      showLoginError('This account is not registered as a store admin.');
      return;
    }
    showDashboard();
  } catch (error) {
    showLoginError('Sign-in failed: ' + error.message);
  } finally {
    button.disabled = false;
  }
});

$('#logoutBtn').addEventListener('click', async (e)=>{
  e.preventDefault();
  await sb.auth.signOut();
  showLogin();
});

/* ================= TABS ================= */
document.querySelectorAll('[data-tab]').forEach(link=>{
  link.addEventListener('click', (e)=>{
    e.preventDefault();
    document.querySelectorAll('[data-tab]').forEach(l=>l.classList.remove('active'));
    link.classList.add('active');
    const tab = link.dataset.tab;
    $('#tabGames').style.display = tab === 'games' ? '' : 'none';
    $('#tabOrders').style.display = tab === 'orders' ? '' : 'none';
  });
});

/* ================= GAMES ================= */
async function loadGames(){
  const { data, error } = await sb.from('games').select('*').order('created_at', { ascending:false });
  if (error){ toast('Could not load games'); return; }
  games = data || [];
  renderGamesTable();
}

function statusLabel(game){
  if (game.is_free) return '<span class="status-pill COMPLETED">FREE</span>';
  if (game.is_on_offer && game.discount_percentage > 0) return `<span class="status-pill PENDING">-${game.discount_percentage}% OFFER</span>`;
  return '<span class="status-pill REVERSED">Regular price</span>';
}

function renderGamesTable(){
  $('#gamesTableBody').innerHTML = games.map(g => `
    <tr>
      <td><img src="${g.cover_image_url||''}" alt=""></td>
      <td>${g.title}</td>
      <td>${g.category||''}</td>
      <td>KSh ${Number(g.base_price||0).toLocaleString()}</td>
      <td>${statusLabel(g)}</td>
      <td class="row-actions">
        <button data-edit="${g.id}">Edit</button>
        <button data-delete="${g.id}">Delete</button>
      </td>
    </tr>
  `).join('');
}

document.addEventListener('click', async (e)=>{
  const editId = e.target.closest('[data-edit]')?.dataset.edit;
  const delId = e.target.closest('[data-delete]')?.dataset.delete;
  if (editId) openGameForm(games.find(g => String(g.id) === editId));
  if (delId){
    if (!confirm('Delete this game? This cannot be undone.')) return;
    const { error } = await sb.from('games').delete().eq('id', delId);
    if (error) { toast('Delete failed: ' + error.message); return; }
    toast('Game deleted');
    loadGames();
  }
});

$('#newGameBtn').addEventListener('click', ()=> openGameForm(null));
$('#cancelGameBtn').addEventListener('click', ()=> $('#gameFormBox').style.display = 'none');

$('#uploadGameImageBtn').addEventListener('click', async ()=>{
  const fileInput = $('#gameImageFile');
  const msg = $('#gameImageUploadMsg');
  const button = $('#uploadGameImageBtn');
  const file = fileInput.files[0];
  msg.className = 'checkout-msg';
  const extension = file && Object.prototype.hasOwnProperty.call(COVER_IMAGE_TYPES, file.type)
    ? COVER_IMAGE_TYPES[file.type]
    : null;

  if (!file){
    msg.textContent = 'Choose an image to upload.';
    msg.classList.add('show','err');
    return;
  }
  if (!extension){
    msg.textContent = 'Choose a JPEG, PNG, WebP, AVIF or GIF image.';
    msg.classList.add('show','err');
    return;
  }
  if (file.size > MAX_COVER_SIZE){
    msg.textContent = 'The image must be 5 MB or smaller.';
    msg.classList.add('show','err');
    return;
  }

  button.disabled = true;
  button.textContent = 'Uploading…';
  try {
    const path = `covers/${crypto.randomUUID()}.${extension}`;
    const { data, error } = await sb.storage.from(GAME_COVERS_BUCKET).upload(path, file, {
      cacheControl: '3600',
      contentType: file.type,
      upsert: false,
    });
    if (error) throw error;

    $('#gameImage').value = sb.storage.from(GAME_COVERS_BUCKET).getPublicUrl(data.path).data.publicUrl;
    fileInput.value = '';
    msg.textContent = 'Upload complete. Save the game to publish this image.';
    msg.classList.add('show','ok');
  } catch (error) {
    msg.textContent = 'Upload failed: ' + error.message;
    msg.classList.add('show','err');
  } finally {
    button.disabled = false;
    button.textContent = 'Upload image';
  }
});

function specRowHTML(key='', value=''){
  return `<div class="specs-row">
    <input type="text" placeholder="Label, e.g. Platform" class="spec-key" value="${key}">
    <input type="text" placeholder="Value, e.g. PC / PS5" class="spec-val" value="${value}">
    <button type="button" class="btn btn-ghost spec-remove">✕</button>
  </div>`;
}

$('#addSpecRowBtn').addEventListener('click', ()=>{
  $('#specsRows').insertAdjacentHTML('beforeend', specRowHTML());
});
document.addEventListener('click', (e)=>{
  if (e.target.classList.contains('spec-remove')) e.target.closest('.specs-row').remove();
});

function openGameForm(game){
  $('#gameFormBox').style.display = '';
  $('#gameFormTitle').textContent = game ? `Edit — ${game.title}` : 'Add a game';
  $('#gameId').value = game?.id || '';
  $('#gameTitle').value = game?.title || '';
  $('#gameCategory').value = game?.category || '';
  $('#gamePlatform').value = game?.platform || '';
  $('#gameImage').value = game?.cover_image_url || '';
  $('#gameImageFile').value = '';
  $('#gameImageUploadMsg').className = 'checkout-msg';
  $('#gameImageUploadMsg').textContent = '';
  $('#gameDesc').value = game?.description || '';
  $('#gamePrice').value = game?.base_price ?? '';
  $('#gameDiscount').value = game?.discount_percentage ?? 0;
  $('#gameIsFree').checked = !!game?.is_free;
  $('#gameIsOffer').checked = !!game?.is_on_offer;

  const specs = game?.specs && typeof game.specs === 'object' ? game.specs : { 'Genre':'', 'Release date':'', 'File size':'' };
  $('#specsRows').innerHTML = Object.entries(specs).map(([k,v]) => specRowHTML(k, v)).join('');
  $('#gameFormMsg').className = 'checkout-msg';
  window.scrollTo({ top:0, behavior:'smooth' });
}

$('#saveGameBtn').addEventListener('click', async ()=>{
  const msg = $('#gameFormMsg');
  msg.className = 'checkout-msg';

  const title = $('#gameTitle').value.trim();
  if (!title){ msg.textContent = 'Title is required.'; msg.classList.add('show','err'); return; }

  const specs = {};
  document.querySelectorAll('#specsRows .specs-row').forEach(row=>{
    const k = row.querySelector('.spec-key').value.trim();
    const v = row.querySelector('.spec-val').value.trim();
    if (k) specs[k] = v;
  });

  const payload = {
    title,
    slug: title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,''),
    category: $('#gameCategory').value.trim(),
    platform: $('#gamePlatform').value.trim(),
    cover_image_url: $('#gameImage').value.trim(),
    description: $('#gameDesc').value.trim(),
    base_price: Number($('#gamePrice').value) || 0,
    discount_percentage: Number($('#gameDiscount').value) || 0,
    is_free: $('#gameIsFree').checked,
    is_on_offer: $('#gameIsOffer').checked,
    specs,
  };

  const id = $('#gameId').value;
  const { error } = id
    ? await sb.from('games').update(payload).eq('id', id)
    : await sb.from('games').insert(payload);

  if (error){
    msg.textContent = 'Save failed: ' + error.message;
    msg.classList.add('show','err');
    return;
  }

  toast(id ? 'Game updated' : 'Game added');
  $('#gameFormBox').style.display = 'none';
  loadGames();
});

/* ================= ORDERS ================= */
const STATUSES = ['PENDING','COMPLETED','FAILED','REVERSED','INVALID'];

async function loadOrders(){
  const { data, error } = await sb.from('orders').select('*').order('created_at', { ascending:false }).limit(200);
  if (error){ toast('Could not load orders'); return; }
  orders = data || [];
  renderOrdersTable();
}

function renderOrdersTable(){
  $('#ordersTableBody').innerHTML = orders.map(o => `
    <tr>
      <td>${o.order_id}</td>
      <td>${o.customer_name}<br><span style="color:var(--text-dim)">${o.customer_phone}</span></td>
      <td>${o.country}</td>
      <td>${o.currency} ${Number(o.amount).toLocaleString()}</td>
      <td><span class="status-pill ${o.status}">${o.status}</span></td>
      <td>${new Date(o.created_at).toLocaleString()}</td>
      <td>
        <select class="order-status" data-order="${o.id}">
          ${STATUSES.map(s => `<option value="${s}" ${s===o.status?'selected':''}>${s}</option>`).join('')}
        </select>
      </td>
    </tr>
  `).join('');
}

document.addEventListener('change', async (e)=>{
  if (!e.target.classList.contains('order-status')) return;
  const id = e.target.dataset.order;
  const status = e.target.value;
  const { error } = await sb.from('orders').update({ status }).eq('id', id);
  if (error){ toast('Could not update status'); return; }
  toast('Order status updated');
  loadOrders();
});

checkSession();
