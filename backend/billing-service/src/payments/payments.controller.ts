import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles, ZodBody, type AuthUser } from '@tms/common';
import type { InternalOpenInvoicesResponse } from '@tms/contracts';
import { InvoiceMailService } from './invoice-mail.service';
import { PaymentInput, PaymentsService, ReversalInput, RevenueQuery } from './payments.service';

@ApiTags('billing')
@Controller('billing')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly mail: InvoiceMailService,
  ) {}

  /**
   * "Gửi hóa đơn qua email" (docs/10): to the Payer's address, with the VietQR while money is
   * owed; at most 3 per Invoice per hour. The Payer, Staff, the Admin (a minor reader → 403).
   */
  @Post('invoices/:id/email')
  @HttpCode(HttpStatus.OK)
  @Roles('ADMIN', 'STAFF', 'PARENT', 'STUDENT')
  email(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.mail.send(actor, id);
  }

  /** Record money received; never more than what is still owed (BR-BI-07). */
  @Post('invoices/:id/payments')
  @Roles('ADMIN', 'STAFF')
  record(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(PaymentInput)) body: PaymentInput,
  ) {
    return this.payments.record(actor, id, body);
  }

  /** Cancel a wrongly recorded Payment (Payments are never edited or deleted). */
  @Post('payments/:id/reversal')
  @Roles('ADMIN', 'STAFF')
  reverse(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(ReversalInput)) body: ReversalInput,
  ) {
    return this.payments.reverse(actor, id, body);
  }

  @Get('students/:id/balance')
  @Roles('ADMIN', 'STAFF', 'PARENT', 'STUDENT')
  balance(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.balance(actor, id);
  }

  /** The centre's money: Admin only, not Staff work nor a Tutor's (docs/08 C2, C10). */
  @Get('reports/revenue')
  @Roles('ADMIN')
  revenue(@Query(new ZodBody(RevenueQuery)) query: RevenueQuery) {
    return this.payments.revenue(query);
  }

  /**
   * Always the centre's account (BILLING_BANK_*, docs/08 C10), never a Tutor's, so Staff may
   * show it to a family too.
   */
  @Get('invoices/:id/qr')
  @Roles('ADMIN', 'STAFF', 'PARENT', 'STUDENT')
  qr(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.qr(actor, id);
  }
}

/** Service-to-service; the gateway never routes /internal/**. */
@ApiTags('internal')
@Public()
@Controller('internal')
export class InternalPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** BR-ST-08: student-service refuses Anonymisation while any of these exist. */
  @Get('students/:id/open-invoices')
  async openInvoices(
    @Param('id', ParseUUIDPipe) studentId: string,
  ): Promise<InternalOpenInvoicesResponse> {
    return { studentId, invoiceIds: await this.payments.openInvoiceIds(studentId) };
  }
}
