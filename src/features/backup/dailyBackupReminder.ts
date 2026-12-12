export function shouldShowDailyBackupReminder(
  lastLocalChangeAt: number | null,
  lastExportedSnapshotAt: number | null,
  now = Date.now()
): boolean {
  if (!lastLocalChangeAt || !Number.isFinite(lastLocalChangeAt)) return false;
  if (lastLocalChangeAt > now) return false;

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const changedToday = lastLocalChangeAt >= startOfToday.getTime();
  const exportedAfterChange =
    lastExportedSnapshotAt !== null &&
    Number.isFinite(lastExportedSnapshotAt) &&
    lastExportedSnapshotAt >= lastLocalChangeAt;

  return changedToday && !exportedAfterChange;
}
