export function getSupabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  return {
    url: url || '',
    publishableKey: publishableKey || '',
    isConfigured: Boolean(url && publishableKey),
  };
}

export function getSupabaseSecretEnv() {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseSecretEnv must never be called in the browser');
  }
  const { url } = getSupabaseEnv();
  const secretKey =
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  return {
    url,
    secretKey: secretKey || '',
    isAdminConfigured: Boolean(url && secretKey),
  };
}
