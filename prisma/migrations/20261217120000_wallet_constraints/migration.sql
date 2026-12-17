-- Keep manually seeded SERIAL ids from colliding with the next generated ids.
SELECT setval(pg_get_serial_sequence('users', 'id'), GREATEST(COALESCE(MAX(id), 1), 1), COUNT(*) > 0)
FROM users;
SELECT setval(pg_get_serial_sequence('accounts', 'id'), GREATEST(COALESCE(MAX(id), 1), 1), COUNT(*) > 0)
FROM accounts;
SELECT setval(pg_get_serial_sequence('transactions', 'id'), GREATEST(COALESCE(MAX(id), 1), 1), COUNT(*) > 0)
FROM transactions;

ALTER TABLE "transactions"
  ALTER COLUMN "amount" TYPE DECIMAL(20, 2) USING ROUND("amount"::numeric, 2),
  ADD CONSTRAINT "transactions_amount_positive" CHECK ("amount" > 0);

CREATE INDEX "users_name_idx" ON "users"("name");
CREATE INDEX "accounts_user_id_currency_idx" ON "accounts"("user_id", "currency");
CREATE INDEX "transactions_account_from_status_created_at_idx"
  ON "transactions"("account_from", "status", "created_at");
CREATE INDEX "transactions_account_to_status_created_at_idx"
  ON "transactions"("account_to", "status", "created_at");
CREATE INDEX "transactions_parent_id_idx" ON "transactions"("parent_id");
