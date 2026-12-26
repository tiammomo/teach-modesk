import test from 'node:test'
import assert from 'node:assert/strict'
import { exampleDocs, parseDocument, readDocumentFile } from '../src/api-docs.mjs'
import { compile, field, withoutAuth } from '../src/api-model.mjs'
import { inspect } from '../src/api-runner.mjs'

const parse = doc => parseDocument(JSON.stringify(doc))
const postman = req => parse({...exampleDocs.postman,item:[{name:'测试',request:req}]}).entries[0]
const env = [field('baseUrl','http://localhost:18941/demo')]

test('示例可供预览和编辑，导入标记随副本保留，未填写路径不能被发送、导出或批量运行', () => {
  const post = parse(exampleDocs.postman)
  const open = parse(exampleDocs.openapi)
  assert.equal(post.entries.length,5)
  assert.equal(open.entries.length,6)
  assert.equal(compile(post.entries[0].spec,env).url,'http://localhost:18941/demo/v1/orders?status=completed&limit=3')
  assert.equal(compile(open.entries[3].spec,env).url,'http://localhost:18941/demo/v1/orders?status=shipping')
  assert.equal(JSON.parse(compile(post.entries[2].spec,env).body).amount,599)
  assert.equal(JSON.parse(compile(open.entries[1].spec,env).body).price,599)
  const path = withoutAuth(post.entries[3].spec)
  assert.equal(path.documentSource,'Postman v2.1')
  assert.throws(() => compile(path,env),/占位符/)
  assert.ok(inspect({spec:path},env,'http://localhost:18941').blocked)
  path.url = path.url.replace('{orderId}', '{{id}}')
  assert.match(compile(path,[...env,field('id','ok')]).url,/orders\/ok$/)
})

test('Postman 仅提取白名单数据，保留重复查询项和禁用行，忽略用户提供的内部状态', () => {
  const request = {
    method:'POST',url:{raw:'https://example.invalid/api?raw=LEAK',
      query:[{key:'status',value:'ok'},{key:'status',value:'hold',disabled:true},{key:'api_key',value:'LEAK'}]},
    auth:{type:'bearer',bearer:[{key:'token',value:'LEAK'}]},
    header:[{key:'X-Other',value:'LEAK'},{key:'Authorization',value:'Bearer LEAK'},{key:'Accept',value:'application/json'}],
    body:{mode:'urlencoded',urlencoded:[{key:'city',value:'杭州'},{key:'cookie',value:'LEAK'},{key:'flag',value:'{{localVar}}'}]},
    persist:true,replay:true,id:'example-0',local:true,
  }
  const result = parse({...exampleDocs.postman,auth:{secret:'LEAK'},variable:[{key:'baseUrl',value:'LEAK'}],
    item:[{name:'分组',item:[{name:'提交',request,event:[{script:{exec:['LEAK']}}]}]}]})
  assert.doesNotMatch(JSON.stringify(result),/LEAK|localVar/)
  const {spec,warnings} = result.entries[0]
  assert.ok(warnings.length)
  assert.equal(spec.auth,'无需认证')
  assert.equal(spec.id,undefined)
  assert.equal(spec.persist,undefined)
  assert.equal(spec.replay,false)
  assert.equal(spec.params.length,2)
  assert.equal(spec.params[1].enabled,false)
  const payload = compile(spec,env)
  assert.deepEqual(payload.headers.map(h => h.key),['Accept','Content-Type'])
  assert.equal(payload.url,'https://example.invalid/api?status=ok')
  assert.equal(payload.body,'city=%E6%9D%AD%E5%B7%9E')
})

