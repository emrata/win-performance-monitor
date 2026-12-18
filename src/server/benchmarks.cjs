const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {Worker}=require('node:worker_threads')
const {spawn,spawnSync}=require('node:child_process')
const {randomUUID}=require('node:crypto')

let current=null,worker=null,browser=null,profile=null,timeout=null,timedOut=false

function finish(error,result){
 if(!current||current.status!=='running')return
 clearTimeout(timeout)
 error=timedOut?'Test timed out':error
 current=error?{...current,status:'error',error}:{...current,status:'complete',...result}
}
function startCpu(){
 worker=new Worker(`
  const {parentPort}=require('node:worker_threads')
  const start=performance.now()
  let cycles=0,primes=0
  do{
   for(let i=2;i<=10000;i++){
    let j=2;while(j*j<=i&&i%j)j++
    if(j*j>i)primes++
   }
   cycles++
  }while(performance.now()-start<10000)
  parentPort.postMessage({score:cycles*1000/(performance.now()-start),primes})
 `,{eval:true})
 let result,error
 worker.once('message',value=>{result=value})
 worker.once('error',failure=>{error=failure.message})
 worker.once('exit',()=>{worker=null;finish(error||(!result?'CPU test ended unexpectedly':null),result)})
}
function browserPath(){
 const roots=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].filter(Boolean)
 for(const name of ['Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe']){
  for(const root of roots){const candidate=path.join(root,name);if(fs.existsSync(candidate))return candidate}
 }
 throw Error('Microsoft Edge or Google Chrome is required on the monitored PC')
}
function cleanProfile(){
 if(!profile)return
 const target=path.resolve(profile),root=path.resolve(os.tmpdir())
 profile=null
 if(path.dirname(target)===root&&path.basename(target).startsWith('performance-monitor-gpu-')){
  try{fs.rmSync(target,{recursive:true,force:true,maxRetries:3,retryDelay:100})}catch{}
 }
}
function stopBrowser(){
 if(browser?.pid){
  spawnSync('taskkill.exe',['/PID',String(browser.pid),'/T','/F'],{windowsHide:true,stdio:'ignore',timeout:3000})
 }
 browser=null
 cleanProfile()
}
function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms))}
async function connectSocket(url){
 const ws=new WebSocket(url)
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Browser connection timed out')),3000)
  ws.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true})
  ws.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Browser connection failed'))},{once:true})
 })
 let id=0
 return {
  close:()=>ws.close(),
  send(method,params={}){
   const requestId=++id
   return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{cleanup();reject(Error('Browser request timed out'))},18000)
    function cleanup(){clearTimeout(timer);ws.removeEventListener('message',onMessage);ws.removeEventListener('close',onClose)}
    function onClose(){cleanup();reject(Error('Browser connection closed'))}
    function onMessage(event){
     const message=JSON.parse(event.data)
     if(message.id!==requestId)return
     cleanup()
     if(message.error)reject(Error(message.error.message));else resolve(message.result)
    }
    ws.addEventListener('message',onMessage)
    ws.addEventListener('close',onClose,{once:true})
    try{ws.send(JSON.stringify({id:requestId,method,params}))}catch(error){cleanup();reject(error)}
   })
  }
 }
}
async function startGpu(){
 const executable=browserPath()
 profile=fs.mkdtempSync(path.join(os.tmpdir(),'performance-monitor-gpu-'))
 const localProfile=profile
 const launch=spawn(executable,[
  '--headless=new','--enable-gpu','--use-angle=d3d11','--disable-software-rasterizer',
  '--no-first-run','--no-default-browser-check','--disable-background-networking',
  '--remote-debugging-port=0','--user-data-dir='+profile,
  pathToFileURL(path.join(__dirname,'../web/gpu-test.html')).href
 ],{windowsHide:true,stdio:'ignore'})
 browser=launch
 let controller,page,result,error,launchError
 launch.on('error',failure=>{launchError=failure.message})
 try{
  let portInfo
  for(let i=0;i<60&&!portInfo;i++){
   if(launchError)throw Error(launchError)
   if(timedOut)throw Error('Test timed out')
   try{portInfo=fs.readFileSync(path.join(localProfile,'DevToolsActivePort'),'utf8').trim().split(/\r?\n/)}catch{await delay(200)}
  }
  if(!portInfo)throw Error('The host browser did not open a graphics test session')
  const origin='http://127.0.0.1:'+portInfo[0]
  controller=await connectSocket('ws://127.0.0.1:'+portInfo[0]+portInfo[1])
  const processes=await controller.send('SystemInfo.getProcessInfo')
  const browserProcess=processes.processInfo.find(p=>p.type==='browser')
  if(browserProcess)browser={pid:browserProcess.id}
  const targets=await (await fetch(origin+'/json/list',{signal:AbortSignal.timeout(3000)})).json()
  const target=targets.find(t=>t.type==='page'&&t.url.includes('gpu-test.html'))
  if(!target)throw Error('Graphics test page is unavailable')
  page=await connectSocket(target.webSocketDebuggerUrl)
  for(let i=0;i<25&&!result;i++){
   if(timedOut)throw Error('Test timed out')
   const response=await page.send('Runtime.evaluate',{expression:'document.body?.textContent?.match(/GPU_RESULT:([A-Za-z0-9+/=]+)/)?.[1]',returnByValue:true})
   if(response.result.value)result=JSON.parse(Buffer.from(response.result.value,'base64').toString('utf8'))
   else await delay(500)
  }
  if(!result)throw Error('The host browser did not complete the graphics test')
  if(result.error)throw Error(result.error)
  if(!Number.isFinite(result.score)||!result.renderer)throw Error('Invalid graphics test result')
 }catch(failure){error=failure.message}
 finally{
  page?.close()
  if(controller){
   try{await Promise.race([controller.send('Browser.close'),delay(1000)])}catch{}
   controller.close()
  }
  stopBrowser()
  finish(error,result)
 }
}
function start(type){
 if(current?.status==='running')return false
 current={id:randomUUID(),type,status:'running',startedAt:Date.now()}
 timedOut=false
 timeout=setTimeout(()=>{
  timedOut=true
  worker?.terminate()
  stopBrowser()
 },45000)
 try{type==='cpu'?startCpu():startGpu().catch(error=>{finish(error.message);stopBrowser()})}catch(error){finish(error.message);stopBrowser()}
 return true
}
function shutdown(){
 clearTimeout(timeout)
 worker?.terminate()
 stopBrowser()
}
module.exports={start,status:()=>current,shutdown}
