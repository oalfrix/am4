/**
 * Countries this storefront sells into, and an approximate exchange rate
 * table used only to DISPLAY a local-currency estimate on the storefront.
 * The amount that actually gets charged is always recalculated on the
 * server (netlify/functions/create-payment.js) from the game's price
 * stored in Supabase, in the currency the shopper picked here.
 *
 * IMPORTANT: confirm with your Central Payment API / PesaPal merchant
 * account which of these currencies it can actually settle before you
 * go live, and keep these rates updated (or swap them for a live FX
 * API call inside the Netlify function).
 */
const COUNTRIES = [
  { code: 'KE', name: 'Kenya',      currency: 'KES', symbol: 'KSh', rateFromKES: 1 },
  { code: 'UG', name: 'Uganda',     currency: 'UGX', symbol: 'USh', rateFromKES: 28.4 },
  { code: 'TZ', name: 'Tanzania',   currency: 'TZS', symbol: 'TSh', rateFromKES: 19.3 },
  { code: 'MW', name: 'Malawi',     currency: 'MWK', symbol: 'MK',  rateFromKES: 13.4 },
  { code: 'RW', name: 'Rwanda',     currency: 'RWF', symbol: 'FRw', rateFromKES: 10.7 },
  { code: 'ZM', name: 'Zambia',     currency: 'ZMW', symbol: 'ZK',  rateFromKES: 0.19 },
  { code: 'ZW', name: 'Zimbabwe',   currency: 'ZWG', symbol: 'ZiG', rateFromKES: 0.21 },
];

const DEFAULT_COUNTRY = 'KE';

function getCountry(code){
  return COUNTRIES.find(c => c.code === code) || COUNTRIES[0];
}

/** Convert a price stored in KES into the shopper's chosen currency for display. */
function convertFromKES(amountKES, countryCode){
  const c = getCountry(countryCode);
  const converted = amountKES * c.rateFromKES;
  return converted;
}

function formatMoney(amount, countryCode){
  const c = getCountry(countryCode);
  const rounded = amount >= 1000 ? Math.round(amount) : Math.round(amount * 100) / 100;
  return `${c.symbol} ${rounded.toLocaleString()}`;
}