test('Postman 地址和正文中的凭证、动态模板、重复键与上传文件不会混入请求', () => {
  for (const url of ['file:///tmp/file','javascript:alert(1)','https://user:LEAK@example.invalid','//example.invalid/path','https://example.invalid/#LEAK']) {
    const row = postman({method:'GET',url})
    assert.ok(row.blocked)
    assert.doesNotMatch(JSON.stringify(row),/LEAK/)
  }
  const clean = postman({method:'GET',url:'https://example.invalid/?api%5Fkey=LEAK&name={{LEAK}}&ok=yes'})
  assert.equal(clean.spec.url,'https://example.invalid/?ok=yes')
  assert.doesNotMatch(JSON.stringify(clean),/LEAK/)
  const base = {method:'POST',url:{protocol:'https',host:['example','invalid'],path:['v1','resource']}}
  for (const raw of ['{"p\\u0061ssword":"LEAK"}','{"x":"{{LEAK}}"}','{"x":"LEAK","x":1}','not JSON LEAK']) {
    const row = postman({...base,body:{mode:'raw',raw}})
    assert.ok(row.warnings.length)
    assert.doesNotMatch(JSON.stringify(row),/LEAK/)
    assert.throws(()=>compile(row.spec,[]))
  }
  const exact = postman({...base,body:{mode:'raw',raw:'{"id":9007199254740993}'}})
  assert.match(exact.spec.body,/9007199254740993/)
  assert.equal(exact.spec.url,'https://example.invalid/v1/resource')
  assert.ok(postman({...base,body:{mode:'file',src:'LEAK'}}).blocked)
})

test('OpenAPI 采用操作级服务和参数覆盖，支持本地指针并跳过循环引用和外部引用', () => {
  const doc = {openapi:'3.0.2',info:{title:'A'},servers:[{url:'https://server.invalid'}],
    paths:{'/products':{parameters:[{name:'q',in:'query',example:'old'}],post:{
      servers:[{url:'https://operation.invalid/v1'},{url:'https://other.invalid'}],
      parameters:[{name:'q',in:'query',example:0},{name:'flag',in:'query',example:false},{$ref:'#/components/parameters/loop'},
        {$ref:'https://external.invalid/LEAK'}],
      requestBody:{$ref:'#/components/requestBodies/input'},
    }}},
    components:{parameters:{loop:{$ref:'#/components/parameters/loop'}},requestBodies:{input:{content:{
      'application/json':{schema:{$ref:'#/components/schemas/a~1b'}},
    }}},schemas:{'a/b':{example:{sku:'item'}}}},
  }
  const result = parse(doc)
  const {spec,warnings} = result.entries[0]
  assert.match(warnings.join(''),/本地引用/)
  assert.equal(spec.url,'https://operation.invalid/v1/products?q=0&flag=false')
  assert.deepEqual(JSON.parse(spec.body),{sku:'item'})
  assert.doesNotMatch(JSON.stringify(result),/LEAK|external.invalid|other.invalid/)
})

test('限制格式、体积、请求数与嵌套深度，拒绝无效编码和重复字段', async () => {
  assert.throws(()=>parseDocument('{"openapi":"3.0.1","openapi":"3.1.0"}'),/重名/)
  assert.throws(()=>parseDocument('['.repeat(70)+']'.repeat(70)),/过深/)
  assert.throws(()=>parseDocument('数'.repeat(360000)),/1 MiB/)
  assert.throws(()=>parse({swagger:'2.0',paths:{}}),/格式/)
  assert.throws(()=>parse({...exampleDocs.postman,item:Array(301).fill({request:'https://example.invalid'})}),/300/)
  await assert.rejects(readDocumentFile(new Blob([new Uint8Array([255,0])])),/UTF-8/)
  assert.equal((await readDocumentFile(new Blob([JSON.stringify(exampleDocs.postman)]))).entries.length,5)
})

test('遵循 OpenAPI 自定义 apiKey 名称、密码声明及嵌套只写字段，不让示例泄漏', () => {
  const doc = {openapi:'3.0.3',components:{securitySchemes:{project:{type:'apiKey',name:'project',in:'query'}}},
    paths:{'/private':{post:{parameters:[{name:'project',in:'query',example:'LEAK'},
      {name:'alias',in:'query',schema:{type:'string',format:'password'},example:'LEAK'}],
      requestBody:{content:{'application/json':{example:{data:{info:'LEAK'}},
        schema:{properties:{data:{properties:{info:{writeOnly:true}}}}}}}},
    }}}}
  const result = parse(doc)
  assert.doesNotMatch(JSON.stringify(result),/LEAK/)
  assert.equal(result.entries[0].spec.body,'')
  assert.throws(()=>compile(result.entries[0].spec,env))
})

