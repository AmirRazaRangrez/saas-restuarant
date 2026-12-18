import { createClient } from '@supabase/supabase-js';
import { getSupabaseSecretEnv } from './env';

export function createAdminClient() {
  if (typeof window !== 'undefined') {
    throw new Error('createAdminClient is strictly server-only');
  }

  const { url, secretKey, isAdminConfigured } = getSupabaseSecretEnv();
  if (!isAdminConfigured) {
    throw new Error(
      'SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is required for server admin operations.'
    );
  }

  return createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
