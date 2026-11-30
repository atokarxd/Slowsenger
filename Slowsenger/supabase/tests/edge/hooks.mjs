const stubs = {
  'npm:@anthropic-ai/sdk@1.14.0': new URL('./stubs/anthropic.mjs', import.meta.url).href,
  'npm:@supabase/supabase-js@2.119.2': new URL('./stubs/supabase.mjs', import.meta.url).href,
};
export async function resolve(specifier, context, next) {
  if (stubs[specifier]) return { url: stubs[specifier], shortCircuit: true };
  return next(specifier, context);
}
