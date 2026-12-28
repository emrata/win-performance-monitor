const {isIPv4}=require('node:net')
function privateAddress(ip){
 if(!isIPv4(ip))return false
 const [a,b]=ip.split('.').map(Number)
 return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)
}
function number(ip){return ip.split('.').reduce((n,b)=>(n*256+Number(b))>>>0,0)}
function lanAddresses(interfaces){
 return Object.entries(interfaces).flatMap(([name,entries])=>(entries||[])
  .filter(e=>!e.internal&&(e.family==='IPv4'||e.family===4)&&privateAddress(e.address)&&isIPv4(e.netmask))
  .map(e=>({name,address:e.address,mask:e.netmask})))
}
function allowRequest(req,lan,port){
 const host=req.headers.host
 const remote=(req.socket.remoteAddress||'').replace(/^::ffff:/,'')
 if(host==='127.0.0.1:'+port)return remote==='127.0.0.1'||remote==='::1'
 const entry=lan.find(e=>host===e.address+':'+port)
 if(!entry||!privateAddress(remote))return false
 if((number(remote)&number(entry.mask))!==(number(entry.address)&number(entry.mask)))return false
 if(req.method==='GET')return ['/','/stats','/sensors','/tests/status','/specs','/specs?refresh=1','/specs.js'].includes(req.url)
 return req.method==='POST'&&['/graphics/start','/graphics/stop','/tests/cpu','/tests/gpu','/mode/1000','/mode/2000','/mode/5000'].includes(req.url)
}
module.exports={lanAddresses,allowRequest}
