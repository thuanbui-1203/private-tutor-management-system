import { Module } from '@nestjs/common';
import { FirebaseAuthService } from '../firebase/firebase-auth.service';
import { ContactCopier } from './contact-copier';
import { openClassesCheckerProvider } from './open-classes.checker';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService, FirebaseAuthService, openClassesCheckerProvider, ContactCopier],
  exports: [UsersService, FirebaseAuthService],
})
export class UsersModule {}
