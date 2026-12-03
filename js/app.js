/* Nexus Arcade — storefront logic */

const state = {
  games: [],
  category: '',
  search: '',
  sort: 'newest',
  onlyOffer: false,
  onlyFree: false,
  cart: JSON.parse(localStorage.getItem('nexus_cart') || '[]'),
  country: localStorage.getItem('nexus_country') || DEFAULT_COUNTRY,
};

const $ = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));

/* ---------------- price helpers ---------------- */
function effectivePriceKES(game){
  if (game.is_free) return 0;
  const base = Number(game.base_price) || 0;
  if (game.is_on_offer && game.discount_percentage > 0){
    return Math.round(base * (1 - game.discount_percentage / 100));
  }
  return base;
}
function displayPrice(game){
  const kes = effectivePriceKES(game);
  return formatMoney(convertFromKES(kes, state.country), state.country);
}
function displayStrike(game){
  if (!game.is_on_offer || game.is_free) return '';
  return formatMoney(convertFromKES(Number(game.base_price)||0, state.country), state.country);
}

/* ---------------- toast ---------------- */
let toastTimer;
function toast(msg){
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=> el.classList.remove('show'), 2600);
}

/* ---------------- loading games ---------------- */
async function loadGames(){
  try{
    const { data, error } = await sb.from('games').select('*').order('created_at', { ascending:false });
    if (error) throw error;
    state.games = data || [];
  }catch(err){
    console.error('Failed to load games', err);
    toast(err.code === '42501'
      ? 'Supabase denied catalog access. Run the API table privileges SQL in supabase/schema.sql.'
      : `Could not load games: ${err.message || 'Check your Supabase connection.'}`);
    state.games = [];
  }
  buildCategoryChips();
  renderDeals();
  renderCatalog();
}

/* ---------------- category chips ---------------- */
function buildCategoryChips(){
  const cats = Array.from(new Set(state.games.map(g => g.category).filter(Boolean))).sort();
  const row = $('#categoryChips');
  row.innerHTML = '<button class="chip active" data-category="">All</button>' +
    cats.map(c => `<button class="chip" data-category="${c}">${c}</button>`).join('');
  row.querySelectorAll('.chip').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      row.querySelectorAll('.chip').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      state.category = btn.dataset.category;
      renderCatalog();
    });
  });
}

/* ---------------- card markup ---------------- */
function cardHTML(game){
  const badge = game.is_free
    ? '<span class="badge free">FREE</span>'
    : (game.is_on_offer && game.discount_percentage > 0 ? `<span class="badge offer">-${game.discount_percentage}%</span>` : '');
  const strike = displayStrike(game);
  return `
  <article class="card" data-id="${game.id}">
    <div class="card-media">
      ${badge}
      <img src="${game.cover_image_url || ''}" alt="${game.title}" loading="lazy" onerror="this.style.opacity=0">
    </div>
    <div class="card-body">
      <span class="card-cat">${game.category || ''} · ${game.platform || ''}</span>
      <h3 class="card-title">${game.title}</h3>
      <div class="card-price-row">
        <span class="price ${game.is_free ? 'free' : ''}">${game.is_free ? 'Free' : displayPrice(game)}</span>
        ${strike ? `<span class="price-strike">${strike}</span>` : ''}
      </div>
    </div>
  </article>`;
}

function renderDeals(){
  const deals = state.games.filter(g => g.is_free || (g.is_on_offer && g.discount_percentage > 0)).slice(0, 10);
  $('#dealsRow').innerHTML = deals.length
    ? deals.map(cardHTML).join('')
    : '<p style="color:var(--text-dim)">No active offers right now — check back soon.</p>';
}

function renderCatalog(){
  let list = state.games.slice();

  if (state.category) list = list.filter(g => g.category === state.category);
  if (state.onlyOffer) list = list.filter(g => g.is_on_offer && g.discount_percentage > 0);
  if (state.onlyFree) list = list.filter(g => g.is_free);
  if (state.search){
    const q = state.search.toLowerCase();
    list = list.filter(g => (g.title||'').toLowerCase().includes(q) || (g.category||'').toLowerCase().includes(q));
  }

  switch(state.sort){
    case 'price_asc':  list.sort((a,b)=> effectivePriceKES(a) - effectivePriceKES(b)); break;
    case 'price_desc': list.sort((a,b)=> effectivePriceKES(b) - effectivePriceKES(a)); break;
    case 'name_asc':   list.sort((a,b)=> a.title.localeCompare(b.title)); break;
    default:            list.sort((a,b)=> new Date(b.created_at) - new Date(a.created_at));
  }

  $('#catalogGrid').innerHTML = list.map(cardHTML).join('');
  $('#emptyState').style.display = list.length ? 'none' : 'block';
}

/* ---------------- delegated card clicks ---------------- */
document.addEventListener('click', (e)=>{
  const card = e.target.closest('.card');
  if (card) openModal(card.dataset.id);
});

