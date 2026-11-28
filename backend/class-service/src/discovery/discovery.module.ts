import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { Messaging } from '@tms/common';
import { CatalogService } from '../classes/catalog.service';
import { ClassesModule } from '../classes/classes.module';
import { StudentClient } from '../enrollments/student.client';
import {
  FavouritesController,
  LearningRequestsController,
  ProposalsController,
} from './discovery.controller';
import { DiscoveryService } from './discovery.service';

/** Keeps the catalog's copy of the Sessions (SessionChanged, docs/08 §4.1). */
@Injectable()
class DiscoveryConsumers implements OnModuleInit {
  constructor(
    private readonly messaging: Messaging,
    private readonly catalog: CatalogService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.messaging.subscribe('SessionChanged', (e, tx) =>
      this.catalog.onSessionChanged(e, tx),
    );
  }
}

@Module({
  imports: [ClassesModule],
  controllers: [FavouritesController, ProposalsController, LearningRequestsController],
  providers: [DiscoveryService, DiscoveryConsumers, StudentClient],
})
export class DiscoveryModule {}
