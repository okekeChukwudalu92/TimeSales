import { useSyncExternalStore } from "react";
import { getSnapshot, subscribe } from "../lib/offline.js";
import { upload } from "../lib/api.js";

export default function UploadStatus() {
  const { online = true, waiting = 0, sales = 0, failed = 0, problem } =
    JSON.parse(useSyncExternalStore(subscribe, getSnapshot) || "{}");
  const what = sales ? `${sales} sale${sales === 1 ? "" : "s"}` : `${waiting} change${waiting === 1 ? "" : "s"}`;
  const text = failed ? `${failed} record(s) couldn't upload: ${problem}`
    : waiting ? `${online ? "" : "Offline · "}${what} not uploaded yet`
    : online ? "All saved online" : "Offline · selling still works";
  return (
    <button onClick={upload}
      className={`block w-full px-4 py-1.5 text-right text-[11px] font-medium ${failed || waiting ? "text-red-600" : "text-slate-400"}`}>
      {text}
    </button>
  );
}
