const os=require('node:os'), http=require('node:http'), fs=require('node:fs')
const path=require('node:path')
const {lanAddresses,allowRequest}=require('./lan.cjs')
const lan=lanAddresses(os.networkInterfaces())
const benchmarks=require('./benchmarks.cjs')
let last, points=[],amd={},amdAt=0
const projectRoot=path.resolve(__dirname,'../..')
const hardwareDir=path.join(projectRoot,'runtime','hardware')
const webDir=path.join(projectRoot,'src','web')
const config=path.join(hardwareDir,'interval.txt')
let interval=2000,timer
try{const n=Number(fs.readFileSync(config,'utf8'));if([1000,2000,5000].includes(n))interval=n}catch{}
function currentAmd(){return Date.now()-amdAt<Math.max(6500,interval*2.5)?amd:{}}
function inventory(){
 const a=currentAmd(),extraRows=graphicsRows()
 const name=extraRows.find(x=>x.kind==='GpuAmd')?.device||'AMD Radeon(TM) Graphics'
 const list=[...(Date.now()-tempTime<12000?rows:[]),...extraRows]
 for(const [type,value] of [['Load',a.load],['Temperature',a.temp]]){
  if(Number.isFinite(value))list.push({kind:'GpuAmd',device:name,type,value,name:type==='Load'?'Busiest engine':'GPU edge'})
 }
 return list
}
function sample(){
 const cores=os.cpus()
 const times=cores.reduce(([idle,total],{times:t})=>[idle+t.idle,total+Object.values(t).reduce((a,b)=>a+b)], [0,0])
 const total=os.totalmem()/2**30, used=total-os.freemem()/2**30
 if(last && times[1]>last[1]){
 points.push({time:Date.now(),interval,amd:currentAmd(),graphicsUntil:until,graphicsMode:graphics?(until?"manual":"auto"):"idle",power:Date.now()-seen<6500?power:-1,gpu:Date.now()-gpuTime<interval+4000?gpu:{},thermal:{...(Date.now()-tempTime<12000?thermal:{}),zone:graphicsRows().find(x=>x.name==="GPU Hot Spot")?.value},cpu:Math.max(0,100*(1-(times[0]-last[0])/(times[1]-last[1]))),ram:100*used/total,used,total,model:cores[0].model,threads:cores.length,up:os.uptime(),system:os.type()==='Windows_NT'?'Windows':os.type(),arch:os.arch()})
 while(points.length>60||points[0].time<Date.now()-60000)points.shift()
 }
 last=times
}
sample();timer=setInterval(sample,interval)
const server=http.createServer((req,res)=>{
 if(!allowRequest(req,lan,5189)){res.writeHead(403);return res.end()}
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
  if(req.url==='/graphics/start')startGraphics()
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
let gpu={},thermal={},gpuTime=0,tempTime=0,rows=[],normal,admin
function ingest(line){
 try{
 const data=JSON.parse(line)
 if(!Array.isArray(data))return
 const cpu=data.find(x=>x.kind==='Cpu'&&x.type==='Temperature'&&x.name.includes('Tctl')&&x.value>0)
 rows=data.filter(x=>x.kind!=='Cpu'||cpu||x.type==='Load')
 thermal={fans:rows.filter(x=>x.type==='Fan'),cpuTemp:cpu?.value,elevated:!!admin}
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

let graphics=null,gpuQuery=null,until=0,visibleAt=0,extra=[],updated=0
function graphicsRows(){return graphics&&Date.now()-updated<6500?extra:[]}
function stopGraphics(){
 const old=graphics
 graphics=null;until=0;extra=[];gpu={};gpuTime=0
 old?.kill()
 gpuQuery?.kill()
 gpuQuery=null
}
function startGraphics(automatic=false){
 if(graphics)return
 visibleAt=Date.now()
 until=automatic?0:visibleAt+60000
 const proc=graphics=spawn(reader,['--graphics'],{windowsHide:true,stdio:['ignore','pipe','ignore']})
 proc.on('error',console.error)
 proc.on('close',()=>{if(proc===graphics)stopGraphics()})
 createInterface({input:proc.stdout}).on('line',line=>{
  if(proc!==graphics)return
  try{extra=JSON.parse(line);updated=Date.now()}catch{}
 })
 poll(proc)
}
function poll(proc){
 if(proc!==graphics)return
 const query=gpuQuery=execFile(process.env.SystemRoot+'\\System32\\nvidia-smi.exe',['--query-gpu=name,temperature.gpu,utilization.gpu','--format=csv,noheader,nounits'],{windowsHide:true,timeout:3500},(err,out)=>{
 if(gpuQuery===query)gpuQuery=null
 if(proc!==graphics)return
 const [name,temp,usage]=(out||'').trim().split(/,\s*/)
 const core=type=>graphicsRows().find(x=>x.kind==='GpuNvidia'&&x.type===type&&x.name==='GPU Core')
 const load=parseFloat(usage)
 gpu={name:name||core('Load')?.device,temp:parseFloat(temp)||core('Temperature')?.value,usage:load>=0&&load<=100?load:core('Load')?.value}
 gpuTime=Date.now()
 setTimeout(()=>poll(proc),interval)
 })
}
setInterval(()=>{if(graphics&&((until?Date.now()>=until:Date.now()-workAt>Math.max(6500,interval*2.3)||Date.now()-seen>6000)||Date.now()-visibleAt>interval+4000))stopGraphics()},500)


let power=-1,seen=0,workAt=0,muted=false,watcher
function watchPower(){
 const p=watcher=spawn(path.join(hardwareDir,'GpuWatch.exe'),[],{windowsHide:true,stdio:['ignore','pipe','ignore']})
 p.on('error',console.error)
 p.on('close',()=>{power=-1;setTimeout(watchPower,15000)})
 createInterface({input:p.stdout}).on('line',line=>{
  const [state,busy,load,temp]=line.split(' ').map(Number)
  power=state;seen=Date.now();amdAt=seen;amd={load:load>=0?load/10:null,temp:temp>0?temp/1000:null}
  if(state!==0){
   if(graphics&&!until)stopGraphics()
   if(state>0)muted=false
   return
  }
  if(!busy){
   if(seen-workAt>Math.max(6500,interval*2.3))muted=false
   return
  }
  workAt=seen
  if(!graphics&&!muted&&seen-visibleAt<interval+4000)startGraphics(true)
 })
}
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
 })
})
