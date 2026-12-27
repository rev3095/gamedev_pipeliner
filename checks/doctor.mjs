// Read-only discovery. Never starts a session, requests inference or reads artwork.
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

const cwd = resolve(fileURLToPath(new URL('..',import.meta.url)))
function orca(...args) {
  const r=spawnSync(process.platform==='win32'?'orca.exe':'orca',
    [...args,'--environment','local','--json'],{cwd,encoding:'utf8',windowsHide:true,
      maxBuffer:8*1024*1024,timeout:30000})
  if(r.error) throw r.error
  const response=JSON.parse(r.stdout)
  if (!response.ok) throw new Error(response.error?.code||'Orca not ready')
  return response.result
}
function diagnose(label,fn) {
  try { console.log(label,fn()) }
  catch(e){console.log(label,'unknown:',e.message);process.exitCode=1}
}
function git(...args) {
  const r=spawnSync('git',args,{cwd,encoding:'utf8',windowsHide:true,timeout:5000})
  if (r.error) throw r.error
  return r.status===0 ? r.stdout.trim() : ''
}
diagnose('Git worktree base',()=>{
  if(git('rev-parse','--is-inside-work-tree')!=='true') throw Error('Open the Git project root.')
  const current=git('symbolic-ref','--short','-q','HEAD')||'detached'
  const head=git('rev-parse','--verify','-q','HEAD^{commit}')
  const candidates=['main','origin/main','master','origin/master']
    .filter(ref=>git('rev-parse','--verify','-q',ref+'^{commit}'))
  if(!head && !candidates.length)
    throw Error('No HEAD or common base. Check git branch -a, fetch existing refs or create the first commit. See ORCA_MAIN.md.')
  return {current,head:head.slice(0,12)||'unborn',candidates}
})
diagnose('Orca',()=>{
  const status=orca('status')
  return [status.runtime?.appVersion,status.runtime?.state]
})
diagnose('Astra in local catalog',()=>orca('agent','models','--agent','codex')
  .models.some(m=>m.id==='gpt-6.3-astra'))
diagnose('Workspace',()=>{
  const found=orca('worktree','show','--worktree','path:'+cwd)
  return found ? 'resolved' : 'unresolved'
})
async function get(path) {
  const response=await fetch('http://127.0.0.1:8188/'+path,
    {redirect:'error',signal:AbortSignal.timeout(6000)})
  if(!response.ok) throw new Error('HTTP '+response.status)
  return response.json()
}
try {
  const stats=await get('system_stats')
  console.log('ComfyUI',stats.system.comfyui_version)
  const models={checkpoints:/^sd_xl_base_1\.0\.safetensors$/i,
    vae:/^sdxl_vae_fp16_fix\.safetensors$/i,
    controlnet:/^controlnet-union-sdxl-promax\.safetensors$/i,
    diffusion_models:/wan|ltx|hunyuan/i,clip_vision:/clip/i}
  for (const [dir,re] of Object.entries(models)) {
    const files=await get('models/'+dir)
    console.log(dir,{listed:files.length,matching:files.filter(item=>re.test(item)).length})
  }
  const nodes=['CheckpointLoaderSimple','VAELoader','CLIPTextEncode','LoadImage',
    'ControlNetLoader','SetUnionControlNetType','ControlNetApplyAdvanced','Canny',
    'VAEEncode','KSampler','VAEDecode','SaveImage','Wan22ImageToVideoLatent',
    'LTXVImgToVideo','Hunyuan3Dv2ConditioningMultiView','SaveGLB']
  const missing=[]
  for(const node of nodes) {
    const info=(await get('object_info/'+node))[node]
    if(!info) missing.push(node)
    if (node==='SetUnionControlNetType' && info)
      console.log('Control modes',info.input.required.type[1]?.options??info.input.required.type[0])
  }
  console.log('Node discovery only',{tested:nodes.length,missing})
} catch (e) {console.log('ComfyUI unknown:',e.cause?.code??e.message);process.exitCode=1}
