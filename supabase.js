// Browser-side Supabase setup.
// Publishable keys are intended for public client apps.
// Database access is protected by Row Level Security.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://llglgpzefsebdiverzki.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_rv5MOhmqln6iSdV6VO2mew_Vws6HwKo';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

export async function checkSupabase() {
  const { error } = await supabase.from('speed_runs').select('id').limit(1);
  if (!error) return { ok: true, message: 'Supabase verbunden · Ergebnistabelle bereit' };
  if (error.code === '42P01' || /speed_runs|relation.*does not exist/i.test(error.message || '')) {
    return { ok: false, message: 'Supabase erreichbar · SQL-Tabelle fehlt noch' };
  }
  if (error.code === 'PGRST205' || /schema cache|could not find the table/i.test(error.message || '')) {
    return { ok: false, message: 'Supabase erreichbar · Tabelle noch nicht eingerichtet' };
  }
  return { ok: false, message: 'Supabase antwortet · Datenbankrechte oder Tabellen prüfen' };
}
