using System;
using System.Collections.Generic;
using System.Threading;
using System.Web.Script.Serialization;
using LibreHardwareMonitor.Hardware;
class Reader {
 static List<object> rows=new List<object>();
 static void Read(IHardware h){
  try{
   h.Update();
   foreach(var s in h.Sensors) if(s.Value.HasValue && !float.IsNaN(s.Value.Value) && !float.IsInfinity(s.Value.Value))
     rows.Add(new {device=h.Name,kind=h.HardwareType.ToString(),hardwareId=h.Identifier.ToString(),name=s.Name,type=s.SensorType.ToString(),value=s.Value.Value});
   foreach(var child in h.SubHardware) Read(child);
  }catch(Exception e){Console.Error.WriteLine(e.Message);}
 }
 static System.Management.ManagementObject asus;
 static void FindAsus(){
  try{
   using(var q=new System.Management.ManagementObjectSearcher(@"root\wmi","SELECT * FROM AsusAtkWmi_WMNB"))
    foreach(System.Management.ManagementObject obj in q.Get()){asus=obj;break;}
  }catch(System.Management.ManagementException){} catch(UnauthorizedAccessException){}
 }
 static void Fan(uint id,string label){
  if(asus==null)return;
  try{
   using(var input=asus.GetMethodParameters("DSTS")){
    input["Device_ID"]=id;
    using(var output=asus.InvokeMethod("DSTS",input,null)){
     uint raw=Convert.ToUInt32(output["device_status"]);
     uint speed=raw&65535;
     if((raw&65536)!=0 && speed<=120)
      rows.Add(new {device="ASUS",kind="Cooling",name=label,type="Fan",value=speed*100});
    }
   }
  }catch(Exception e){Console.Error.WriteLine(e.Message);}
 }
 static void Main(string[] args){
    if(args.Length==1 && args[0]=="--elevated"){
   var pipe=new System.IO.Pipes.NamedPipeClientStream(".","PerformanceMonitorSensors5189",System.IO.Pipes.PipeDirection.Out,System.IO.Pipes.PipeOptions.None,System.Security.Principal.TokenImpersonationLevel.Identification);
   pipe.Connect(5000);
   Console.SetOut(new System.IO.StreamWriter(pipe,new System.Text.UTF8Encoding(false)){AutoFlush=true});
  }
  bool graphics=args.Length==1 && args[0]=="--graphics";
  var pc=graphics ? new Computer{IsGpuEnabled=true} : new Computer{IsCpuEnabled=true,IsMemoryEnabled=true,IsStorageEnabled=true,IsBatteryEnabled=true,IsMotherboardEnabled=true};
  try{
   pc.Open(); if(!graphics) FindAsus();
   do{long started=System.Diagnostics.Stopwatch.GetTimestamp();
    rows.Clear();
    foreach(var h in pc.Hardware) Read(h);
    Fan(0x00110013,"CPU fan"); Fan(0x00110014,"GPU fan"); Fan(0x00110031,"Center fan");
    Console.WriteLine(new JavaScriptSerializer().Serialize(rows));
    if(args.Length==0)break;
    Cadence.Wait(started);
   }while(true);
  }catch(System.IO.IOException){}finally{pc.Close();}
 }
}




