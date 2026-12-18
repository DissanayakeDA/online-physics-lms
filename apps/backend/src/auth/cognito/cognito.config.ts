export interface CognitoConfig {
  region: string;
  userPoolId: string;
  clientId: string;
  clientSecret?: string;
  adminGroup: string;
}

/**
 * Reads Cognito settings from the environment. Returns null when Cognito admin
 * sign-in is not configured (COGNITO_USER_POOL_ID unset), in which case admins
 * keep using the legacy email/password login.
 *
 * Read lazily (not at module load) so ConfigModule has loaded .env first.
 */
export function getCognitoConfig(): CognitoConfig | null {
  const userPoolId = process.env.COGNITO_USER_POOL_ID?.trim();
  if (!userPoolId) return null;

  const clientId = process.env.COGNITO_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error('COGNITO_CLIENT_ID is required when COGNITO_USER_POOL_ID is set');
  }

  return {
    // Pool ids look like "ap-south-1_AbC123": the region is the prefix.
    region: process.env.COGNITO_REGION?.trim() || userPoolId.split('_')[0],
    userPoolId,
    clientId,
    clientSecret: process.env.COGNITO_CLIENT_SECRET?.trim() || undefined,
    adminGroup: process.env.COGNITO_ADMIN_GROUP?.trim() || 'admin',
  };
}

export function isCognitoAdminAuthEnabled(): boolean {
  return Boolean(process.env.COGNITO_USER_POOL_ID?.trim());
}
