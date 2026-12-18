using System.Collections.Generic;
using Microsoft.Win32;
using System.Management;
using System;
using System.Runtime.InteropServices;
static class Amd {
 [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate IntPtr Alloc(int size);
 static Alloc alloc=Marshal.AllocHGlobal;
 [DllImport("atiadlxx.dll",CallingConvention=CallingConvention.Cdecl)] static extern int ADL2_Main_Control_Create(Alloc a,int connected,out IntPtr ctx);
 [DllImport("atiadlxx.dll",CallingConvention=CallingConvention.Cdecl)] static extern int ADL2_OverdriveN_Temperature_Get(IntPtr ctx,int index,int sensor,out int temp);
 static IntPtr ctx;
 static string luid;
 static long last;
 static Dictionary<string,ulong> prev=new Dictionary<string,ulong>();
 static void Init(){
  using(var dx=Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\DirectX"))
  foreach(string key in dx.GetSubKeyNames())using(var entry=dx.OpenSubKey(key)){
   if(Convert.ToInt32(entry.GetValue("VendorId"))!=0x1002)continue;
   long id=Convert.ToInt64(entry.GetValue("AdapterLuid"));
   if(id==0)continue;
   luid=String.Format("luid_0x{0:X8}_0x{1:X8}_",(uint)(id>>32),(uint)id);
   break;
  }
 }
 static int Load(){
  if(luid==null)Init();
  if(luid==null)return -1;
  var next=new Dictionary<string,ulong>();
  var engines=new Dictionary<string,ulong>();
  using(var q=new ManagementObjectSearcher("SELECT Name,RunningTime FROM Win32_PerfRawData_GPUPerformanceCounters_GPUEngine WHERE Name LIKE '%"+luid+"%'"))
  using(var results=q.Get()){
   foreach(ManagementObject row in results)using(row){
    string name=(string)row["Name"];
    string engine=name.Substring(name.IndexOf("_phys_"));
    ulong value=Convert.ToUInt64(row["RunningTime"]),before,sum;
    if(prev.TryGetValue(name,out before)&&value>=before){
     engines.TryGetValue(engine,out sum);engines[engine]=sum+value-before;
    }
    next[name]=value;
   }
  }
  prev=next;
  long now=System.Diagnostics.Stopwatch.GetTimestamp(),delta=now-last;last=now;
  if(engines.Count==0||delta<=0)return -1;
  ulong peak=0;foreach(ulong n in engines.Values)peak=Math.Max(peak,n);
  return (int)Math.Min(1000,Math.Round(peak*0.0001*System.Diagnostics.Stopwatch.Frequency/delta));
 }
 public static string Sample(){
  int load=-1,temp=-1;
  try{load=Load();}catch{}
  try{
   if(luid!=null&&(ctx!=IntPtr.Zero||ADL2_Main_Control_Create(alloc,1,out ctx)==0)){
    int t;
    if(ADL2_OverdriveN_Temperature_Get(ctx,0,1,out t)==0&&t>0&&t<150000)temp=t;
   }
  }catch{}
  return " "+load+" "+temp;
 }
}
