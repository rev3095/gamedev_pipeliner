// Test calibrated silhouettes, independently from ML, art files or network services.
import {spawnSync} from 'node:child_process'
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve, join} from 'node:path'
import assert from 'node:assert/strict'

const checks = fileURLToPath(new URL('.',import.meta.url))
const root = resolve(checks,'..','.pilot-runs')
mkdirSync(root,{recursive:true})
const dir = mkdtempSync(join(root,'calibration-'))
const file = name => join(dir,name)
const blender = process.env.BLENDER_BIN || ['5.2','5.3']
  .map(v=>'C:/Program Files/Blender Foundation/Blender '+v+'/blender.exe')
  .find(p=>existsSync(p)) || 'blender'
function run(bin,args,input) {
  const r = spawnSync(bin,args,{input,windowsHide:true,timeout:90000,maxBuffer:4*1024*1024})
  if (r.error) throw r.error
  if (r.status!==0) throw Error(bin+' failed: '+r.stderr+' '+r.stdout)
  return r.stdout
}
const N=32, size=N*N
function grid(test) {
  const out=[]
  for(let x=0;x<N;x++) for(let y=0;y<N;y++) for(let z=0;z<N;z++)
    if(test(x,y,z)) out.push([x,y,z])
  return out
}
// A solid stepped cross with concavities invisible from the four side views.
const truth=grid((x,y,z)=>{
  const dx=Math.abs(x-15.5),dy=Math.abs(y-15.5)
  const half=z<9?12:z<23?9:5
  return z>=4 && z<28 && Math.max(dx,dy)<half && Math.min(dx,dy)<3
})
const cameras=[
  (x,y,z)=>(31-z)*N+x, (x,y,z)=>(31-z)*N+y,
  (x,y,z)=>(31-z)*N+31-x, (x,y,z)=>(31-z)*N+31-y,
  (x,y,z)=>(31-y)*N+x
]
function project(points,view) {
  const mask=Buffer.alloc(size)
  for (const p of points) mask[view(...p)]=255
  return mask
}
const clip=file('views.mkv')
run('ffmpeg',['-v','error','-f','rawvideo','-pix_fmt','gray','-s','32x32','-r','1',
  '-i','pipe:0','-an','-c:v','ffv1',clip],Buffer.concat(cameras.map(v=>project(truth,v))))
const stream=JSON.parse(run('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',clip])).streams[0]
assert.equal(stream.nb_read_frames,'5')
const bytes=run('ffmpeg',['-v','error','-i',clip,'-f','rawvideo','-pix_fmt','gray','pipe:1'])
assert.equal(bytes.length,size*5)
const masks=cameras.map((_,i)=>bytes.subarray(i*size,(i+1)*size))
function reconstruct(frames,views) {
  assert.equal(frames.length,views.length)
  assert.ok(frames.every(m=>m.length===size && m.includes(255) && m.includes(0)))
  return grid((...p)=>views.every((view,i)=>frames[i][view(...p)]>127))
}
const hull=reconstruct(masks.slice(0,4),cameras.slice(0,4))
function iou(a,b) {
  let intersection=0,union=0
  for(let i=0;i<a.length;i++){if(a[i] && b[i]) intersection++; if(a[i] || b[i]) union++}
  return +(intersection/union).toFixed(4)
}
const scores=cameras.map((v,i)=>iou(project(hull,v),masks[i]))
assert.deepEqual(scores.slice(0,4),[1,1,1,1])
assert.ok(scores[4]>0 && scores[4]<1)
const refined=reconstruct(masks,cameras)
assert.ok(refined.length<hull.length)
writeFileSync(file('occupancy.json'),JSON.stringify(hull))
run(blender,['--background','--factory-startup','--disable-autoexec','--python-exit-code','1',
  '--python',join(checks,'mesh.py'),'--',dir])
assert.equal(readFileSync(file('hull.glb')).toString('ascii',0,4),'glTF')
const report={
  fixture:'32x32 synthetic stepped cross, known orthographic views, binary masks',
  codec:stream.codec_name,frames:Number(stream.nb_read_frames),
  sideViewIoU:scores.slice(0,4),heldOutTopIoU:scores[4],
  originalVoxels:truth.length,sideHullVoxels:hull.length,withTopVoxels:refined.length,
  ...JSON.parse(readFileSync(file('blender.json')))
}
writeFileSync(file('result.json'),JSON.stringify(report,null,2))
console.log(dir,report)
