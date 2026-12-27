import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile,digest,stageAfterReview} from './recipe.mjs'
import {DatabaseSync} from 'node:sqlite'

const project='demo'
const bytes=Buffer.from('test sketch')
const revision=digest(bytes)
const own={origin:'user_original',project,approved:true,bytes,sha:revision}
const catalog=new Map([['art',own],['search',{...own,origin:'research'}],
  ['near',{...own,origin:'third_party_upload'}],['other',{...own,project:'elsewhere'}],
  ['unchecked',{...own,approved:false}],['replaced',{...own,bytes:Buffer.from('different')}]])
const tag={project,approved:true,origin:'user_analysis',source:'art',revision,field:'tone',text:'낮은 채도'}
const terms=new Map([['soft',tag],['web',{...tag,origin:'research',text:'external'}],
  ['line',{...tag,field:'line'}],['revoked',{...tag,approved:false}]])
const ref={id:'art',revision,weights:{tone:45,composition:80}}
const request={project,references:[ref],words:['soft'],seed:57,count:4}
const build=(opts={})=>compile({...request,...opts},catalog,terms)
const rejectsRef=patch=>assert.throws(()=>build({references:[{...ref,...patch}]}))

test('dry run exports selected channels only, without bytes or research',()=>{
  const {recipe}=build()
  assert.deepEqual(recipe.channels[0].weights,{composition:80,tone:45})
  assert.equal(recipe.mode,'dry-run')
  assert.ok(!/bytes|external|research|search/.test(JSON.stringify(recipe)))
})
for (const id of ['search','near','other','unchecked','replaced','missing'])
  test('reject '+id,()=>rejectsRef({id}))
test('reject stale revision',()=>rejectsRef({revision:digest('old')}))
test('reject empty or repeated selection',()=>{
  for (const references of [[],[ref,ref]]) assert.throws(()=>build({references}))
})
test('reject side channel in request or nested reference',()=>{
  assert.throws(()=>build({researchNotes:'external'}))
  rejectsRef({url:'external'})
})
test('reject non-selected, research and revoked tags',()=>{
  for (const id of ['line','web','revoked']) assert.throws(()=>build({words:[id]}))
})
test('reject invalid controls, counts and seeds',()=>{
  for(const weights of [{},{tone:0},{tone:101},{line:NaN},{other:20}]) rejectsRef({weights})
  for(const patch of [{count:0},{count:13},{seed:-1}]) assert.throws(()=>build(patch))
})
test('recipe key is stable but tracks edits',()=>{
  assert.equal(build().key,build({references:[{...ref,weights:{composition:80,tone:45}}]}).key)
  assert.notEqual(build().key,build({seed:58}).key)
  assert.notEqual(build().key,build({references:[{...ref,weights:{tone:50}}]}).key)
})
test('hold on missing coverage, risk or missing approval, invalidate on changed candidate',()=>{
  const key=digest('candidate and report v1')
  const review={key,coverage:'documented',result:'no_open_flags',humanApproved:true}
  assert.equal(stageAfterReview(key,review),'ready_for_local_storyboard')
  for(const patch of [{coverage:'unknown'},{result:'flagged'},{humanApproved:false}])
    assert.equal(stageAfterReview(key,{...review,...patch}),'hold')
  assert.throws(()=>stageAfterReview(digest('candidate and report v2'),review))
})
test('SQLite reserves one job per recipe even after an unknown dispatch result',()=>{
  const db=new DatabaseSync(':memory:')
  try {
    db.exec("CREATE TABLE jobs (key TEXT PRIMARY KEY, state TEXT NOT NULL)")
    const insert=db.prepare("INSERT INTO jobs VALUES (?, 'queued') ON CONFLICT(key) DO NOTHING")
    assert.equal(insert.run(build().key).changes,1)
    db.exec("UPDATE jobs SET state='unknown'")
    assert.equal(insert.run(build().key).changes,0)
    assert.equal(db.prepare("SELECT state FROM jobs").get().state,'unknown')
  } finally {db.close()}
})
