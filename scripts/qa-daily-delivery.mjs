import assert from "node:assert/strict";
import { released, deliveryTime } from "../server/daily-delivery.mjs";
import { calendarDate, draftMaterial } from "./daily-learning.mjs";

for (const [id, time] of [["daily-reading-2026-12-02","2026-12-01T23:30:00Z"], ["daily-report-2026-12-02","2026-12-02T08:30:00Z"]]) {
  const at=Date.parse(time);
  assert.equal(deliveryTime(id),at);
  assert.equal(released({id},at-1),false);
  assert.equal(released({id},at),true);
  assert.equal(released({id,deletedAt:time},at-1),true);
}
assert.equal(released({id:"my-material"},0),true);
assert.throws(()=>calendarDate("2026-02-30"));
const input={title:"A Short Walk",article:"Someone left a small sign on our street. ".repeat(34).trim(),questions:["What happened?","How would you respond?","Why might people disagree?"]};
const material=draftMaterial("article","2026-12-02",input,"2026-12-01T22:00:00Z");
assert.equal(material.id,"daily-reading-2026-12-02");assert.equal(material.textZh,"");assert.deepEqual(material.terms,[]);
assert.ok(material.textEn.startsWith(input.article));assert.ok(material.textEn.includes(input.questions[2]));
assert.throws(()=>draftMaterial("article","2026-12-02",{...input,article:"too short"},""));
assert.throws(()=>draftMaterial("article","2026-12-02",{...input,article:input.article+" 中文"},""));
assert.equal(draftMaterial("report","2026-12-02",{body:"截至同步时刻的学习记录。"},"").id,"daily-report-2026-12-02");
console.log("PASS: Shanghai release boundaries, lookup before release, tombstones, stable daily IDs and immersive article format.");
