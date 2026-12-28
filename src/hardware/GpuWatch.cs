using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Management;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

class GpuWatch {
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
    static extern int CM_Locate_DevNodeW(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
    static extern int CM_Get_DevNode_Registry_PropertyW(uint node, uint property, out uint type, byte[] buffer, ref uint length, uint flags);

    class Device {
        public int Vendor, Product;
        public string Name;
        public uint Node;
    }
    class Adapter {
        public string Id, Name, Luid;
        public int Vendor;
        public uint? Node;
    }
    class DirectXAdapter {
        public int Vendor, Product;
        public long Luid, LastSeen;
        public string Name;
    }

    static List<Adapter> adapters = new List<Adapter>();
    static Dictionary<string, ulong> previous = new Dictionary<string, ulong>(StringComparer.OrdinalIgnoreCase);
    static long lastSample;
    static long lastDiscovery;
    static readonly Regex pciId = new Regex(@"VEN_([0-9A-F]{4})&DEV_([0-9A-F]{4})", RegexOptions.IgnoreCase);

    static List<Device> PresentDevices() {
        var devices = new List<Device>();
        using (var pci = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Enum\PCI")) {
            if (pci == null) return devices;
            foreach (string key in pci.GetSubKeyNames()) {
                var match = pciId.Match(key);
                if (!match.Success) continue;
                using (var device = pci.OpenSubKey(key)) {
                    if (device == null) continue;
                    foreach (string instance in device.GetSubKeyNames()) {
                        using (var entry = device.OpenSubKey(instance)) {
                            if (entry == null || !String.Equals(entry.GetValue("ClassGUID") as string,
                                "{4d36e968-e325-11ce-bfc1-08002be10318}", StringComparison.OrdinalIgnoreCase)) continue;
                            uint node;
                            if (CM_Locate_DevNodeW(out node, @"PCI\" + key + @"\" + instance, 0) != 0) continue;
                            string name = entry.GetValue("FriendlyName") as string ?? entry.GetValue("DeviceDesc") as string;
                            if (name != null && name.Contains(";")) name = name.Substring(name.LastIndexOf(';') + 1);
                            devices.Add(new Device {
                                Vendor = Convert.ToInt32(match.Groups[1].Value, 16),
                                Product = Convert.ToInt32(match.Groups[2].Value, 16),
                                Node = node, Name = name
                            });
                        }
                    }
                }
            }
        }
        return devices;
    }

    static List<Adapter> Discover() {
        var devices = PresentDevices();
        var found = new List<Adapter>();
        var matched = new Dictionary<string, int>();
        var records = new List<DirectXAdapter>();
        using (var dx = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\DirectX")) {
            if (dx != null) foreach (string key in dx.GetSubKeyNames()) {
                try { using (var entry = dx.OpenSubKey(key)) {
                    if (entry == null) continue;
                    records.Add(new DirectXAdapter {
                        Vendor = Convert.ToInt32(entry.GetValue("VendorId")),
                        Product = Convert.ToInt32(entry.GetValue("DeviceId")),
                        Luid = Convert.ToInt64(entry.GetValue("AdapterLuid")),
                        LastSeen = Convert.ToInt64(entry.GetValue("LastSeen")),
                        Name = entry.GetValue("Description") as string
                    });
                } } catch {}
            }
        }
        // Prefer the newest record when Windows retains entries from an earlier driver.
        records.Sort((a, b) => b.LastSeen.CompareTo(a.LastSeen));
        foreach (var record in records) {
            if (record.Luid == 0) continue;
            var matches = devices.FindAll(device => device.Vendor == record.Vendor && device.Product == record.Product);
            if (matches.Count == 0) continue;
            string group = record.Vendor + ":" + record.Product;
            int count;
            matched.TryGetValue(group, out count);
            if (count >= matches.Count) continue;
            string luid = String.Format("luid_0x{0:X8}_0x{1:X8}_", (uint)(record.Luid >> 32), (uint)record.Luid);
            if (found.Exists(adapter => adapter.Id == luid)) continue;
            found.Add(new Adapter {
                Id = luid, Luid = luid, Vendor = record.Vendor,
                Name = record.Name ?? matches[0].Name,
                Node = matches.Count == 1 ? (uint?)matches[0].Node : null
            });
            matched[group] = count + 1;
        }
        var ordinals = new Dictionary<string, int>();
        foreach (var device in devices) {
            string group = device.Vendor + ":" + device.Product;
            int index, count;
            ordinals.TryGetValue(group, out index);
            ordinals[group] = index + 1;
            matched.TryGetValue(group, out count);
            if (index < count) continue;
            found.Add(new Adapter {
                Id = "pci:" + group + ":" + index,
                Vendor = device.Vendor, Name = device.Name, Node = device.Node
            });
        }
        return found;
    }

    static int Power(Adapter adapter) {
        if (!adapter.Node.HasValue) return -1;
        byte[] data = new byte[128];
        uint length = 128, type;
        if (CM_Get_DevNode_Registry_PropertyW(adapter.Node.Value, 0x1f, out type, data, ref length, 0) != 0 || length < 8) return -1;
        int state = BitConverter.ToInt32(data, 4) - 1;
        return state >= 0 && state <= 3 ? state : -1;
    }

    static List<object> Sample() {
        var next = new Dictionary<string, ulong>(StringComparer.OrdinalIgnoreCase);
        var engines = new Dictionary<string, ulong>(StringComparer.OrdinalIgnoreCase);
        var sampled = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long now = Stopwatch.GetTimestamp();
        long elapsed = now - lastSample;
        bool countersAvailable = true;
        try {
            using (var query = new ManagementObjectSearcher("SELECT Name,RunningTime FROM Win32_PerfRawData_GPUPerformanceCounters_GPUEngine"))
            using (var results = query.Get()) {
                foreach (ManagementObject row in results) using (row) {
                    string name = row["Name"] as string;
                    if (String.IsNullOrEmpty(name)) continue;
                    int engineStart = name.IndexOf("_phys_", StringComparison.OrdinalIgnoreCase);
                    if (engineStart < 0) continue;
                    var adapter = adapters.Find(a => a.Luid != null && name.IndexOf(a.Luid, StringComparison.OrdinalIgnoreCase) >= 0);
                    if (adapter == null) continue;
                    ulong value = Convert.ToUInt64(row["RunningTime"]), before, sum;
                    next[name] = value;
                    if (!previous.TryGetValue(name, out before) || value < before) continue;
                    sampled.Add(adapter.Id);
                    string engine = adapter.Id + name.Substring(engineStart);
                    engines.TryGetValue(engine, out sum);
                    engines[engine] = sum + value - before;
                }
            }
        } catch { countersAvailable = false; }
        previous = countersAvailable ? next : new Dictionary<string, ulong>(StringComparer.OrdinalIgnoreCase);
        lastSample = now;

        int amdCount = adapters.FindAll(a => a.Vendor == 0x1002).Count;
        var output = new List<object>();
        foreach (var adapter in adapters) {
            int power = Power(adapter);
            ulong peak = 0;
            foreach (var engine in engines) {
                if (engine.Key.StartsWith(adapter.Id + "_phys_", StringComparison.OrdinalIgnoreCase))
                    peak = Math.Max(peak, engine.Value);
            }
            double? usage = null;
            if (countersAvailable && elapsed > 0 && sampled.Contains(adapter.Id))
                usage = Math.Round(Math.Min(100.0, peak * 0.00001 * Stopwatch.Frequency / elapsed), 1);
            // An AMD integrated adapter can be read independently without probing NVIDIA.
            double? temperature = null;
            if (amdCount == 1 && adapter.Vendor == 0x1002 && power == 0 &&
                Regex.IsMatch(adapter.Name ?? "", @"^AMD Radeon(?:\(TM\))?(?: [0-9]{3}M)? Graphics$", RegexOptions.IgnoreCase))
                temperature = Amd.Temperature();
            output.Add(new {
                id = adapter.Id, name = adapter.Name ?? "Graphics adapter",
                vendor = adapter.Vendor, power = power, usage = usage,
                busy = power == 0 && peak > 10000, temp = temperature
            });
        }
        return output;
    }

    static void Main() {
        var serializer = new JavaScriptSerializer();
        while (true) {
            long started = Stopwatch.GetTimestamp();
            try {
                if (lastDiscovery == 0 || (started - lastDiscovery) / Stopwatch.Frequency >= 60) {
                    lastDiscovery = started;
                    adapters = Discover();
                }
                Console.WriteLine(serializer.Serialize(Sample()));
            } catch (System.IO.IOException) { return; }
            catch { Console.WriteLine("[]"); }
            Cadence.Wait(started);
        }
    }
}