test('Postman 按集合、文件夹、请求继承普通名称的认证字段，禁用行、别名和变量覆盖也不保留', () => {
  const auth = (name,value) => ({type:'apikey',apikey:[{key:'key',value:name},{key:'value',value},{key:'in',value:'query'}]})
  const row = (key,value) => ({key,value})
  const nested = {
    name:'目录',auth:auth('team','LEAK-A'),variable:[row('name','region'),row('secretValue','LEAK-B')],
    item:[{item:[{
      auth:auth('Accept','LEAK-C'),
      request:{method:'POST',url:'/v1/orders?Pr%6Fject=LEAK-1&region=LEAK-2&team=LEAK-3&extra=LEAK-B&ok=yes',
        auth:auth('slot',1234),header:[row('Accept','LEAK-4')],
        body:{mode:'urlencoded',urlencoded:[row('s%6Cot','LEAK-5'),{...row('team','LEAK-6'),disabled:true},
          row('alias','LEAK-A'),row('copy',1234),row('copy2','LEAK-0'),row('ok','yes')]},
      }},{
      request:{method:'POST',url:'/v1/orders',auth:{type:'noauth'},body:{mode:'raw',raw:'{"list":[{"team":"LEAK-7"}]}'}},
    }]}],
  }
  const result = parse({...exampleDocs.postman,auth:auth('{{name}}','{{secretValue}}'),
    variable:[row('name','project'),row('secretValue','LEAK-0')],item:[nested,{request:'/v1/orders?team=outside'}]})
  assert.doesNotMatch(JSON.stringify(result),/LEAK|1234/)
  const [first,second,sibling] = result.entries
  assert.equal(first.spec.url,'{{baseUrl}}/v1/orders?ok=yes')
  assert.deepEqual(first.spec.headers,[])
  assert.equal(compile(first.spec,env).body,'ok=yes')
  assert.equal(second.spec.body,'')
  assert.equal(sibling.spec.url,'{{baseUrl}}/v1/orders?team=outside')
})

test('OpenAPI 3.1 对引用链与动态属性下的敏感约束采取保守处理，自定义认证名称也适用于表单及正文', () => {
  const source = {openapi:'3.1.0',components:{
    schemas:{base:{type:'string'},hidden:{$ref:'#/components/schemas/base',writeOnly:true}},
    securitySchemes:{custom:{type:'apiKey',name:'project',in:'header'}},
  }}
  const parseMedia = (media,type='application/json') => parse({...source,paths:{'/v1/orders':{
    post:{requestBody:{content:{[type]:media}}},
  }}}).entries[0]
  for (const schema of [
    {additionalProperties:{writeOnly:true}},
    {additionalProperties:{format:'password'}},
    {properties:{area:{$ref:'#/components/schemas/base',writeOnly:true}}},
    {patternProperties:{'.*':{$ref:'#/components/schemas/hidden'}}},
    {$ref:'#/components/schemas/base',properties:{area:{writeOnly:true}}},
    {oneOf:[{if:{},then:{unevaluatedProperties:{writeOnly:true}}}]},
  ]) {
    const result = parseMedia({schema,example:{area:'LEAK'}})
    assert.doesNotMatch(JSON.stringify(result),/LEAK/)
    assert.equal(result.spec.body,'')
    assert.match(result.warnings.join(''),/敏感/)
  }
  const withKey = {example:{Project:'LEAK',name:'x'}}
  assert.equal(parseMedia(withKey).spec.body,'')
  assert.equal(compile(parseMedia(withKey,'application/x-www-form-urlencoded').spec,env).body,'name=x')
})

test('OpenAPI 保留原文中的超长整数、精确小数、负零和指数，键名顺序变化不影响数值对应关系', () => {
  const input = String.raw`{"openapi":"3.1.0","paths":{"/v1/orders":{"post":{
    "parameters":[{"name":"amount","in":"query","example":1234567890123456.78},
      {"name":"seq","in":"query","schema":{"default":9007199254740993}}],
    "requestBody":{"content":{"application/json":{"example":{
      "7":-0,"3":1.2300e+04,"a\\b":9007199254740993,"xs":[0.00000000000000001,1e3000,{"source":"true"}]
    }}}}
  }}}}`
  const spec = parseDocument(input).entries[0].spec
  const wire = compile(withoutAuth(spec),env)
  assert.match(wire.url,/amount=1234567890123456\.78&seq=9007199254740993$/)
  assert.equal(wire.body.replace(/\s/g,''),String.raw`{"3":1.2300e+04,"7":-0,"a\\b":9007199254740993,"xs":[0.00000000000000001,1e3000,{"source":"true"}]}`)
  assert.throws(()=>parseDocument(input.replace('"7":-0',String.raw`"7":-0,"\u0037":1`)),/重名/)
})
