using System;
using System.IO;
using System.Threading;
static class Cadence {
 public static void Wait(long started){
  int delay=2000;
  try{
   string setting=File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"interval.txt")).Trim();
   if(setting=="1000"||setting=="5000")delay=int.Parse(setting);
  }catch{}
  long elapsed=(System.Diagnostics.Stopwatch.GetTimestamp()-started)*1000/System.Diagnostics.Stopwatch.Frequency;
  Thread.Sleep((int)Math.Max(100,delay-elapsed));
 }
}
