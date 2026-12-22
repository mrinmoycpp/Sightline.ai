-- Drop the global dataset name unique index so each workspace scopes its own dataset names.
DROP INDEX IF EXISTS "EvaluationDataset_name_key";

-- CreateIndex
CREATE UNIQUE INDEX "EvaluationDataset_organizationId_name_key" ON "EvaluationDataset"("organizationId", "name");
