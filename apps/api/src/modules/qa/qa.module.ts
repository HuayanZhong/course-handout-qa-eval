import { Module } from "@nestjs/common";

import { DatabaseModule } from "../../database/database.module";
import { QaPersistenceService } from "../../database/qa-persistence.service";
import { ModelModule } from "../../model/model.module";
import { RetrievalModule } from "../retrieval/retrieval.module";
import { DefaultConfigSnapshotProvider, DefaultHandoutStatusProvider } from "./default-ports";
import { QaController } from "./qa.controller";
import { CONFIG_SNAPSHOT_PORT, HANDOUT_STATUS_PORT, QA_PERSISTENCE } from "./qa.ports";
import { QaService } from "./qa.service";

@Module({
  imports: [DatabaseModule, ModelModule, RetrievalModule],
  controllers: [QaController],
  providers: [
    QaService,
    { provide: QA_PERSISTENCE, useExisting: QaPersistenceService },
    { provide: CONFIG_SNAPSHOT_PORT, useClass: DefaultConfigSnapshotProvider },
    { provide: HANDOUT_STATUS_PORT, useClass: DefaultHandoutStatusProvider },
  ],
  exports: [QaService],
})
export class QaModule {}
