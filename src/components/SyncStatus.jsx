import { useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { getStatus, subscribe } from "../lib/sync.js";

const LABELS = {
  starting: "Checking backup…",
  "signed-out": "Cloud backup is off. Tap to turn it on",
  empty: "Nothing to back up yet",
  pending: "Offline. Saved on this phone, waiting to upload",
  uploading: "Uploading…",
  synced: "All synced",
  conflict: "Backup paused. Tap to fix",
  error: "Upload failed, will retry",
};

export default function SyncStatus() {
  const { state } = useSyncExternalStore(subscribe, getStatus);
  const bad = state === "conflict" || state === "error" || state === "signed-out";
  return (
    <Link to="/sync" className={`block px-4 py-1.5 text-[11px] font-medium text-right ${bad ? "text-red-600" : "text-slate-400"}`}>
      {LABELS[state]}
    </Link>
  );
}
