# Decisions

## Money type

Chosen: PostgreSQL `DECIMAL(20,2)`; GraphQL returns `Float`.

I store cents as decimals so database sums stay exact. GraphQL numbers are still JavaScript floats, so clients should format them to two decimal places. Mutations reject amounts below one cent. If I add currencies with different minor units, I will need to change the fixed two-decimal rule.

## Primary keys and seed data

Chosen: `SERIAL` ids; the sequence reset is in the wallet constraints migration.

The seed inserts explicit ids, which does not move PostgreSQL's sequences. Without the reset, the next insert would try to reuse id 1. After the reset, the next user, account and transaction ids are 11, 1002 and 71.

## Balance and available

Chosen: completed transactions change balance; open outgoing holds reduce `available`.

Incoming completed amounts add to balance and outgoing completed amounts subtract from it. Held and failed rows stay in history but do not change balance. An outgoing `HELD` transaction with no child reserves its amount. A child resolves the hold, whether that child completed or failed. Alice's account 101 has a 5,723.68 USD balance and a 300.00 USD open hold, leaving 5,423.68 available.

## Monthly stats

Chosen: completed external transactions, grouped by UTC month and currency.

Money coming into the user's account is income; money leaving is expense. Transfers between the user's own accounts are skipped. Refunds count in the direction they actually move. Each row includes a currency because I do not have exchange rates to combine USD, EUR and GBP.

## Mutations and concurrency

Chosen: lock account rows in PostgreSQL inside the same transaction as the balance check and insert.

Withdrawals and transfers read the balance after acquiring the lock. Transfers lock both accounts in id order, which avoids opposite-direction transfers taking locks in different orders. I ran two withdrawals against a one-cent balance: one succeeded and the other was rejected. The same database lock is shared by both app replicas.

## Nested data in GraphQL

Chosen: load a user's accounts and their incoming and outgoing transactions together; calculate balances and stats in the service.

There are no per-account field resolvers, so the query does not issue one extra request for every account. Prisma loads the user, accounts, transaction histories and children of outgoing transactions; the service calculates the result in memory. It loads transaction history even if the client omits that field, since the same rows are needed for the balance and stats.

## Database initialization

Chosen: a single Compose migration service runs `prisma migrate deploy` before the app replicas start.

PostgreSQL must be healthy first. Both app replicas wait for the migration service to finish, so they do not race to apply migrations.

I moved the running database from PostgreSQL 18 to 19 with a dump and restore into a new `db-data-v19` volume. The old volume is still there. I checked that the restored database has 10 users, 19 accounts, 70 transactions and all three migrations applied.

## Dockerfile

Chosen: Node 22 Alpine, with separate build, API and migration stages.

The API image contains compiled code and production dependencies; it does not need the compiler or Prisma CLI. The migration stage has the Prisma CLI and migration files. Docker reports the API image at about 507 MB. I checked startup and health, but did not measure a separate cold start.

## Template conventions

Chosen: keep NestJS, code-first GraphQL and Prisma migrations; use database locks for the two replicas.

I kept the starter's framework and schema style. I did not use the suggested in-memory lock or balance cache because each replica has its own memory. I also kept transfers in one API and one database transaction instead of splitting this task into microservices. `make up` no longer removes the database volume. The task does not define caller identity or idempotency keys, so those still need to be added before using this API with real accounts.

## What I delegated

Chosen: none.

I wrote the code and decisions myself. I used the Docker build and live API to check the queries and mutations; the small test transactions were removed afterward.
