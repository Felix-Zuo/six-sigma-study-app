import { useEffect, useState } from "react";
import { getLearningActivitySyncStatus, subscribeLearningActivitySync, syncLearningActivity } from "../lib/learningActivitySync";

export function LearningActivityPanel() {
  const [status,setStatus]=useState(getLearningActivitySyncStatus);
  useEffect(()=>subscribeLearningActivitySync(setStatus),[]);
  return <section className="fv-settings-card" aria-labelledby="activity-sync-heading">
    <h2 id="activity-sync-heading">学习记录同步</h2>
    <p>日报使用本机的阅读接触量、词和短语的复习结果，以及少量待巩固的词条。设备离线时先保存在手机上。</p>
    <p role="status">{status.message}</p>
    <button type="button" className="fv-primary" disabled={status.phase==="syncing"} onClick={()=>void syncLearningActivity().catch(()=>setStatus(getLearningActivitySyncStatus()))}>同步学习记录</button>
  </section>;
}
