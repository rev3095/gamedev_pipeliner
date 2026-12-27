import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const path=name=>new URL('../'+name,import.meta.url)
const read=name=>readFileSync(path(name),'utf8').replaceAll('\r\n','\n')
const short=['첫 세션 · 앱 구현','세션 연결','분석 전용 검색','2D 제작과 검수','시네마틱 제작','게임용 3D','작품 요청서','내 그림 분석','분리된 연구','골든 세트 검수','영상 샷 명세','3D 작업표','독립 검수','메타 프롬프트']
const lib=read('PROMPTS.md').split(/^## /m).slice(1).map((chunk,i)=>{
  const [num,title]=chunk.split('\n')[0].split(' · ')
  assert.equal(num,String(i+1).padStart(2,'0'))
  const body=chunk.split('```text\n')[1].split('\n```')[0]
  assert.ok(body && title)
  return {num,title,short:short[i],body}
})
assert.equal(lib.length,13)
lib.push({num:'M',title:short[13],short:short[13],body:read('ORCA_META.md').trim()})
const prev=read('prompt-kit.html')
const next=prev.replace(/(<script id="library" type="application\/json">).*?(<\/script>)/s,
  (_,a,b)=>a+JSON.stringify(lib).replaceAll('<','\\u003c')+b)
assert.ok(next.includes('첫 세션 · 앱 구현'))
if(process.argv.includes('--check'))assert.ok(next===prev,'run node checks/sync-prompts.mjs')
else writeFileSync(path('prompt-kit.html'),next)
console.log(lib.length+' prompts checked')
