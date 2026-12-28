const os=require('node:os'), http=require('node:http'), fs=require('node:fs')
const path=require('node:path')
const {lanAddresses,allowRequest}=require('./lan.cjs')
const lan=lanAddresses(os.networkInterfaces())
const benchmarks=require('./benchmarks.cjs')
const specs=require('./specs.cjs')
const {sensorKind,combineAdapters,cpuTemperature,cpuFan,attachGraphicsSensors,graphicsMetrics,canProbeAutomatically}=require('./hardware.cjs')
let last, points=[]
const projectRoot=path.resolve(__dirname,'../..')
const hardwareDir=path.join(projectRoot,'runtime','hardware')
const webDir=path.join(projectRoot,'src','web')
const config=path.join(hardwareDir,'interval.txt')
let interval=2000,timer
try{const n=Number(fs.readFileSync(config,'utf8'));if([1000,2000,5000].includes(n))interval=n}catch{}
function inventory(){
 const adapters=currentAdapters()
 const detailed=attachGraphicsSensors(adapters,graphicsRows())
 const list=[...latestSensorRows(),...detailed]
 for(const adapter of adapters){
  const kind=sensorKind(adapter)
  for(const [type,name,value] of [['Load','Busiest engine',adapter.usage],['Temperature','GPU edge',adapter.temp]]){
   if(Number.isFinite(value))list.push({kind,device:adapter.name,adapterId:adapter.id,type,name,value})
  }
 }
 return list
}
function sample(){
 const cores=os.cpus()
 const times=cores.reduce(([idle,total],{times:t})=>[idle+t.idle,total+Object.values(t).reduce((a,b)=>a+b)], [0,0])
 const total=os.totalmem()/2**30, used=total-os.freemem()/2**30
 if(last && times[1]>last[1]){
 points.push({time:Date.now(),interval,gpus:graphicsMetrics(currentAdapters(),graphicsRows(),currentNvidiaReadings(),latestSensorRows().filter(row=>row.type==="Fan")),graphicsUntil:until,graphicsMode:graphics?(until?"manual":"auto"):"idle",thermal:Date.now()-tempTime<12000?thermal:{},cpu:Math.max(0,100*(1-(times[0]-last[0])/(times[1]-last[1]))),ram:100*used/total,used,total,model:cores[0].model,threads:cores.length,up:os.uptime(),system:os.type()==='Windows_NT'?'Windows':os.type(),arch:os.arch()})
 while(points.length>60||points[0].time<Date.now()-60000)points.shift()
 }
 last=times
}
sample();timer=setInterval(sample,interval)
const server=http.createServer((req,res)=>{
 if(!allowRequest(req,lan,5189)){res.writeHead(403);return res.end()}
 if(req.method==='GET'&&['/specs','/specs?refresh=1'].includes(req.url)){
  specs.get(req.url.includes('?refresh=1'),latestSensorRows).then(data=>{
   knownSpecs=data.graphics
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
   res.end(JSON.stringify(data))
  },()=>{
   res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
   res.end(JSON.stringify({error:'Windows hardware inventory is temporarily unavailable.'}))
  })
  return
 }
 if(req.method==='GET'&&req.url==='/specs.js'){
  res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  return res.end(fs.readFileSync(path.join(webDir,'specs.js')))
 }
 if(req.url==='/tests/status'&&req.method==='GET'){
  res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
  return res.end(JSON.stringify(benchmarks.status()))
 }
 if(['/tests/cpu','/tests/gpu'].includes(req.url)){
  if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host){res.writeHead(403);return res.end()}
  const started=benchmarks.start(req.url.slice(7))
  res.writeHead(started?202:409,{'Content-Type':'application/json','Cache-Control':'no-store'})
  return res.end(JSON.stringify(benchmarks.status()))
 }
 if(req.url==='/stop'){
  if(req.method!=='POST'||req.headers.origin!=='http://127.0.0.1:5189'||req.headers['x-monitor-action']!=='stop'){
   res.writeHead(403);return res.end()
  }
  if(benchmarks.status()?.status==='running'){res.writeHead(409);return res.end()}
  res.writeHead(204,{'Connection':'close','Cache-Control':'no-store'})
  return res.end(shutdown)
 }
 if(req.url.startsWith('/mode/')){
  const n=Number(req.url.slice(6))
  if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host||![1000,2000,5000].includes(n)){res.writeHead(403);return res.end()}
  try{fs.writeFileSync(config,String(n))}catch{res.writeHead(500);return res.end()}
  interval=n;clearInterval(timer);timer=setInterval(sample,n)
  res.writeHead(204);return res.end()
 }
 if(['/graphics/start','/graphics/stop'].includes(req.url)){
  if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host){res.writeHead(403);return res.end()}
  if(req.url==='/graphics/start'&&!startGraphics()){res.writeHead(409);return res.end()}
  if(req.url==='/graphics/stop'){muted=true;stopGraphics()}
  res.writeHead(204);return res.end()
 }
 if(req.url==='/stats'&&req.headers['x-visible']==='1')visibleAt=Date.now()
 if(req.url==='/sensors'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify(inventory()))}
 res.setHeader('X-Interval',String(interval))
 const api=req.url==='/stats'
 res.writeHead(200,{'Content-Type':api?'application/json':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY'})
 res.end(api?JSON.stringify(points):fs.readFileSync(path.join(webDir,'index.html')))
})

