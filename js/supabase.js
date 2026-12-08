const SUPABASE_URL = 'https://bxafbrodscadjtgfmlar.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_TPaJei0yiH-UEc4nlJhMpA_p9PLwYDG';

if (window.supabase?.createClient) {
  window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
} else {
  window.supabaseClient = null;
  console.error('Supabase client library did not load.');
}
