import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TransactionStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AccountObject,
  MonthlyStatObject,
  TransactionDirection,
  TransactionObject,
  UserObject,
} from './wallet.models.js';

type TransactionRecord = Prisma.TransactionModel;
type AccountRecord = Prisma.AccountGetPayload<{
  include: {
    outgoing: { include: { children: { select: { id: true } } } };
    incoming: true;
  };
}>;

type LockedBalance = { balance: Prisma.Decimal; available: Prisma.Decimal };
type MonthlyStatAggregate = {
  month: string;
  currency: string;
  income: Prisma.Decimal;
  expense: Prisma.Decimal;
  count: number;
};

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  async findUser(name: string): Promise<UserObject | null> {
    const user = await this.prisma.user.findFirst({
      where: { name },
      orderBy: { id: 'asc' },
      include: {
        accounts: {
          orderBy: { id: 'asc' },
          include: {
            outgoing: { include: { children: { select: { id: true } } } },
            incoming: true,
          },
        },
      },
    });

    if (!user) return null;

    const accounts = user.accounts;
    const ownedAccountIds = new Set(accounts.map(({ id }) => id));
    const accountCurrencies = new Map(
      accounts.map(({ id, currency }) => [id, currency.trim()]),
    );
    const transactionsById = new Map<number, TransactionRecord>();

    for (const account of accounts) {
      for (const transaction of [...account.outgoing, ...account.incoming]) {
        transactionsById.set(transaction.id, transaction);
      }
    }

    const accountViews = accounts.map((account) =>
      this.toAccountObject(account),
    );
    const monthlyStats = this.toMonthlyStats(
      transactionsById.values(),
      ownedAccountIds,
      accountCurrencies,
    );

    return {
      id: user.id,
      name: user.name,
      accounts: accountViews,
      monthlyStats,
    };
  }

  async topUp(
    accountId: number,
    rawAmount: number,
  ): Promise<TransactionObject> {
    const amount = this.parseAmount(rawAmount);
    return this.prisma.$transaction(async (tx) => {
      await this.lockAccounts(tx, [accountId]);
      const transaction = await tx.transaction.create({
        data: {
          accountToId: accountId,
          amount,
          status: TransactionStatus.COMPLETED,
          createdAt: new Date(),
        },
      });
      return this.toTransactionObject(transaction, 'IN');
    });
  }

  async withdraw(
    accountId: number,
    rawAmount: number,
  ): Promise<TransactionObject> {
    const amount = this.parseAmount(rawAmount);
    return this.prisma.$transaction(async (tx) => {
      await this.lockAccounts(tx, [accountId]);
      const { available } = await this.getLockedBalance(tx, accountId);
      if (available.lessThan(amount)) {
        throw new BadRequestException('Insufficient available funds');
      }
      const transaction = await tx.transaction.create({
        data: {
          accountFromId: accountId,
          amount,
          status: TransactionStatus.COMPLETED,
          createdAt: new Date(),
        },
      });
      return this.toTransactionObject(transaction, 'OUT');
    });
  }

  async transfer(
    fromAccountId: number,
    toAccountId: number,
    rawAmount: number,
  ): Promise<TransactionObject> {
    if (fromAccountId === toAccountId) {
      throw new BadRequestException(
        'Source and destination accounts must be different',
      );
    }
    const amount = this.parseAmount(rawAmount);

    return this.prisma.$transaction(async (tx) => {
      await this.lockAccounts(tx, [fromAccountId, toAccountId]);
      const accounts = await tx.account.findMany({
        where: { id: { in: [fromAccountId, toAccountId] } },
      });
      const source = accounts.find(({ id }) => id === fromAccountId);
      const destination = accounts.find(({ id }) => id === toAccountId);
      if (!source || !destination)
        throw new NotFoundException('Account not found');
      if (source.currency.trim() !== destination.currency.trim()) {
        throw new BadRequestException(
          'Transfers require accounts with the same currency',
        );
      }

      const { available } = await this.getLockedBalance(tx, fromAccountId);
      if (available.lessThan(amount)) {
        throw new BadRequestException('Insufficient available funds');
      }

      const transaction = await tx.transaction.create({
        data: {
          accountFromId: fromAccountId,
          accountToId: toAccountId,
          amount,
          status: TransactionStatus.COMPLETED,
          createdAt: new Date(),
        },
      });
      return this.toTransactionObject(transaction, 'OUT');
    });
  }

  private parseAmount(value: number): Prisma.Decimal {
    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      value > Number.MAX_SAFE_INTEGER / 100
    ) {
      throw new BadRequestException(
        'Amount must be positive and within the supported range',
      );
    }

    const cents = Math.round(value * 100);
    if (
      !Number.isSafeInteger(cents) ||
      cents < 1 ||
      Math.abs(value * 100 - cents) > 1e-7
    ) {
      throw new BadRequestException(
        'Amount must be at least 0.01 and have no more than two decimal places',
      );
    }
    return new Prisma.Decimal(cents).dividedBy(100);
  }

  private async lockAccounts(
    tx: Prisma.TransactionClient,
    accountIds: number[],
  ): Promise<void> {
    for (const accountId of [...new Set(accountIds)].sort(
      (left, right) => left - right,
    )) {
      const rows = await tx.$queryRaw<{ id: number }[]>`
        SELECT id FROM accounts WHERE id = ${accountId} FOR UPDATE
      `;
      if (rows.length === 0)
        throw new NotFoundException(`Account ${accountId} not found`);
    }
  }

  private async getLockedBalance(
    tx: Prisma.TransactionClient,
    accountId: number,
  ): Promise<LockedBalance> {
    const transactions = await tx.transaction.findMany({
      where: { OR: [{ accountFromId: accountId }, { accountToId: accountId }] },
      include: { children: { select: { id: true } } },
    });

    let balance = new Prisma.Decimal(0);
    let openHolds = new Prisma.Decimal(0);
    for (const transaction of transactions) {
      if (transaction.status === TransactionStatus.COMPLETED) {
        if (transaction.accountToId === accountId)
          balance = balance.plus(transaction.amount);
        if (transaction.accountFromId === accountId)
          balance = balance.minus(transaction.amount);
      }
      if (
        transaction.status === TransactionStatus.HELD &&
        transaction.accountFromId === accountId &&
        transaction.children.length === 0
      ) {
        openHolds = openHolds.plus(transaction.amount);
      }
    }
    return { balance, available: balance.minus(openHolds) };
  }

  private toAccountObject(account: AccountRecord): AccountObject {
    let balance = new Prisma.Decimal(0);
    let openHolds = new Prisma.Decimal(0);
    const transactions = new Map<
      number,
      TransactionRecord & { direction: TransactionDirection }
    >();

    for (const transaction of account.incoming) {
      transactions.set(transaction.id, { ...transaction, direction: 'IN' });
      if (transaction.status === TransactionStatus.COMPLETED)
        balance = balance.plus(transaction.amount);
    }
    for (const transaction of account.outgoing) {
      transactions.set(transaction.id, { ...transaction, direction: 'OUT' });
      if (transaction.status === TransactionStatus.COMPLETED)
        balance = balance.minus(transaction.amount);
      if (
        transaction.status === TransactionStatus.HELD &&
        transaction.children.length === 0
      ) {
        openHolds = openHolds.plus(transaction.amount);
      }
    }

    const history = [...transactions.values()]
      .sort(
        (left, right) =>
          right.createdAt.getTime() - left.createdAt.getTime() ||
          right.id - left.id,
      )
      .map((transaction) =>
        this.toTransactionObject(transaction, transaction.direction),
      );

    return {
      id: account.id,
      currency: account.currency.trim(),
      balance: balance.toNumber(),
      available: balance.minus(openHolds).toNumber(),
      transactions: history,
    };
  }

  private toMonthlyStats(
    transactions: Iterable<TransactionRecord>,
    ownedAccountIds: Set<number>,
    accountCurrencies: Map<number, string>,
  ): MonthlyStatObject[] {
    const stats = new Map<string, MonthlyStatAggregate>();

    for (const transaction of transactions) {
      if (transaction.status !== TransactionStatus.COMPLETED) continue;
      const ownsFrom =
        transaction.accountFromId != null &&
        ownedAccountIds.has(transaction.accountFromId);
      const ownsTo =
        transaction.accountToId != null &&
        ownedAccountIds.has(transaction.accountToId);
      if (ownsFrom === ownsTo) continue;

      const accountId = ownsFrom
        ? transaction.accountFromId
        : transaction.accountToId;
      if (accountId === null) continue;
      const currency = accountCurrencies.get(accountId);
      if (currency === undefined) continue;
      const month = transaction.createdAt.toISOString().slice(0, 7);
      const key = `${month}:${currency}`;
      let stat = stats.get(key);
      if (!stat) {
        stat = {
          month,
          currency,
          income: new Prisma.Decimal(0),
          expense: new Prisma.Decimal(0),
          count: 0,
        };
        stats.set(key, stat);
      }
      if (ownsTo) stat.income = stat.income.plus(transaction.amount);
      if (ownsFrom) stat.expense = stat.expense.plus(transaction.amount);
      stat.count += 1;
    }

    return [...stats.values()]
      .sort(
        (left, right) =>
          left.month.localeCompare(right.month) ||
          left.currency.localeCompare(right.currency),
      )
      .map(({ month, currency, income, expense, count }) => ({
        month,
        currency,
        income: income.toNumber(),
        expense: expense.toNumber(),
        count,
      }));
  }

  private toTransactionObject(
    transaction: TransactionRecord,
    direction: TransactionDirection,
  ): TransactionObject {
    return {
      id: transaction.id,
      amount: transaction.amount.toNumber(),
      createdAt: transaction.createdAt,
      status: transaction.status,
      accountFromId: transaction.accountFromId,
      accountToId: transaction.accountToId,
      direction,
    };
  }
}
