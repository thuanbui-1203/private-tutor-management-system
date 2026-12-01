import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, ZodBody, type AuthUser } from '@tms/common';
import { view } from '../profiles/profiles.service';
import { UpRankQuery, UpRankService } from './uprank.service';

/** "Duyệt Up Rank" (docs/11 §6, S5): the queue and its approval, Admin only. */
@ApiTags('tutors')
@Roles('ADMIN')
@Controller('tutors')
export class UpRankController {
  constructor(private readonly upRank: UpRankService) {}

  @Get('up-rank')
  queue(@Query(new ZodBody(UpRankQuery)) q: UpRankQuery) {
    return this.upRank.queue(q);
  }

  @Get(':id/up-rank')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    return { candidate: await this.upRank.one(id) };
  }

  /** "Duyệt Up Rank": rank + 1, the code's prefix changes, the new rate from next month. */
  @Post(':id/up-rank')
  @HttpCode(200)
  async approve(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return view(await this.upRank.approve(actor, id), true);
  }
}
