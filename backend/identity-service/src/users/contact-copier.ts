import { Injectable, type OnModuleInit } from '@nestjs/common';
import { Messaging } from '@tms/common';
import { UsersService } from './users.service';

/**
 * Keeps the contact card of Tutors, Parents and Students on their account (docs/11 S1): their own
 * service owns it (tutor profile, student-service records); this copy feeds the Admin's
 * searchable lists ("Người dùng", "Gia sư").
 */
@Injectable()
export class ContactCopier implements OnModuleInit {
  constructor(
    private readonly messaging: Messaging,
    private readonly users: UsersService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe('TutorContactChanged', (event, tx) =>
      this.users.copyContact(tx, event.data.tutorId, event.data),
    );
    await this.messaging.subscribe('FamilyContactChanged', (event, tx) =>
      this.users.copyContact(tx, event.data.userId, event.data),
    );
  }
}
