import { useEffect, useState } from "react";
import { getLearningActivitySyncStatus, subscribeLearningActivitySync, syncLearningActivity } from "../lib/learningActivitySync";

export function LearningActivityPanel() {
  const [status,setStatus]=useState(getLearningActivitySyncStatus);
  useEffect(()=>subscribeLearningActivitySync(setStatus),[]);
  return <section className="fv-settings-card" aria-labelledby="activity-sync-heading">
    <h2 id="activity-sync-heading" className="sr-only">学习记录同步状态</h2>
    <p>阅读与复习记录会自动上传。离线时留在本机，联网后继续。</p>
    <p role="status">{status.message}</p>
    {status.phase==="error" && <button type="button" className="fv-primary" onClick={()=>void syncLearningActivity().catch(()=>setStatus(getLearningActivitySyncStatus()))}>重试学习记录同步</button>}
  </section>;
}
