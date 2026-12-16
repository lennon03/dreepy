// The command line tools of the helper (it is a Windows program, so they attach to the console that started it):
//   DreepyHelper.exe --capture-test [seconds]   prints the loudness and the peak of both taps every second. Read only.
//   DreepyHelper.exe --feedback-test            for the user: asks first, then, while music plays, switches dreepy.txt between 0 and -12 dB
//                                               and says whether each tap hears it. Saves which tap to trust.
//   DreepyHelper.exe --self-test <file>         (hidden) the shared test vectors and the config.txt edit; see SelfTest.cs
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace Dreepy
{
    static class Cli
    {
        [DllImport("kernel32.dll")] static extern bool AttachConsole(int pid);
        [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
        [DllImport("kernel32.dll")] static extern bool SetStdHandle(int which, IntPtr handle);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern IntPtr CreateFile(string name, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);

        /// <summary>A program built for the Windows subsystem has no console of its own: use the one it was started from, unless output is redirected.</summary>
        public static void Attach()
        {
            AttachConsole(-1);
            Redirect(-11, "CONOUT$", 0xC0000000, true);
            Redirect(-12, "CONOUT$", 0xC0000000, true);
            Redirect(-10, "CONIN$", 0x80000000, false);
            var o = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };
            Console.SetOut(o);
            Console.SetError(new StreamWriter(Console.OpenStandardError(), new UTF8Encoding(false)) { AutoFlush = true });
            Console.SetIn(new StreamReader(Console.OpenStandardInput()));
        }

        static void Redirect(int which, string device, uint access, bool write)
        {
            var h = GetStdHandle(which);
            if (h != IntPtr.Zero && h != new IntPtr(-1)) return; // redirected to a file or a pipe: keep it
            var f = CreateFile(device, access, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
            if (f != new IntPtr(-1)) SetStdHandle(which, f);
        }
    }

    /// <summary>A tap with a meter of its own, to compare the taps.</summary>
    sealed class Probe
    {
        public readonly Tap Tap;
        readonly LiveMeter meter;
        readonly object gate = new object();
        double sum, peak;
        int blocks;

        public Probe(string kind)
        {
            meter = new LiveMeter(Tap.SampleRate, e => { sum += e; blocks++; }, 2);
            Tap = new Tap(kind, (s, f) =>
            {
                lock (gate)
                {
                    for (var i = 0; i < f * 2; i++) { var a = Math.Abs(s[i]); if (a > peak) peak = a; }
                    meter.Process(s, f);
                }
            });
        }

        /// <summary>Loudness (LUFS) and peak (dBFS) since the last call; -infinity when nothing was heard.</summary>
        public void Take(out double lufs, out double peakDb)
        {
            lock (gate)
            {
                lufs = blocks > 0 ? Loudness.EnergyToLufs(sum / blocks) : double.NegativeInfinity;
                peakDb = peak > 0 ? 20 * Math.Log10(peak) : double.NegativeInfinity;
                sum = peak = 0;
                blocks = 0;
            }
        }

        public string State { get { return Tap.Running ? "listening" : Tap.Error != null ? "failed: " + Tap.Error : "starting"; } }
    }

    static class Diagnostics
    {
        static string F(double v) { return double.IsInfinity(v) ? "   -inf" : v.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture).PadLeft(7); }

        public static int CaptureTest(int seconds)
        {
            Console.WriteLine("Listening to the system sound for " + seconds + " s (nothing is played or changed).");
            var p = new Probe("process");
            var e = new Probe("endpoint");
            p.Tap.Start();
            e.Tap.Start();
            for (var t = 1; t <= seconds; t++)
            {
                Thread.Sleep(1000);
                double pl, pp, el, ep;
                p.Take(out pl, out pp);
                e.Take(out el, out ep);
                Console.WriteLine("t=" + t + "s  process: " + F(pl) + " LUFS " + F(pp) + " dBFS (" + p.State + ")   endpoint: " + F(el) + " LUFS " + F(ep) + " dBFS (" + e.State + ")");
            }
            p.Tap.Stop();
            e.Tap.Stop();
            return p.Tap.Error == null && e.Tap.Error == null ? 0 : 1;
        }

        public static int FeedbackTest(EqualizerApo apo, string dataDir)
        {
            Console.WriteLine("Dreepy feedback test");
            Console.WriteLine("It finds out whether the sound Dreepy listens to is heard before or after Equalizer APO changes it.");
            if (apo == null || !apo.Exists) { Console.WriteLine("Equalizer APO was not found."); return 1; }
            Mutex running;
            if (Global.SavedEnabled(dataDir) && Mutex.TryOpenExisting(@"Local\DreepyHelper" + Program.Port, out running))
            {
                running.Dispose();
                Console.WriteLine("All system sound is on, and it would change the gain during the test. Turn it off (right-click Dreepy in the tray), then run this again.");
                return 1;
            }
            Console.WriteLine("Start some music now and keep it playing (a few steady minutes of a song is best). For about 40 seconds this switches the");
            Console.WriteLine("volume of everything between normal and 12 dB lower, in " + apo.Folder + ", and puts everything back after.");
            Console.Write("Press Enter to start, or close this window to cancel: ");
            if (Console.ReadLine() == null) return 1;

            byte[] config = File.ReadAllBytes(apo.ConfigPath);
            var hadDreepy = File.Exists(apo.DreepyPath);
            byte[] dreepy = hadDreepy ? File.ReadAllBytes(apo.DreepyPath) : null;
            var hadBackup = File.Exists(apo.BackupPath);
            var p = new Probe("process");
            var e = new Probe("endpoint");
            var ok = false;
            double dp = 0, de = 0;
            try
            {
                var problem = apo.Install();
                if (problem != null) { Console.WriteLine(problem); return 1; }
                p.Tap.Start();
                e.Tap.Start();
                Thread.Sleep(3000);
                double l, k;
                p.Take(out l, out k);
                e.Take(out l, out k);
                apo.Write(0, null, null);
                Thread.Sleep(1500);
                double pl, pk, el, ek;
                p.Take(out pl, out pk);
                e.Take(out el, out ek);
                Console.WriteLine("process tap: " + p.State + ", " + F(pl) + " LUFS; endpoint tap: " + e.State + ", " + F(el) + " LUFS");
                if (!(pl > -60) && !(el > -60)) { Console.WriteLine("Neither tap hears music. Play something and run this again."); return 1; }

                var diffP = new List<double>();
                var diffE = new List<double>();
                for (var round = 1; round <= 4; round++)
                {
                    var level = new double[2][];
                    foreach (var db in new[] { 0.0, -12.0 })
                    {
                        apo.Write(db, null, null);
                        Thread.Sleep(1200); // Equalizer APO reloads, and the tap needs a moment
                        p.Take(out l, out k);
                        e.Take(out l, out k);
                        Thread.Sleep(2000);
                        p.Take(out pl, out pk);
                        e.Take(out el, out ek);
                        level[db == 0 ? 0 : 1] = new[] { pl, el };
                    }
                    var a = level[0][0] - level[1][0];
                    var b = level[0][1] - level[1][1];
                    if (!double.IsNaN(a) && !double.IsInfinity(a)) diffP.Add(a);
                    if (!double.IsNaN(b) && !double.IsInfinity(b)) diffE.Add(b);
                    Console.WriteLine("round " + round + ": a 12 dB cut was heard as " + F(a).Trim() + " dB by the process tap, " + F(b).Trim() + " dB by the endpoint tap");
                }
                dp = Average(diffP);
                de = Average(diffE);
                ok = true;
            }
            finally
            {
                p.Tap.Stop();
                e.Tap.Stop();
                try
                {
                    if (hadDreepy) File.WriteAllBytes(apo.DreepyPath, dreepy); else if (File.Exists(apo.DreepyPath)) File.Delete(apo.DreepyPath);
                    File.WriteAllBytes(apo.ConfigPath, config);
                    if (!hadBackup && File.Exists(apo.BackupPath)) File.Delete(apo.BackupPath);
                    Console.WriteLine("Everything is back as it was.");
                }
                catch (Exception ex) { Console.WriteLine("Could not put everything back: " + ex.Message); }
            }
            if (!ok) return 1;

            // heard: at least half of the 12 dB came through, which means that tap is after Equalizer APO. The music itself gets louder and
            // quieter for both taps alike, so when only one of them hears the cut, the difference between them is the sure sign.
            var heardP = dp > 6;
            var heardE = de > 6;
            if (Math.Abs(de - dp) > 6) { heardE = de > dp; heardP = !heardE; }
            Console.WriteLine("process tap: " + (heardP ? "hears Dreepy's own change (after Equalizer APO), so Dreepy takes its gain off the reading" : "does not hear Dreepy's change (before Equalizer APO): good"));
            Console.WriteLine("endpoint tap: " + (heardE ? "hears Dreepy's own change (after Equalizer APO), so Dreepy takes its gain off the reading" : "does not hear Dreepy's change"));
            var tap = !heardP ? "process" : !heardE ? "endpoint" : "process";
            Global.SaveTaps(dataDir, tap, heardP, heardE);
            Console.WriteLine("Saved: Dreepy will use the " + tap + " tap.");
            return 0;
        }

        static double Average(List<double> v)
        {
            if (v.Count == 0) return 0;
            double s = 0;
            foreach (var d in v) s += d;
            return s / v.Count;
        }
    }
}
