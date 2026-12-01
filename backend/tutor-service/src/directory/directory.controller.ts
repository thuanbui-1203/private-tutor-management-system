import {
  Controller,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
  Query,
  type OnModuleInit,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  GuestAllowed,
  LearnerSlotsClient,
  Messaging,
  resolveSlots,
  Roles,
  scheduleMatchQuery,
  ZodBody,
  type AuthUser,
} from '@tms/common';
import { z } from 'zod';
import { ViolationsService } from '../violations/violations.service';
import { DirectoryQuery, DirectoryService } from './directory.service';

const ProfileQuery = z.object({
  ...scheduleMatchQuery,
  mode: z.enum(['OFFLINE', 'ONLINE']).optional(),
  grade: z.coerce.number().int().min(1).max(12).optional(),
});

/**
 * The directory of VERIFIED Tutors (docs/08 §4.1), for anyone, guests included (docs/10: the
 * gateway rate-limits guests). Public fields only: never e-mail, phone, files or document numbers.
 */
@ApiTags('tutors')
@GuestAllowed()
@Roles('ADMIN', 'STAFF', 'TUTOR', 'PARENT', 'STUDENT')
@Controller('tutors/directory')
export class DirectoryController {
  private readonly learners = new LearnerSlotsClient();

  constructor(private readonly directory: DirectoryService) {}

  @Get()
  async list(
    @CurrentUser() actor: AuthUser | undefined,
    @Query(new ZodBody(DirectoryQuery)) query: DirectoryQuery,
  ) {
    return this.directory.list(query, await resolveSlots(this.learners, actor, query));
  }

  @Get(':id')
  async get(
    @CurrentUser() actor: AuthUser | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodBody(ProfileQuery)) query: z.infer<typeof ProfileQuery>,
  ) {
    const slots = await resolveSlots(this.learners, actor, { ...query, sort: undefined });
    return this.directory.get(id, { slots, mode: query.mode, grade: query.grade });
  }
}

/** Keeps the directory's copy of the Sessions (SessionChanged) and approved ratings. */
@Injectable()
export class DirectoryConsumers implements OnModuleInit {
  constructor(
    private readonly messaging: Messaging,
    private readonly directory: DirectoryService,
    private readonly violations: ViolationsService,
  ) {}

  async onModuleInit(): Promise<void> {
    // One queue per event: the directory's copy, then violation detection (docs/11 §5).
    await this.messaging.subscribe('SessionChanged', async (e, tx) => {
      await this.directory.onSessionChanged(e, tx);
      await this.violations.onSessionChanged(e, tx);
    });
    await this.messaging.subscribe('HomeworkGradingOverdue', (e, tx) =>
      this.violations.onHomeworkOverdue(e, tx),
    );
    await this.messaging.subscribe('TutorRatingApproved', (e, tx) =>
      this.directory.onRatingApproved(e, tx),
    );
    await this.messaging.subscribe('PriceListChanged', (e, tx) =>
      this.directory.onPriceList(e, tx),
    );
  }
}
