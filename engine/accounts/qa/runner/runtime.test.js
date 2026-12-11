import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkpointKey, exclusive, executeRun, newRun, interrupted } from './runtime.js'

const registryFor = (...actions) => actions.map((run,i) => ({ id:'test-'+i,title:'Test '+i,section:1,
  source:'domain', profiles:['quick'],timeout:20,run }))
function rig(registry, controller=new AbortController()) {
  const run = newRun(registry,'quick',{})
  let snapshots = 0
  const discarded = []
  const owned = []
  const exec = () => executeRun({ run,registry,signal:controller.signal,guard(){},save(){ snapshots++ },owned,
    cleanup:async name => { discarded.push(name) } })
  return { run,exec,discarded,owned,get saves() { return snapshots } }
}

test('Runner detects controlled faulty assertion and preserves profile SKIP', async () => {
  const registry = registryFor(q => q.equal('fault injected',1,2),q => q.equal('valid',1,1))
  registry[1].profiles=['full']
  const r = rig(registry)
  assert.equal(r.run.tests[0].status,'NOT RUN')
  await r.exec()
  assert.deepEqual(r.run.tests.map(row => row.status),['FAIL','SKIP'])
  assert.deepEqual(r.run.tests[0].assertions[0],{ label:'fault injected',actual:1,expected:2,pass:false })
})

test('Runner timeout blocks rather than passing, and cleans owned fixtures', async () => {
  const r = rig(registryFor(async q => {
    q.database()
    await new Promise(resolve => q.signal.addEventListener('abort',resolve,{ once:true }))
    q.tick()
  }))
  await r.exec()
  assert.equal(r.run.tests[0].status,'BLOCKED')
  assert.equal(r.run.tests[0].error,'QA_TIMEOUT')
  assert.equal(r.discarded.length,1)
  assert.equal(r.owned.length,0)
})

test('Runner interrupted test is replayed, completed results persist, untouched remain NOT RUN', async () => {
  const controller = new AbortController()
  let calls = 0
  const registry = registryFor(q => q.equal('committed pass',true,true),q => {
    if (++calls === 1) controller.abort(new Error('user stop'))
    q.tick()
  },q => q.equal('last',1,1))
  const r = rig(registry,controller)
  await assert.rejects(r.exec(),/user stop/)
  assert.deepEqual(r.run.tests.map(row => row.status),['PASS','BLOCKED','NOT RUN'])
  assert.equal(r.run.tests[1].interrupted,true)
  await executeRun({ run:r.run,registry,save(){},guard(){},owned:[],signal:new AbortController().signal })
  assert.deepEqual(r.run.tests.map(row => row.status),['PASS','PASS','PASS'])
  assert.deepEqual(r.run.tests.map(row => row.attempts.length),[1,2,1])
})

test('Reload recovers checkpoint written before test completion', () => {
  const run = newRun(registryFor(() => {}),'quick',{})
  run.current='test-0'
  run.tests[0].attempts.push({ startedAt:'initial' })
  interrupted(run)
  assert.equal(run.tests[0].status,'BLOCKED')
  assert.equal(run.tests[0].interrupted,true)
  assert.equal(run.current,undefined)
})

test('Storage namespace differs for build and mode and lock declines another owner', async () => {
  assert.notEqual(checkpointKey({buildId:'a'},'browser'),checkpointKey({buildId:'b'},'browser'))
  assert.notEqual(checkpointKey({buildId:'a'},'browser'),checkpointKey({buildId:'a'},'standalone'))
  await assert.rejects(exclusive(() => assert.fail('must not start'), {
    request(name,options,call) { assert.equal(options.ifAvailable,true); return Promise.resolve().then(() => call(null)) }
  }),/QA_RUNNER_BUSY/)
})
