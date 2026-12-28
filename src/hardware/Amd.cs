using System;
using System.Runtime.InteropServices;

static class Amd {
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    delegate IntPtr Alloc(int size);
    static readonly Alloc alloc = Marshal.AllocHGlobal;

    [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
    static extern int ADL2_Main_Control_Create(Alloc a, int connected, out IntPtr ctx);
    [DllImport("atiadlxx.dll", CallingConvention = CallingConvention.Cdecl)]
    static extern int ADL2_OverdriveN_Temperature_Get(IntPtr ctx, int index, int sensor, out int temp);
    static IntPtr ctx;

    public static double? Temperature() {
        try {
            if (ctx == IntPtr.Zero && ADL2_Main_Control_Create(alloc, 1, out ctx) != 0) return null;
            int temp;
            if (ADL2_OverdriveN_Temperature_Get(ctx, 0, 1, out temp) == 0 && temp > 0 && temp < 150000)
                return temp / 1000.0;
        } catch {}
        return null;
    }
}
