/** Ensures every household has at least one active account for transactions. */
export async function ensureHouseholdAccounts(pool) {
  await pool.query(
    `insert into accounts (household_id, name, kind, opening_balance)
     select h.id, 'Tunai', 'cash', 0
     from households h
     where not exists (
       select 1 from accounts a where a.household_id = h.id and a.archived = false
     )`
  );
}
