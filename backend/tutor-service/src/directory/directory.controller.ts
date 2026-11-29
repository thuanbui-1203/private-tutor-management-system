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
import { Messaging, Roles, ZodBody } from '@tms/common';
import { DirectoryQuery, DirectoryService } from './directory.service';

/**
 * The directory of VERIFIED Tutors (docs/08 §4.1), for anyone signed in. Public fields only:
 * never e-mail, phone, files or document numbers.
 */
@ApiTags('tutors')
@Roles('ADMIN', 'STAFF', 'TUTOR', 'PARENT', 'STUDENT')
@Controller('tutors/directory')
export class DirectoryController {
  constructor(private readonly directory: DirectoryService) {}

  @Get()
  list(@Query(new ZodBody(DirectoryQuery)) query: DirectoryQuery) {
    return this.directory.list(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.directory.get(id);
  }
}

/** Keeps the directory's copy of the Sessions (SessionChanged) and approved ratings. */
@Injectable()
export class DirectoryConsumers implements OnModuleInit {
  constructor(
    private readonly messaging: Messaging,
    private readonly directory: DirectoryService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe('SessionChanged', (e, tx) =>
      this.directory.onSessionChanged(e, tx),
    );
    await this.messaging.subscribe('TutorRatingApproved', (e, tx) =>
      this.directory.onRatingApproved(e, tx),
    );
  }
}
