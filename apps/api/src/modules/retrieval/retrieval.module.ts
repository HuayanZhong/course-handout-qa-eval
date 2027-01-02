import { Module } from "@nestjs/common";

import { DatabaseModule } from "../../database/database.module";
import { ModelModule } from "../../model/model.module";
import { DatabaseRetrievalDataSource } from "./database-retrieval-data-source";
import { RETRIEVAL_DATA_SOURCE } from "./retrieval.ports";
import { RetrievalService } from "./retrieval.service";

@Module({
  imports: [DatabaseModule, ModelModule],
  providers: [
    RetrievalService,
    { provide: RETRIEVAL_DATA_SOURCE, useClass: DatabaseRetrievalDataSource },
  ],
  exports: [RetrievalService],
})
export class RetrievalModule {}
