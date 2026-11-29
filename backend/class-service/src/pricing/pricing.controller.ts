import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, GuestAllowed, Roles, ZodBody, type AuthUser } from '@tms/common';
import { NewPrice, PriceListQuery, PriceUpdate, PricingService } from './pricing.service';

/**
 * The centre's listed price list (docs/10, "Học phí dự kiến"). Anyone, guests included, reads the
 * rows in force today; Staff and the Admin read every row (`all=true`); only the Admin changes it.
 */
@ApiTags('price-list')
@Controller('price-list')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @GuestAllowed()
  @Get()
  list(
    @CurrentUser() actor: AuthUser | undefined,
    @Query(new ZodBody(PriceListQuery)) query: PriceListQuery,
  ) {
    return this.pricing.list(actor, query);
  }

  @Roles('ADMIN')
  @Post()
  create(@CurrentUser() actor: AuthUser, @Body(new ZodBody(NewPrice)) body: NewPrice) {
    return this.pricing.create(actor, body);
  }

  @Roles('ADMIN')
  @Patch(':id')
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBody(PriceUpdate)) body: PriceUpdate,
  ) {
    return this.pricing.update(actor, id, body);
  }

  @Roles('ADMIN')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.pricing.remove(id);
  }
}

@Module({
  controllers: [PricingController],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