const {spawn,execFile}=require('node:child_process')
const {createInterface}=require('node:readline')
const reader=path.join(hardwareDir,'Reader.exe')
let thermal={},tempTime=0,rows=[],normal,admin
function latestSensorRows(){return Date.now()-tempTime<12000?rows:[]}
function ingest(line){
 try{
 const data=JSON.parse(line)
 if(!Array.isArray(data))return
 rows=data
 thermal={fans:rows.filter(x=>x.type==='Fan'),cpuTemp:cpuTemperature(rows),cpuFan:cpuFan(rows),elevated:!!admin}
 tempTime=Date.now()
 }catch{}
}
function startReader(){
 if(admin||normal)return
 const p=normal=spawn(reader,['--stream'],{windowsHide:true,stdio:['ignore','pipe','ignore']})
 p.on('error',console.error)
 createInterface({input:p.stdout}).on('line',line=>{if(!admin)ingest(line)})
 p.on('close',()=>{normal=null;setTimeout(startReader,5000)})
}
const sensorServer=require('node:net').createServer(socket=>{
 if(admin)return socket.destroy()
 admin=socket
 normal?.kill()
 socket.on('error',()=>{})
 createInterface({input:socket}).on('line',ingest)
 socket.on('close',()=>{admin=null;startReader()})
})

