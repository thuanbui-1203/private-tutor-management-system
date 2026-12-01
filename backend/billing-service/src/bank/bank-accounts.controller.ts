import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import { BankAccountInput, BankAccountsService } from './bank-accounts.service';
import { VN_BANKS } from './vn-banks';

/** Bank details, stored only with consent (ADR-0006). */
@ApiTags('billing')
@Controller('billing')
export class BankAccountsController {
  constructor(private readonly accounts: BankAccountsService) {}

  /** Banks that take NAPAS 247 transfers, for the bank picker (scripts/update-reference-data.mjs). */
  @Get('banks')
  banks() {
    return VN_BANKS.filter((b) => b.transfer).map(({ bin, code, shortName, name }) => ({
      bin,
      code,
      shortName,
      name,
    }));
  }

  /** Your own account (number masked) and the policy version to consent to. */
  @Get('bank-account')
  @Roles('TUTOR', 'ADMIN', 'PARENT', 'STUDENT')
  mine(@CurrentUser() actor: AuthUser) {
    return this.accounts.mine(actor);
  }

  /** Save your account; the body must carry `consent: true` and the policy version. */
  @Put('bank-account')
  @Roles('TUTOR', 'ADMIN', 'PARENT', 'STUDENT')
  save(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodBody(BankAccountInput)) body: BankAccountInput,
  ) {
    return this.accounts.save(actor, body);
  }

  /** Withdraw consent: the full number and holder name are erased, a masked copy stays. */
  @Delete('bank-account/consent')
  @Roles('TUTOR', 'ADMIN', 'PARENT', 'STUDENT')
  withdraw(@CurrentUser() actor: AuthUser) {
    return this.accounts.withdraw(actor);
  }

  /** A Tutor's account, masked, for their "Xem thông tin" page (docs/11 §8). */
  @Get('bank-accounts/tutors/:tutorId')
  @Roles('ADMIN')
  tutorAccount(@Param('tutorId', ParseUUIDPipe) tutorId: string) {
    return this.accounts.tutorAccount(tutorId);
  }

  /** Payers' accounts for the centre's refunds; never a Tutor (docs/08 C10). */
  @Get('bank-accounts')
  @Roles('ADMIN')
  payers() {
    return this.accounts.payerAccounts();
  }
}
