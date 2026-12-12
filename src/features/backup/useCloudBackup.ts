import { useSyncExternalStore } from "react";
import { getCloudBackupSnapshot, subscribeCloudBackup } from "./engine";

export function useCloudBackup() {
  return useSyncExternalStore(
    subscribeCloudBackup,
    getCloudBackupSnapshot,
    getCloudBackupSnapshot
  );
}