const processorModels=os.cpus().map(cpu=>({name:cpu.model}))
let graphics=null,gpuQuery=null,until=0,visibleAt=0,extra=[],updated=0,nvidiaReadings=[],nvidiaAt=0
let detectedAdapters=[],knownSpecs=[],watchAt=0,workAt=0,muted=false,watcher
function currentAdapters(){
 return combineAdapters(detectedAdapters,knownSpecs,processorModels,Date.now()-watchAt<Math.max(6500,interval*2.5))
}
function graphicsRows(){return graphics&&Date.now()-updated<Math.max(6500,interval*2.5)?extra:[]}
function currentNvidiaReadings(){return graphics&&Date.now()-nvidiaAt<interval+4000?nvidiaReadings:[]}
function stopGraphics(){
 const old=graphics
 graphics=null;until=0;extra=[];nvidiaReadings=[];nvidiaAt=0
 old?.kill()
 gpuQuery?.kill()
 gpuQuery=null
}
function startGraphics(automatic=false){
 if(graphics)return true
 const adapters=currentAdapters()
 if(!adapters.length)return false
 visibleAt=Date.now()
 until=automatic?0:visibleAt+60000
 const proc=graphics=spawn(reader,['--graphics'],{windowsHide:true,stdio:['ignore','pipe','ignore']})
 proc.on('error',console.error)
 proc.on('close',()=>{if(proc===graphics)stopGraphics()})
 createInterface({input:proc.stdout}).on('line',line=>{
  if(proc!==graphics)return
  try{const data=JSON.parse(line);if(Array.isArray(data)){extra=data;updated=Date.now()}}catch{}
 })
 if(adapters.some(adapter=>adapter.vendor===0x10de))pollNvidia(proc)
 return true
}
function nvidiaExecutable(){
 return [
  path.join(process.env.SystemRoot||'C:\\Windows','System32','nvidia-smi.exe'),
  path.join(process.env.ProgramFiles||'C:\\Program Files','NVIDIA Corporation','NVSMI','nvidia-smi.exe')
 ].find(file=>fs.existsSync(file))
}
function pollNvidia(proc){
 if(proc!==graphics)return
 // The default NVIDIA SMI query can sample every NVIDIA adapter.
 if(!until&&currentAdapters().some(adapter=>adapter.vendor===0x10de&&adapter.power!==0))return
 const executable=nvidiaExecutable()
 if(!executable)return
 const query=gpuQuery=execFile(executable,['--query-gpu=name,temperature.gpu,utilization.gpu','--format=csv,noheader,nounits'],{windowsHide:true,timeout:3500},(err,out)=>{
  if(gpuQuery===query)gpuQuery=null
  if(proc!==graphics)return
  nvidiaReadings=(out||'').trim().split(/\r?\n/).filter(Boolean).map(line=>{
   const [name,temp,usage]=line.split(/,\s*/)
   const t=parseFloat(temp),u=parseFloat(usage)
   return {name,temp:t>0?t:null,usage:u>=0&&u<=100?u:null}
  })
  nvidiaAt=Date.now()
  setTimeout(()=>pollNvidia(proc),interval)
 })
}
function watchPower(){
 const p=watcher=spawn(path.join(hardwareDir,'GpuWatch.exe'),[],{windowsHide:true,stdio:['ignore','pipe','ignore']})
 p.on('error',console.error)
 p.on('close',()=>{watchAt=0;setTimeout(watchPower,15000)})
 createInterface({input:p.stdout}).on('line',line=>{
  try{
   const data=JSON.parse(line)
   if(!Array.isArray(data))return
   if(data.length)detectedAdapters=data
   else detectedAdapters=[]
   watchAt=Date.now()
   if(currentAdapters().some(adapter=>adapter.kind!=='Integrated'&&adapter.busy))workAt=watchAt
  }catch{}
 })
}
setInterval(()=>{
 const now=Date.now(), visible=now-visibleAt<=interval+4000
 const recentWork=now-workAt<=Math.max(6500,interval*2.3)
 const adapters=currentAdapters()
 const automatic=visible&&knownSpecs.length>0&&canProbeAutomatically(adapters,recentWork)
 if(!visible||(!recentWork&&adapters.some(adapter=>adapter.kind!=='Integrated')))muted=false
 if(graphics){
  if(!visible||(until?now>=until:!automatic))stopGraphics()
 }else if(!muted&&automatic)startGraphics(true)
},500)

let elevationRequest=null
function requestAdvancedSensors(){
 console.log('Approve the Windows prompt to enable advanced hardware sensors.')
 const command="Start-Process -FilePath '.\\runtime\\hardware\\Reader.exe' -WorkingDirectory (Join-Path (Get-Location) 'runtime\\hardware') -ArgumentList '--elevated' -Verb RunAs -WindowStyle Hidden -ErrorAction Stop"
 elevationRequest=execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{cwd:projectRoot,windowsHide:true},error=>{
  elevationRequest=null
  if(error)console.warn('Advanced sensors could not start. Basic monitoring is available. Run scripts/StartSensors.cmd to retry.')
 })
}
function shutdown(){
 admin?.destroy()
 process.exit(0)
}
process.on('SIGINT',shutdown)
process.on('SIGTERM',shutdown)
process.on('exit',()=>{
 benchmarks.shutdown()
 specs.shutdown()
 normal?.kill()
 watcher?.kill()
 elevationRequest?.kill()
 stopGraphics()
})

function startupError(error){
 if(error.code==='EADDRINUSE')console.error('Performance Monitor could not start: the local port or sensor connection is already in use.')
 else console.error('Performance Monitor could not start:',error.message)
 process.exit(1)
}
server.on('error',startupError)
sensorServer.on('error',startupError)
server.listen(5189,'0.0.0.0',()=>{
 sensorServer.listen('\\\\.\\pipe\\PerformanceMonitorSensors5189',()=>{
  startReader()
  watchPower()
  console.log('Performance Monitor is running.')
  console.log('Open in your browser: http://127.0.0.1:5189/#overview')
  for(const entry of lan)console.log('Local network ('+entry.name+'): http://'+entry.address+':5189/#overview')
  if(!lan.length)console.log('No private IPv4 network address found.')
  console.log('Press Ctrl+C or use Stop monitor in the web interface to stop.')
  if(process.argv.includes('--start-sensors'))requestAdvancedSensors()
  specs.initialize(latestSensorRows).then(
   data=>{knownSpecs=data.graphics;console.log('Hardware specifications loaded.')},
   ()=>console.warn('Hardware specifications unavailable. Open Specs and select Refresh specs to retry.')
  )
 })
})
