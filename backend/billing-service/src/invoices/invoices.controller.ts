import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import { InvoiceQuery, InvoicesService } from './invoices.service';
import { LifecycleService, VoidInput } from './lifecycle.service';

@ApiTags('billing')
@Controller('billing')
export class InvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly lifecycle: LifecycleService,
  ) {}

  /** Tuition is the centre's (docs/08 C10): no Tutor on any Invoice endpoint (403). */
  @Get('invoices')
  @Roles('ADMIN', 'STAFF')
  list(@Query(new ZodBody(InvoiceQuery)) query: InvoiceQuery) {
    return this.invoices.list(query);
  }

  /** The centre's console (docs/08 P7): overdue Invoices and what is still owed on them. */
  @Get('invoices/dashboard')
  @Roles('ADMIN', 'STAFF')
  dashboard() {
    return this.invoices.dashboard();
  }

  @Get('invoices/:id')
  @Roles('ADMIN', 'STAFF', 'PARENT', 'STUDENT')
  get(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.get(actor, id);
  }

  /** Void an issued, unpaid Invoice and issue its replacement (BR-BI-04). */
  @Post('invoices/:id/void')
  @Roles('ADMIN', 'STAFF')
  void(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(VoidInput)) body: VoidInput,
  ) {
    return this.lifecycle.voidAndReplace(actor, id, body);
  }

  /** One Student's issued Invoices, for the Payer's billing screen. */
  @Get('students/:id/invoices')
  @Roles('ADMIN', 'STAFF', 'PARENT', 'STUDENT')
  ofStudent(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.ofStudent(actor, id);
  }

  /** The Enrollment invoice of a Monthly-fee Enrollment (BR-BI-06). */
  @Get('enrollments/:enrollmentId/invoice')
  @Roles('ADMIN', 'STAFF', 'PARENT', 'STUDENT')
  enrollmentInvoice(
    @CurrentUser() actor: AuthUser,
    @Param('enrollmentId', ParseUUIDPipe) enrollmentId: string,
  ) {
    return this.invoices.enrollmentInvoice(actor, enrollmentId);
  }
}
