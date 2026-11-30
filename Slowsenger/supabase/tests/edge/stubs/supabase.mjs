// Stand-in for npm:@supabase/supabase-js: createClient hands back globalThis.__createClient(url, key, options)
export function createClient(url, key, options) { return globalThis.__createClient(url, key, options); }
