/**
 * Fill these in with your own Supabase project's values
 * (Project Settings -> API). The anon key is safe to expose in the
 * browser — it only ever acts under the Row Level Security policies
 * defined in supabase/schema.sql. Never put a service_role key here.
 */
const SUPABASE_URL = 'https://evkrkkltnxqteeokguey.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_tplJETT1357Cl0dOecXeHw_i7RXVnyY';

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
