/** The two profile columns of an account after the approval. `role` is null when it could not be read back. */
export interface ApprovedAccount {
  role: string | null;
  error: string | null;
}

interface ProfilesClient {
  // deno-lint-ignore no-explicit-any
  from(table: 'profiles'): any;
}

/**
 * Approves an account that exists. `role` only reaches an account nobody has approved yet: the role of an approved
 * one is changed in the people list (set_user_role), never by registering its address again. The condition sits in
 * the UPDATE itself, so a role changed meanwhile is safe too, and an approved protected founder is not touched.
 */
export async function approveAccount(client: ProfilesClient, userId: string, role: string): Promise<ApprovedAccount> {
  const { error } = await client
    .from('profiles')
    .update({ role, is_approved: true })
    .eq('id', userId)
    .eq('is_approved', false);
  if (error) return { role: null, error: error.message };
  const { data } = await client.from('profiles').select('role').eq('id', userId).maybeSingle();
  return { role: data?.role ?? null, error: null };
}
