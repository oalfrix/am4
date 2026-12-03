/**
 * POST /.netlify/functions/create-payment
 *
 * Takes a cart of { game_id, qty } plus customer + country info from the
 * storefront, re-prices everything server-side from Supabase (never
 * trusting a price sent by the browser), records a PENDING order, then
 * calls the Central Payment API to open a PesaPal checkout session.
 *
 * Required environment variables (set these in Netlify, never in code):
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY   (service_role key — server-side only)
 *   MERCHANT_API_KEY            (from your merchant dashboard)
 *   CENTRAL_API_URL             (optional override, see default below)
 */

// Approximate KES conversion rates, mirrored from js/countries.js.
// Update these periodically, or replace with a live FX lookup.
const RATES_FROM_KES = {
  KES: 1,
  UGX: 28.4,
  TZS: 19.3,
  MWK: 13.4,
  RWF: 10.7,
  ZMW: 0.19,
  ZWG: 0.21,
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS'){
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }
  if (event.httpMethod !== 'POST'){
    return { statusCode: 405, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const MERCHANT_API_KEY = process.env.MERCHANT_API_KEY;
  const CENTRAL_API_URL = process.env.CENTRAL_API_URL ||
    'https://lxrdkforhtiudmghydqx.supabase.co/functions/v1/central-create-payment';

  if (!SUPABASE_URL || !SERVICE_KEY || !MERCHANT_API_KEY){
    return { statusCode: 500, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Payment configuration is missing' }) };
  }

  let data;
  try{
    data = JSON.parse(event.body || '{}');
  }catch{
    return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Invalid request body' }) };
  }

  const { items, customer, country, currency } = data;

  if (!Array.isArray(items) || items.length === 0){
    return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Your cart is empty' }) };
  }
  if (!customer?.name || !customer?.phone){
    return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Name and phone number are required' }) };
  }
  const rate = RATES_FROM_KES[currency];
  if (!rate){
    return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Unsupported currency' }) };
  }

  try{
    // 1. Re-fetch authoritative game data from Supabase (never trust client-side prices).
    const ids = items.map(i => i.game_id).filter(Boolean);
    const idsParam = ids.map(encodeURIComponent).join(',');
    const gamesRes = await fetch(
      `${SUPABASE_URL}/rest/v1/games?id=in.(${idsParam})&select=id,title,base_price,is_free,is_on_offer,discount_percentage`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
    );
    if (!gamesRes.ok) throw new Error('Could not verify cart against the catalog');
    const dbGames = await gamesRes.json();

    let totalKES = 0;
    const lineItems = items.map(item => {
      const game = dbGames.find(g => String(g.id) === String(item.game_id));
      if (!game) throw new Error('One of the games in your cart is no longer available');
      const qty = Math.max(1, Math.min(10, Number(item.qty) || 1));
      let unitKES = game.is_free ? 0 : Number(game.base_price) || 0;
      if (!game.is_free && game.is_on_offer && game.discount_percentage > 0){
        unitKES = Math.round(unitKES * (1 - game.discount_percentage / 100));
      }
      totalKES += unitKES * qty;
      return { game_id: game.id, title: game.title, qty, unit_price_kes: unitKES };
    });

    if (totalKES <= 0){
      return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'This cart has no payable total — free games do not need checkout' }) };
    }

    const amount = Math.round(totalKES * rate * 100) / 100;
    const orderId = `ORDER-${Date.now()}`;
    const description = lineItems.map(l => `${l.title} x${l.qty}`).join(', ').slice(0, 250);

    // 2. Record a PENDING order before contacting the Central Payment API.
    const orderRow = {
      order_id: orderId,
      items: lineItems,
      customer_name: customer.name,
      customer_phone: customer.phone,
      customer_email: customer.email || null,
      country,
      currency,
      amount,
      status: 'PENDING',
    };
    const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/orders`, {
      method: 'POST',
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify(orderRow),
    });
    if (!insertRes.ok){
      const t = await insertRes.text();
      throw new Error('Could not record the order: ' + t);
    }
    const [insertedOrder] = await insertRes.json();

    // 3. Ask the Central Payment API to open a PesaPal checkout session.
    const centralRes = await fetch(CENTRAL_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': MERCHANT_API_KEY },
      body: JSON.stringify({
        order_id: orderId,
        amount,
        currency,
        customer_phone: customer.phone,
        customer_name: customer.name,
        customer_email: customer.email || undefined,
        description,
        metadata: { items: lineItems, country },
      }),
    });
    const centralResult = await centralRes.json();

    if (!centralRes.ok || !centralResult.success){
      await fetch(`${SUPABASE_URL}/rest/v1/orders?id=eq.${insertedOrder.id}`, {
        method: 'PATCH',
        headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'FAILED' }),
      });
      return {
        statusCode: centralRes.status || 500,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: centralResult.error || 'Payment request failed' }),
      };
    }

    // 4. Save the PesaPal references back onto the order.
    await fetch(`${SUPABASE_URL}/rest/v1/orders?id=eq.${insertedOrder.id}`, {
      method: 'PATCH',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payment_id: centralResult.payment_id,
        order_tracking_id: centralResult.order_tracking_id,
        merchant_reference: centralResult.merchant_reference,
        checkout_url: centralResult.checkout_url,
      }),
    });

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        success: true,
        order_id: orderId,
        payment_id: centralResult.payment_id,
        order_tracking_id: centralResult.order_tracking_id || centralResult.tracking_id,
        merchant_reference: centralResult.merchant_reference,
        checkout_url: centralResult.checkout_url || centralResult.redirect_url,
      }),
    };
  }catch(error){
    console.error(error);
    return { statusCode: 500, headers: CORS_HEADERS, body: JSON.stringify({ error: error.message || 'Unable to start payment' }) };
  }
};
