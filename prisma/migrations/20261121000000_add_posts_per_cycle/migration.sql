-- AlterTable
-- The number of posts the team plans per cycle. Nullable: existing calendars
-- simply have no target until one is set in the calendar settings.
ALTER TABLE `ContentCalendar` ADD COLUMN `postsPerCycle` INTEGER NULL;

-- CreateTable
-- A post count for one cycle that differs from the calendar's postsPerCycle.
-- Only cycles given their own count get a row, so nothing is backfilled.
CREATE TABLE `ContentCycleTarget` (
    `id` VARCHAR(191) NOT NULL,
    `calendarId` VARCHAR(191) NOT NULL,
    `number` INTEGER NOT NULL,
    `posts` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ContentCycleTarget_calendarId_number_key`(`calendarId`, `number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `ContentCycleTarget` ADD CONSTRAINT `ContentCycleTarget_calendarId_fkey` FOREIGN KEY (`calendarId`) REFERENCES `ContentCalendar`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
