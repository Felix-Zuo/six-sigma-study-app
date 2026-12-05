// Read-only bridge for a private daily report. Credentials are read from a file,
// never printed, placed in command arguments, or returned in the report.
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const endpoint='https://fly-view-personal.vercel.app';
export async function readLearningActivity({date,configPath,fetchImpl=fetch}){
  if(!/^20\d\d-\d\d-\d\d$/.test(date??'')||new Date(`${date}T00:00:00Z`).toISOString().slice(0,10)!==date)throw new Error('Use --date YYYY-MM-DD (Asia/Shanghai).');
  const config=JSON.parse(await fs.readFile(configPath,'utf8'));
  if(config.endpoint!==endpoint||typeof config.token!=='string'||config.token.length<16||/\s/.test(config.token))throw new Error('Invalid private Fly View connection configuration.');
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),35000);
  try{
    const response=await fetchImpl(`${endpoint}/api/learning-activity?date=${encodeURIComponent(date)}`,{method:'GET',redirect:'error',cache:'no-store',headers:{Authorization:`Bearer ${config.token}`,Accept:'application/json'},signal:controller.signal});
    if(!response.ok)throw new Error(`Learning activity unavailable (HTTP ${response.status}); do not report zero learning.`);
    const report=await response.json();
    if(report.schemaVersion!==1||report.day!==date||report.timeZone!=='Asia/Shanghai'||!['partial','no-data'].includes(report.availability)||!Array.isArray(report.devices)||report.coverage?.complete!==false)throw new Error('Learning activity response is invalid; do not infer missing activity.');
    return report;
  }catch(error){if(error?.name==='AbortError')throw new Error('Learning activity read timed out; data availability is unknown.');throw error;}
  finally{clearTimeout(timer);}
}
async function main(){
  const args=process.argv.slice(2);const options={};
  for(let i=0;i<args.length;i+=2){if(!['--date','--config','--output'].includes(args[i])||!args[i+1])throw new Error('Usage: node scripts/read-learning-activity.mjs --date YYYY-MM-DD --config PRIVATE_JSON [--output REPORT_JSON]');options[args[i]]=args[i+1];}
  if(!options['--config'])throw new Error('--config PRIVATE_JSON is required.');
  const report=await readLearningActivity({date:options['--date'],configPath:options['--config']});const json=JSON.stringify(report,null,2)+'\n';
  if(options['--output']){await fs.mkdir(path.dirname(path.resolve(options['--output'])),{recursive:true});await fs.writeFile(options['--output'],json,{mode:0o600});console.log(JSON.stringify({ok:true,day:report.day,availability:report.availability,deviceCount:report.devices.length,output:path.resolve(options['--output'])}));}
  else process.stdout.write(json);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(error=>{console.error(JSON.stringify({ok:false,availability:'unavailable',message:error?.message?.includes('Learning activity')||error?.message?.startsWith('Use ')||error?.message?.startsWith('--config')||error?.message?.startsWith('Usage:')?error.message:'Cannot read private learning activity; do not infer zero learning.'}));process.exitCode=1;});
