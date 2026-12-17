import {
  Field,
  Float,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
  registerEnumType,
} from '@nestjs/graphql';
import { TransactionStatus } from '../generated/prisma/enums.js';

export type TransactionDirection = 'IN' | 'OUT';

registerEnumType(TransactionStatus, { name: 'TransactionStatus' });

@ObjectType()
export class TransactionObject {
  @Field(() => ID)
  id!: number;

  @Field(() => Float)
  amount!: number;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;

  @Field(() => TransactionStatus)
  status!: TransactionStatus;

  @Field(() => Int, { nullable: true })
  accountFromId!: number | null;

  @Field(() => Int, { nullable: true })
  accountToId!: number | null;

  @Field(() => String)
  direction!: TransactionDirection;
}

@ObjectType()
export class AccountObject {
  @Field(() => ID)
  id!: number;

  @Field()
  currency!: string;

  @Field(() => Float)
  balance!: number;

  @Field(() => Float)
  available!: number;

  @Field(() => [TransactionObject])
  transactions!: TransactionObject[];
}

@ObjectType()
export class MonthlyStatObject {
  @Field()
  month!: string;

  @Field()
  currency!: string;

  @Field(() => Float)
  income!: number;

  @Field(() => Float)
  expense!: number;

  @Field(() => Int)
  count!: number;
}

@ObjectType()
export class UserObject {
  @Field(() => ID)
  id!: number;

  @Field()
  name!: string;

  @Field(() => [AccountObject])
  accounts!: AccountObject[];

  @Field(() => [MonthlyStatObject])
  monthlyStats!: MonthlyStatObject[];
}
