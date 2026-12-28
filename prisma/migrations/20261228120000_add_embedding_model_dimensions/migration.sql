-- Track which embedding produced each stored vector so only vectors matching
-- the current query model and dimensions are compared.
ALTER TABLE "Event" ADD COLUMN "embeddingDimensions" INTEGER;

ALTER TABLE "Comment" ADD COLUMN "embeddingModel" TEXT,
ADD COLUMN "embeddingDimensions" INTEGER;

ALTER TABLE "UserTaste" ADD COLUMN "embeddingModel" TEXT,
ADD COLUMN "embeddingDimensions" INTEGER;
