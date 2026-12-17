import { Args, Float, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { TransactionObject, UserObject } from './wallet.models.js';
import { WalletService } from './wallet.service.js';

@Resolver(() => UserObject)
export class WalletResolver {
  constructor(private readonly wallet: WalletService) {}

  @Query(() => UserObject, { nullable: true })
  user(@Args('name') name: string): Promise<UserObject | null> {
    return this.wallet.findUser(name);
  }

  @Mutation(() => TransactionObject)
  topUp(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => Float }) amount: number,
  ): Promise<TransactionObject> {
    return this.wallet.topUp(accountId, amount);
  }

  @Mutation(() => TransactionObject)
  withdraw(
    @Args('accountId', { type: () => Int }) accountId: number,
    @Args('amount', { type: () => Float }) amount: number,
  ): Promise<TransactionObject> {
    return this.wallet.withdraw(accountId, amount);
  }

  @Mutation(() => TransactionObject)
  transfer(
    @Args('fromAccountId', { type: () => Int }) fromAccountId: number,
    @Args('toAccountId', { type: () => Int }) toAccountId: number,
    @Args('amount', { type: () => Float }) amount: number,
  ): Promise<TransactionObject> {
    return this.wallet.transfer(fromAccountId, toAccountId, amount);
  }
}