/* ---------------- modal ---------------- */
let activeGame = null;
let modalQty = 1;

function openModal(id){
  const game = state.games.find(g => String(g.id) === String(id));
  if (!game) return;
  activeGame = game;
  modalQty = 1;
  $('#qtyValue').textContent = modalQty;
  $('#modalImage').src = game.cover_image_url || '';
  $('#modalImage').alt = game.title;
  $('#modalCategory').textContent = `${game.category || ''} · ${game.platform || ''}`;
  $('#modalTitle').textContent = game.title;
  $('#modalDesc').textContent = game.description || '';
  $('#modalPrice').textContent = game.is_free ? 'Free' : displayPrice(game);
  $('#modalPrice').className = `price ${game.is_free ? 'free' : ''}`;
  const strike = displayStrike(game);
  $('#modalPriceStrike').textContent = strike;

  const specs = game.specs && typeof game.specs === 'object' ? game.specs : {};
  const rows = Object.entries(specs).filter(([k,v]) => v);
  $('#modalSpecs').innerHTML = rows.map(([k,v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');

  $('#buyNowBtn').style.display = game.is_free ? 'none' : '';
  $('#modalOverlay').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeModal(){
  $('#modalOverlay').classList.remove('open');
  document.body.style.overflow = '';
}
$('#modalClose').addEventListener('click', closeModal);
$('#modalOverlay').addEventListener('click', (e)=>{ if (e.target.id === 'modalOverlay') closeModal(); });
$('#qtyMinus').addEventListener('click', ()=>{ modalQty = Math.max(1, modalQty-1); $('#qtyValue').textContent = modalQty; });
$('#qtyPlus').addEventListener('click', ()=>{ modalQty = Math.min(10, modalQty+1); $('#qtyValue').textContent = modalQty; });

/* ---------------- cart ---------------- */
function saveCart(){ localStorage.setItem('nexus_cart', JSON.stringify(state.cart)); }

function addToCart(game, qty){
  const existing = state.cart.find(i => i.id === game.id);
  if (existing){
    existing.qty = Math.min(10, existing.qty + qty);
  } else {
    state.cart.push({
      id: game.id,
      title: game.title,
      image: game.cover_image_url,
      is_free: game.is_free,
      qty,
    });
  }
  saveCart();
  renderCartCount();
  toast(`${game.title} added to cart`);
}

$('#addToCartBtn').addEventListener('click', ()=>{
  if (!activeGame) return;
  addToCart(activeGame, modalQty);
});
$('#buyNowBtn').addEventListener('click', ()=>{
  if (!activeGame) return;
  addToCart(activeGame, modalQty);
  closeModal();
  openDrawer();
});

function renderCartCount(){
  const count = state.cart.reduce((n,i)=> n + i.qty, 0);
  const el = $('#cartCount');
  el.textContent = count;
  el.style.display = count ? 'flex' : 'none';
}

function cartLineHTML(item){
  const game = state.games.find(g => g.id === item.id);
  const price = game ? (game.is_free ? 'Free' : displayPrice(game)) : '';
  return `
  <div class="cart-line" data-id="${item.id}">
    <img src="${item.image || ''}" alt="">
    <div class="cart-line-info">
      <div class="t">${item.title}</div>
      <div class="p">${price} × ${item.qty}</div>
    </div>
    <button class="cart-line-remove" data-remove="${item.id}" aria-label="Remove">✕</button>
  </div>`;
}

function cartTotalKES(){
  return state.cart.reduce((sum, item)=>{
    const game = state.games.find(g => g.id === item.id);
    if (!game) return sum;
    return sum + effectivePriceKES(game) * item.qty;
  }, 0);
}

function renderCart(){
  $('#drawerItems').innerHTML = state.cart.length
    ? state.cart.map(cartLineHTML).join('')
    : '<p style="color:var(--text-dim);text-align:center;margin-top:30px;">Your cart is empty.</p>';
  $('#drawerTotal').textContent = formatMoney(convertFromKES(cartTotalKES(), state.country), state.country);
  renderCartCount();
}

document.addEventListener('click', (e)=>{
  const rm = e.target.closest('[data-remove]');
  if (rm){
    state.cart = state.cart.filter(i => String(i.id) !== rm.dataset.remove);
    saveCart();
    renderCart();
  }
});

function openDrawer(){ renderCart(); $('#drawerOverlay').classList.add('open'); document.body.style.overflow='hidden'; }
function closeDrawer(){ $('#drawerOverlay').classList.remove('open'); document.body.style.overflow=''; }
$('#cartBtn').addEventListener('click', openDrawer);
$('#drawerClose').addEventListener('click', closeDrawer);
$('#drawerOverlay').addEventListener('click', (e)=>{ if (e.target.id==='drawerOverlay') closeDrawer(); });

/* ---------------- checkout ---------------- */
$('#checkoutBtn').addEventListener('click', async ()=>{
  const msg = $('#checkoutMsg');
  msg.className = 'checkout-msg';

  if (!state.cart.length){ msg.textContent = 'Your cart is empty.'; msg.classList.add('show','err'); return; }

  const name = $('#checkoutName').value.trim();
  const phone = $('#checkoutPhone').value.trim();
  const email = $('#checkoutEmail').value.trim();
  const country = $('#checkoutCountry').value;

  if (!name || !phone){
    msg.textContent = 'Please enter your name and phone number.';
    msg.classList.add('show','err');
    return;
  }

  const btn = $('#checkoutBtn');
  btn.disabled = true;
  btn.textContent = 'Redirecting to PesaPal…';

  try{
    const res = await fetch('/.netlify/functions/create-payment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: state.cart.map(i => ({ game_id: i.id, qty: i.qty })),
        customer: { name, phone, email },
        country,
        currency: getCountry(country).currency,
      }),
    });
    const result = await res.json();
    if (!res.ok || !result.success) throw new Error(result.error || 'Payment could not be started.');

    msg.textContent = 'Redirecting you to PesaPal to complete payment…';
    msg.classList.add('show','ok');
    localStorage.removeItem('nexus_cart');
    window.location.href = result.checkout_url;
  }catch(err){
    console.error(err);
    msg.textContent = err.message || 'Something went wrong starting your payment.';
    msg.classList.add('show','err');
    btn.disabled = false;
    btn.textContent = 'Pay with PesaPal';
  }
});

/* ---------------- currency / country selectors ---------------- */
function buildCountrySelectors(){
  const opts = COUNTRIES.map(c => `<option value="${c.code}">${c.name} (${c.currency})</option>`).join('');
  $('#currencySelect').innerHTML = opts;
  $('#checkoutCountry').innerHTML = opts;
  $('#currencySelect').value = state.country;
  $('#checkoutCountry').value = state.country;
}
$('#currencySelect').addEventListener('change', (e)=>{
  state.country = e.target.value;
  $('#checkoutCountry').value = state.country;
  localStorage.setItem('nexus_country', state.country);
  renderDeals(); renderCatalog(); renderCart();
});
$('#checkoutCountry').addEventListener('change', (e)=>{
  state.country = e.target.value;
  $('#currencySelect').value = state.country;
  localStorage.setItem('nexus_country', state.country);
  renderDeals(); renderCatalog(); renderCart();
});

/* ---------------- search / sort / nav filters ---------------- */
function onSearch(value){
  state.search = value;
  renderCatalog();
}
$('#searchInput').addEventListener('input', e => { onSearch(e.target.value); $('#searchInputMobile').value = e.target.value; });
$('#searchInputMobile').addEventListener('input', e => { onSearch(e.target.value); $('#searchInput').value = e.target.value; });
$('#sortSelect').addEventListener('change', e => { state.sort = e.target.value; renderCatalog(); });

$$('[data-filter-offer]').forEach(a => a.addEventListener('click', (e)=>{
  e.preventDefault();
  state.onlyOffer = true; state.onlyFree = false; state.category=''; state.search='';
  document.querySelectorAll('.chip').forEach(b=>b.classList.remove('active'));
  $('.chip[data-category=""]').classList.add('active');
  renderCatalog();
  $('#catalog').scrollIntoView({behavior:'smooth'});
  closeMobilePanel();
}));
$$('[data-filter-free]').forEach(a => a.addEventListener('click', (e)=>{
  e.preventDefault();
  state.onlyFree = true; state.onlyOffer = false; state.category=''; state.search='';
  document.querySelectorAll('.chip').forEach(b=>b.classList.remove('active'));
  $('.chip[data-category=""]').classList.add('active');
  renderCatalog();
  $('#catalog').scrollIntoView({behavior:'smooth'});
  closeMobilePanel();
}));
// Plain "Home"/"Games" links should clear the offer/free-only filters
$$('a[href="#catalog"]').forEach(a => a.addEventListener('click', ()=>{ state.onlyOffer=false; state.onlyFree=false; renderCatalog(); }));

/* ---------------- hamburger ---------------- */
const hamburgerBtn = $('#hamburgerBtn');
const mobilePanel = $('#mobilePanel');
function closeMobilePanel(){
  mobilePanel.classList.remove('open');
  hamburgerBtn.classList.remove('open');
  hamburgerBtn.setAttribute('aria-expanded','false');
}
hamburgerBtn.addEventListener('click', ()=>{
  const open = mobilePanel.classList.toggle('open');
  hamburgerBtn.classList.toggle('open', open);
  hamburgerBtn.setAttribute('aria-expanded', String(open));
});

/* ---------------- init ---------------- */
$('#year').textContent = new Date().getFullYear();
buildCountrySelectors();
renderCartCount();
loadGames();
