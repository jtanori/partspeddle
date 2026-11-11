-- AlterTable
ALTER TABLE "Listing" ALTER COLUMN "vehicleId" DROP NOT NULL,
ALTER COLUMN "partCategoryId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "trim" TEXT,
    "submodel" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "part_categories" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "system" TEXT NOT NULL DEFAULT 'GENERAL',
    "description" TEXT,
    "parent_id" TEXT,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "part_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oem_parts" (
    "id" TEXT NOT NULL,
    "part_number" TEXT NOT NULL,
    "normalized_number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" TEXT,
    "manufacturer" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oem_parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fitment" (
    "id" TEXT NOT NULL,
    "oem_part_id" TEXT NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "position" TEXT,
    "notes" TEXT,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "source" TEXT NOT NULL DEFAULT 'NHTSA',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fitment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interchange" (
    "id" TEXT NOT NULL,
    "part_a_id" TEXT NOT NULL,
    "part_b_id" TEXT NOT NULL,
    "interchange_group" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interchange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vin_cache" (
    "vin" VARCHAR(17) NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "engine" TEXT,
    "decoded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vin_cache_pkey" PRIMARY KEY ("vin")
);

-- CreateIndex
CREATE INDEX "vehicles_make_model_year_idx" ON "vehicles"("make", "model", "year");

-- CreateIndex
CREATE UNIQUE INDEX "part_categories_slug_key" ON "part_categories"("slug");

-- CreateIndex
CREATE INDEX "part_categories_slug_idx" ON "part_categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "oem_parts_normalized_number_key" ON "oem_parts"("normalized_number");

-- CreateIndex
CREATE INDEX "oem_parts_part_number_idx" ON "oem_parts"("part_number");

-- CreateIndex
CREATE INDEX "oem_parts_normalized_number_idx" ON "oem_parts"("normalized_number");

-- CreateIndex
CREATE INDEX "fitment_oem_part_id_idx" ON "fitment"("oem_part_id");

-- CreateIndex
CREATE INDEX "fitment_vehicle_id_idx" ON "fitment"("vehicle_id");

-- CreateIndex
CREATE UNIQUE INDEX "fitment_oem_part_id_vehicle_id_key" ON "fitment"("oem_part_id", "vehicle_id");

-- CreateIndex
CREATE INDEX "interchange_part_a_id_idx" ON "interchange"("part_a_id");

-- CreateIndex
CREATE INDEX "interchange_part_b_id_idx" ON "interchange"("part_b_id");

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_partCategoryId_fkey" FOREIGN KEY ("partCategoryId") REFERENCES "part_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_categories" ADD CONSTRAINT "part_categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "part_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "oem_parts" ADD CONSTRAINT "oem_parts_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "part_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fitment" ADD CONSTRAINT "fitment_oem_part_id_fkey" FOREIGN KEY ("oem_part_id") REFERENCES "oem_parts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fitment" ADD CONSTRAINT "fitment_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
