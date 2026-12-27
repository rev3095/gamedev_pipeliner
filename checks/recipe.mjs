// Reference contract for a *dry run*, never a permission to dispatch a job.
// "catalog" and "terms" must come from trusted local records, not a UI request.
import {createHash} from 'node:crypto'
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const fields = ['composition','palette','silhouette','tone','texture','line']
const requireThat = (ok,message)=>{if(!ok)throw new Error(message)}
function exactKeys(value,keys) {
  requireThat(value && Object.getPrototypeOf(value)===Object.prototype &&
    Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k)),'schema')
}
const idOK = value => typeof value==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value)
const hashOK = value => typeof value==='string' && /^[a-f0-9]{64}$/.test(value)
export function compile(request,catalog,terms) {
  exactKeys(request,['project','references','words','seed','count'])
  const {project,references,words,seed,count}=request
  requireThat(idOK(project) && Number.isInteger(seed) && seed>=0 && seed<=4294967295 &&
    Number.isInteger(count) && count>=1 && count<=12,'limits')
  requireThat(Array.isArray(references) && references.length>0 && references.length<=16,'references')
  const ids=new Set()
  const channels=references.map(ref=>{
    exactKeys(ref,['id','revision','weights'])
    const {id,revision,weights}=ref
    requireThat(idOK(id) && !ids.has(id),'duplicate or invalid id')
    ids.add(id)
    const src=catalog.get(id)
    requireThat(src && src.project===project && src.origin==='user_original' &&
      src.approved===true && src.sha===revision && hashOK(revision) &&
      digest(src.bytes)===revision,'unapproved reference or changed bytes')
    requireThat(weights && Object.getPrototypeOf(weights)===Object.prototype &&
      Object.keys(weights).length>0 && Object.keys(weights).every(f=>fields.includes(f) &&
        Number.isInteger(weights[f]) && weights[f]>0 && weights[f]<=100),'invalid controls')
    return {id,revision,weights:Object.fromEntries(fields.filter(k=>Object.hasOwn(weights,k)).map(k=>[k,weights[k]]))}
  })
  requireThat(Array.isArray(words) && words.length<=32 && new Set(words).size===words.length,'words')
  const tags=words.map(id=>{
    const entry=terms.get(id)
    requireThat(idOK(id) && entry && entry.project===project && entry.approved===true &&
      (entry.origin==='user_text' || (entry.origin==='user_analysis' &&
        channels.some(c=>c.id===entry.source && c.revision===entry.revision &&
          Object.hasOwn(c.weights,entry.field)))),'unapproved term')
    requireThat(typeof entry.text==='string' && entry.text.trim().length>0 &&
      entry.text.length<=80 && !/[\r\n]|:\/\//.test(entry.text),'term content')
    return {id,text:entry.text}
  })
  const recipe={version:1,mode:'dry-run',project,channels,tags,seed,count}
  return {recipe,key:digest(JSON.stringify(recipe))}
}

// Application-level review, with no legal conclusion. "key" must cover the
// actual candidate bytes, recipe and comparison report, not just the seed.
export function stageAfterReview(key,review) {
  requireThat(hashOK(key) && review?.key===key,'stale review')
  return review.coverage==='documented' && review.result==='no_open_flags' &&
    review.humanApproved===true ? 'ready_for_local_storyboard' : 'hold'
}
