using System;
using System.Collections.Generic;
using System.Management;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using System.Threading;
class GpuWatch {
 [DllImport("cfgmgr32.dll",CharSet=CharSet.Unicode)]
 static extern int CM_Locate_DevNodeW(out uint node,string id,uint flags);
 [DllImport("cfgmgr32.dll",CharSet=CharSet.Unicode)]
 static extern int CM_Get_DevNode_Registry_PropertyW(uint node,uint property,out uint type,byte[] buffer,ref uint length,uint flags);
 static uint node;
 static string luid;
 static bool Find(){
  using(var pci=Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Enum\PCI")){
   bool found=false;
   foreach(string key in pci.GetSubKeyNames()){
    if(!key.StartsWith("VEN_10DE"))continue;
    using(var dev=pci.OpenSubKey(key))
    foreach(string instance in dev.GetSubKeyNames()){
     using(var entry=dev.OpenSubKey(instance)){
      if(!String.Equals(entry.GetValue("ClassGUID") as string,"{4d36e968-e325-11ce-bfc1-08002be10318}",StringComparison.OrdinalIgnoreCase))continue;
      if(CM_Locate_DevNodeW(out node,@"PCI\"+key+@"\"+instance,0)==0){found=true;break;}
     }
    }
    if(found)break;
   }
   if(!found)return false;
  }
  using(var dx=Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\DirectX")){
   foreach(string key in dx.GetSubKeyNames()){
    using(var entry=dx.OpenSubKey(key)){
     if(Convert.ToInt32(entry.GetValue("VendorId"))!=0x10de)continue;
     long id=Convert.ToInt64(entry.GetValue("AdapterLuid"));
     if(id==0)continue;
     luid=String.Format("luid_0x{0:X8}_0x{1:X8}_",(uint)(id>>32),(uint)id);
     return true;
    }
   }
  }
  return false;
 }
 static int State(){
  byte[] data=new byte[128];uint len=128,type;
  if(CM_Get_DevNode_Registry_PropertyW(node,0x1f,out type,data,ref len,0)!=0||len<8)return -1;
  return BitConverter.ToInt32(data,4)-1;
 }
 static Dictionary<string,ulong> prev=new Dictionary<string,ulong>();
 static bool Busy(){
  var next=new Dictionary<string,ulong>();
  bool busy=false;
  using(var query=new ManagementObjectSearcher("SELECT Name,RunningTime FROM Win32_PerfRawData_GPUPerformanceCounters_GPUEngine WHERE Name LIKE '%"+luid+"%'"))
  using(var results=query.Get()){
   foreach(ManagementObject row in results)using(row){
    string name=(string)row["Name"];
    ulong value=Convert.ToUInt64(row["RunningTime"]),before;
    if(prev.TryGetValue(name,out before)&&value>before+10000)busy=true;
    next[name]=value;
   }
  }
  prev=next;return busy;
 }
 static void Main(){
  bool ready=false;
  while(true){long started=System.Diagnostics.Stopwatch.GetTimestamp();
   try{
    if(!ready)ready=Find();
    int state=ready?State():-1;
    if(state!=0)prev.Clear();
    bool busy=state==0&&Busy()&&State()==0;
    Console.WriteLine(state+" "+(busy?1:0)+Amd.Sample());
    if(state<0)ready=false;
   }catch(System.IO.IOException){return;}catch(Exception){ready=false;Console.WriteLine("-1 0"+Amd.Sample());}
   Cadence.Wait(started);
  }
 }
}

