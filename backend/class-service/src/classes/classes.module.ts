import { Module } from '@nestjs/common';
import { ClassesController, InternalClassesController } from './classes.controller';
import { CatalogService } from './catalog.service';
import { ClassesService } from './classes.service';

@Module({
  controllers: [ClassesController, InternalClassesController],
  providers: [ClassesService, CatalogService],
  exports: [ClassesService, CatalogService],
})
export class ClassesModule {}
