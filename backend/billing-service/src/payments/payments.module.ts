import { Module } from '@nestjs/common';
import { BankModule } from '../bank/bank.module';
import { ChargesModule } from '../charges/charges.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { InternalPaymentsController, PaymentsController } from './payments.controller';
import { InvoiceMailService } from './invoice-mail.service';
import { PaymentsService } from './payments.service';

@Module({
  imports: [ChargesModule, InvoicesModule, BankModule],
  controllers: [PaymentsController, InternalPaymentsController],
  providers: [PaymentsService, InvoiceMailService],
})
export class PaymentsModule {}
