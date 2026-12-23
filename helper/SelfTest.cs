// `DreepyHelper.exe --self-test helper/global-vectors.json` (hidden): runs the shared test vectors through the C# tracker, meter, table
// and applied-gain code, and the edit of config.txt in a temp folder. Prints the failures and exits with 1 if there are any.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;

namespace Dreepy
{
    static class SelfTest
    {
        static int checks, failures;

        static void Check(bool ok, string what)
        {
            checks++;
            if (ok) return;
            failures++;
            if (failures <= 40) Console.WriteLine("FAIL " + what);
        }

        static bool Near(double a, double b, double tolerance) { return Math.Abs(a - b) <= tolerance; }
        static double D(object o) { double v; Json.Num(o, out v); return v; }
        static IList<object> A(object o) { return Json.Arr(o); }
        static object G(object o, string key) { return Json.Get(Json.Obj(o), key); }

        public static int Run(string vectorsFile)
        {
            var vectors = Json.Parse(File.ReadAllText(vectorsFile, Encoding.UTF8));
            Tracker(G(vectors, "tracker"));
            Meter(G(vectors, "meter"));
            var table = Table(G(vectors, "table"), G(vectors, "lookups"), G(vectors, "applied"));
            Validation(G(vectors, "table"));
            ConfigEdits();
            ApoFolder(table);
            Controller(G(vectors, "table"));
            LiveInput();
            SystemVolumeGain();
            Console.WriteLine(failures == 0 ? "self-test ok: " + checks + " checks" : "self-test FAILED: " + failures + " of " + checks + " checks");
            return failures == 0 ? 0 : 1;
        }

        static void Tracker(object scenarios)
        {
            foreach (var s in A(scenarios))
            {
                var name = (string)G(s, "name");
                var t = new LiveTracker(D(G(s, "reference")));
                var checkList = A(G(s, "checks"));
                var next = 0;
                var at = 0;
                foreach (var seg in A(G(s, "segments")))
                {
                    var lufs = G(seg, "lufs");
                    var energy = lufs == null ? 0 : Loudness.LufsToEnergy(D(lufs));
                    for (var b = 0; b < (int)D(G(seg, "blocks")); b++)
                    {
                        t.Push(energy);
                        at++;
                        if (next < checkList.Count && (int)D(G(checkList[next], "at")) == at)
                        {
                            var c = checkList[next++];
                            Check(Near(t.Lufs, D(G(c, "lufs")), 1e-6), name + " lufs at " + at + ": " + t.Lufs + " vs " + D(G(c, "lufs")));
                            Check(Near(t.CorrectionDb, D(G(c, "correctionDb")), 1e-6), name + " correction at " + at + ": " + t.CorrectionDb + " vs " + D(G(c, "correctionDb")));
                            Check(t.Held == (bool)G(c, "held"), name + " held at " + at);
                        }
                    }
                }
                Check(next == checkList.Count, name + ": all checks reached");
            }
        }

        static void Meter(object meters)
        {
            foreach (var s in A(meters))
            {
                var sr = (int)D(G(s, "sr"));
                var want = A(G(s, "energies"));
                var got = new List<double>();
                var m = new LiveMeter(sr, e => got.Add(e), 2);
                var n = Loudness.Round(sr * D(G(s, "seconds")));
                double fl = D(G(s, "freqL")), al = D(G(s, "ampL")), fr = D(G(s, "freqR")), ar = D(G(s, "ampR"));
                for (int from = 0, chunk = 128; from < n; from += chunk, chunk = chunk == 128 ? 480 : 128)
                {
                    var len = Math.Min(chunk, n - from);
                    var buf = new float[len * 2];
                    for (var i = 0; i < len; i++)
                    {
                        buf[i * 2] = (float)(al * Math.Sin((2 * Math.PI * fl * (from + i)) / sr));
                        buf[i * 2 + 1] = (float)(ar * Math.Sin((2 * Math.PI * fr * (from + i)) / sr));
                    }
                    m.Process(buf, len);
                }
                Check(got.Count == want.Count, "meter " + sr + ": " + got.Count + " blocks, wanted " + want.Count);
                for (var i = 0; i < Math.Min(got.Count, want.Count); i++)
                    Check(Math.Abs(got[i] - D(want[i])) / D(want[i]) < 1e-6, "meter " + sr + " block " + i + ": " + got[i] + " vs " + D(want[i]));
            }
        }

        static GlobalTable Table(object raw, object lookups, object applied)
        {
            string error;
            var table = GlobalTable.Parse(raw, out error);
            Check(table != null, "the vectors' table is valid: " + error);
            if (table == null) return null;
            foreach (var l in A(lookups))
            {
                var row = table.Lookup(D(G(l, "x")));
                var want = A(G(l, "row"));
                Check(Near(row.Gain, D(want[0]), 1e-6) && Near(row.Peak, D(want[1]), 1e-6), "lookup " + D(G(l, "x")) + " gain and peak");
                for (var k = 0; k < row.FilterGains.Length; k++) Check(Near(row.FilterGains[k], D(want[k + 2]), 1e-6), "lookup " + D(G(l, "x")) + " filter " + k);
            }
            foreach (var a in A(applied))
            {
                var row = A(G(a, "row"));
                var peak = G(a, "peakDb");
                var gain = Math.Min(D(G(a, "correction")) + D(row[0]), -(peak == null ? 0 : D(peak)) - D(row[1]));
                Check(Near(gain, D(G(a, "expected")), 1e-6), "applied gain " + gain + " vs " + D(G(a, "expected")));
            }
            return table;
        }

        static void Validation(object raw)
        {
            string error;
            foreach (var bad in new[] {
                "{\"v\":2}", "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":0,\"filters\":[],\"rows\":[[0,0],[0,0]]}",
                "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[{\"type\":\"pk\",\"freq\":10,\"q\":1}],\"rows\":[[0,0,0],[0,0,0]]}",
                "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[{\"type\":\"pk\",\"freq\":100,\"q\":50}],\"rows\":[[0,0,0],[0,0,0]]}",
                "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[],\"rows\":[[0,0]]}",
                "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[],\"rows\":[[0,99],[0,0]]}",
                "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[],\"rows\":[[0,\"x\"],[0,0]]}",
                "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[],\"rows\":[[-121,0],[0,0]]}",
                "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[{\"type\":\"pk\",\"freq\":100,\"q\":1}],\"rows\":[[0,0,-31],[0,0,0]]}",
                "{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[],\"rows\":[[0,0,0],[0,0]]}" })
                Check(GlobalTable.Parse(Json.Parse(bad), out error) == null, "a bad table is refused: " + bad);
            Check(GlobalTable.Parse(Json.Parse("{\"v\":1,\"referenceLufs\":-18,\"minDb\":-60,\"stepDb\":10,\"filters\":[],\"rows\":[[-100,0],[-120,0]]}"), out error) != null, "a low preamp is fine: " + error);
        }

        // ---------- config.txt ----------
        static byte[] Enc(string text, string how)
        {
            var body = how == "utf16le" ? new UnicodeEncoding(false, false).GetBytes(text) : how == "utf16be" ? new UnicodeEncoding(true, false).GetBytes(text) : new UTF8Encoding(false).GetBytes(text);
            byte[] bom = how == "utf8bom" ? new byte[] { 0xEF, 0xBB, 0xBF } : how == "utf16le" ? new byte[] { 0xFF, 0xFE } : how == "utf16be" ? new byte[] { 0xFE, 0xFF } : new byte[0];
            var all = new byte[bom.Length + body.Length];
            Array.Copy(bom, all, bom.Length);
            Array.Copy(body, 0, all, bom.Length, body.Length);
            return all;
        }

        static bool Same(byte[] a, byte[] b)
        {
            if (a.Length != b.Length) return false;
            for (var i = 0; i < a.Length; i++) if (a[i] != b[i]) return false;
            return true;
        }

        static void ConfigEdits()
        {
            var bodies = new[]
            {
                "Device: all\r\nPreamp: -3 dB\r\nInclude: peace.txt",   // no trailing newline
                "Device: all\r\nPreamp: -3 dB\r\nInclude: peace.txt\r\n",
                "Device: all\nPreamp: -3 dB\nInclude: peace.txt\n",
                "", "Preamp: -1 dB", "# a comment\r\n\r\nDevice: headphones\r\n",
            };
            foreach (var how in new[] { "utf8", "utf8bom", "utf16le", "utf16be" })
                foreach (var body in bodies)
                {
                    var original = Enc(body, how);
                    var what = how + " " + Json.Write(body);
                    Check(!ConfigText.HasInclude(original), what + ": no line yet");
                    var added = ConfigText.AddInclude(original);
                    Check(ConfigText.HasInclude(added), what + ": line added");
                    Check(added.Length > original.Length, what + ": longer");
                    Check(Same(ConfigText.AddInclude(added), added), what + ": adding twice changes nothing");
                    Check(Same(ConfigText.RemoveInclude(added), original), what + ": uninstall gives back the original bytes");
                    // the line really is the first one, in the same encoding and with the same line ends
                    var firstLine = Enc(ConfigText.IncludeLine + (body.Contains("\r\n") || body.Length == 0 ? "\r\n" : body.Contains("\n") ? "\n" : "\r\n"), how);
                    var head = new byte[firstLine.Length];
                    Array.Copy(added, head, Math.Min(head.Length, added.Length));
                    Check(Same(head, firstLine), what + ": the line is first");
                }
            // a line that is already there is left alone, and uninstall takes it out
            var there = Enc("Include: dreepy.txt\r\nDevice: all\r\n", "utf8");
            Check(Same(ConfigText.AddInclude(there), there), "a line already there is kept");
            Check(Same(ConfigText.RemoveInclude(there), Enc("Device: all\r\n", "utf8")), "a line already there is removed by uninstall");
            // commented out: it does not count, and the comment stays
            var commented = Enc("# Include: dreepy.txt\r\nDevice: all\r\n", "utf8");
            Check(!ConfigText.HasInclude(commented), "a commented out line is not the line");
            var fixedUp = ConfigText.AddInclude(commented);
            Check(Same(fixedUp, Enc("Include: dreepy.txt\r\n# Include: dreepy.txt\r\nDevice: all\r\n", "utf8")), "a commented out line stays and the real one goes on top");
            Check(Same(ConfigText.RemoveInclude(fixedUp), commented), "uninstall leaves the comment");
            // below a Device: line it would be limited to that device: it moves to the top
            var low = Enc("Device: all\r\nInclude: dreepy.txt\r\n", "utf8");
            Check(!ConfigText.HasInclude(low), "below a Device line is not enough");
            Check(Same(ConfigText.AddInclude(low), Enc("Include: dreepy.txt\r\nDevice: all\r\n", "utf8")), "it moves to the top");
        }

        /// <summary>What a page sends for Direct to DAC: only well formed sound and commands become lines for the output program.</summary>
        static void LiveInput()
        {
            Check(Output.PcmLine(new byte[8]) == "{\"cmd\":\"pcm\",\"d\":\"AAAAAAAAAAA=\"}", "one frame of sound");
            foreach (var n in new[] { 0, 4, 12, Output.LiveMax + 8 }) Check(Output.PcmLine(new byte[n]) == null, "sound of " + n + " bytes is refused");
            Check(Output.PcmLine(new byte[Output.LiveMax]) != null, "the largest chunk");
            bool open;
            Check(Output.LiveLine("a", "{\"type\":\"live\",\"cmd\":\"open\",\"id\":\"a-1\",\"rate\":48000}", null, out open) == "{\"cmd\":\"liveopen\",\"load\":\"a-1\",\"rate\":48000,\"device\":null}" && open, "open");
            foreach (var bad in new[] { "", "nonsense", "[]", "{\"cmd\":\"play\"}", "{\"type\":\"live\",\"cmd\":\"load\"}",
                "{\"type\":\"live\",\"cmd\":\"open\",\"id\":\"../x\",\"rate\":48000}", "{\"type\":\"live\",\"cmd\":\"open\",\"id\":\"a\"}",
                "{\"type\":\"live\",\"cmd\":\"open\",\"id\":\"a\",\"rate\":7999}", "{\"type\":\"live\",\"cmd\":\"open\",\"id\":\"a\",\"rate\":48000.5}",
                "{\"type\":\"live\",\"cmd\":\"open\",\"id\":\"a\",\"rate\":\"48000\"}" })
                Check(Output.LiveLine("a", bad, null, out open) == null && !open, "refused: " + bad);
            Check(Output.LiveLine("no/such", "{\"type\":\"live\",\"cmd\":\"play\"}", null, out open) == null, "a bad page id is refused");
            Check(Output.LiveLine("a", "{\"type\":\"live\",\"cmd\":\"idle\",\"drain\":true}", null, out open) == "{\"cmd\":\"liveidle\",\"drain\":true}", "idle");
            Check(Output.LiveLine("a", "{\"type\":\"live\",\"cmd\":\"close\"}", null, out open) == "{\"cmd\":\"stop\"}", "close");
        }

        /// <summary>Who applies the system volume in Direct to DAC (the same cases as shared\direct.test.ts).</summary>
        static void SystemVolumeGain()
        {
            Func<float, bool, Volume> v = (db, muted) => new Volume { Available = true, Db = db, Scalar = 0.5f, Muted = muted };
            var none = new Output.Sound("x", 1, 0, v(-18, false));
            Check(Near(none.Db, -18, 1e-6) && !none.Mute && !none.Quiet && none.Json().Contains("\"by\":\"dreepy\""), "no hardware volume: applied here");
            var dac = new Output.Sound("x", 1, 3, v(-18, true));
            Check(dac.Db == 0 && !dac.Mute && dac.Json().Contains("\"by\":\"dac\""), "hardware volume and mute: nothing here");
            Check(new Output.Sound("x", 1, 1, v(-18, true)).Mute, "hardware volume, no hardware mute: muted here");
            var mute = new Output.Sound("x", 1, 2, v(-18, true));
            Check(Near(mute.Db, -18, 1e-6) && !mute.Mute, "hardware mute only");
            var unasked = new Output.Sound("x", 1, -1, v(-18, false));
            Check(unasked.Db == -40 && unasked.Quiet, "support unknown: quiet");
            Check(new Output.Sound("x", 1, -1, v(-60, false)).Db == -60, "quiet is never louder than the system volume");
            var unread = new Output.Sound("x", 1, 3, Volume.None);
            Check(unread.Db == -40 && unread.Quiet && unread.Json().Contains("\"system\":null"), "unreadable: quiet, also with a hardware volume");
            unread.Next(v(0, false));
            Check(unread.Db == -40, "a quiet opening stays quiet");
            Check(new Output.Sound("x", 1, 0, v(6, false)).Db == 0, "never above 0 dB");
            Check(new Output.Sound("x", 1, 0, new Volume { Available = true, Db = -65, Scalar = 0 }).Mute, "at 0 % it is silent");
            Check(none.Next(v(-30, false)) && Near(none.Db, -30, 1e-6), "a change is followed");
            Check(!none.Next(Volume.None) && Near(none.Db, -30, 1e-6), "a failed reading holds");
            Check(none.Next(v(-30, true)) && none.Mute, "muted");
            Check(new Output.Sound("x", 7, 0, v(-18, false)).Command() == "{\"cmd\":\"livegain\",\"open\":7,\"db\":-18,\"mute\":false}", "the program's line");
        }

        static byte[] Wav(int channels, int rate, int frames)
        {
            var m = new MemoryStream();
            var w = new BinaryWriter(m);
            var size = channels * frames * 4;
            w.Write(Encoding.ASCII.GetBytes("RIFF")); w.Write(36 + size); w.Write(Encoding.ASCII.GetBytes("WAVEfmt ")); w.Write(16);
            w.Write((short)3); w.Write((short)channels); w.Write(rate); w.Write(rate * channels * 4); w.Write((short)(channels * 4)); w.Write((short)32);
            w.Write(Encoding.ASCII.GetBytes("data")); w.Write(size); w.Write(new byte[size]);
            return m.ToArray();
        }

        static bool Active(Global g) { return (bool)G(Json.Parse(g.StatusJson()), "active"); }

        /// <summary>The controller on a temp folder, stepped by hand. Loudness off: nothing is captured.</summary>
        static void Controller(object table)
        {
            var dir = Path.Combine(Path.GetTempPath(), "dreepy-selftest-" + Guid.NewGuid().ToString("N"));
            var before = Environment.GetEnvironmentVariable("DREEPY_APO_CONFIG");
            Directory.CreateDirectory(dir);
            try
            {
                Environment.SetEnvironmentVariable("DREEPY_APO_CONFIG", dir); // the output device is then not looked up in the registry
                var apo = new EqualizerApo(dir);
                File.WriteAllText(apo.ConfigPath, "Preamp: -3 dB\r\n");
                var g = new Global(Path.Combine(dir, "data"), apo);
                g.Set(true, false, null);
                Check(g.Enabled && !Active(g), "switched on, nothing written yet: not active");
                g.Tick();
                Check(!Active(g) && g.Problem() != null && g.Problem().StartsWith("Your EQ"), "no table: not active, and said so: " + g.Problem());
                Check(g.SetTable(table) == null, "the table");
                g.Tick();
                Check(Active(g) && g.Problem() == null, "written: active. " + g.Problem());
                g.Tick();
                Check(Active(g), "nothing new to write: still active");

                File.Delete(apo.DreepyPath);
                Directory.CreateDirectory(apo.DreepyPath); // a write now fails
                g.SetTable(table);
                g.Tick();
                Check(!Active(g) && g.Problem() != null, "a failed write: not active, and said so");
                Directory.Delete(apo.DreepyPath);
                g.Tick();
                Check(Active(g) && File.Exists(apo.DreepyPath), "the failed write is tried again");

                const string flat = "Stage: post-mix\r\nPreamp: 0 dB\r\nStage: post-mix capture\r\n";
                g.Pause(TimeSpan.FromMilliseconds(300)); // Windows asks to end the session
                g.Tick();
                Check(!Active(g) && File.ReadAllText(apo.DreepyPath) == flat, "session ending: flat, and it stays so");
                Thread.Sleep(400);
                g.Tick();
                Check(Active(g) && File.ReadAllText(apo.DreepyPath) != flat, "still running later: it was cancelled, written again");

                g.Set(false, null, null);
                Check(!Active(g), "off: not active");
                g.Set(true, null, null);
                g.Tick();
                g.Shutdown();
                g.Tick();
                g.SetTable(table);
                g.Tick();
                Check(!Active(g) && File.ReadAllText(apo.DreepyPath) == flat, "after Shutdown nothing is written any more");
            }
            finally
            {
                Environment.SetEnvironmentVariable("DREEPY_APO_CONFIG", before);
                try { Directory.Delete(dir, true); } catch (Exception) { }
            }
        }

        static void ApoFolder(GlobalTable table)
        {
            var dir = Path.Combine(Path.GetTempPath(), "dreepy-selftest-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            try
            {
                var apo = new EqualizerApo(dir);
                var original = Enc("Device: all\r\nPreamp: -3 dB", "utf8bom");
                File.WriteAllBytes(apo.ConfigPath, original);
                Check(apo.Exists, "the temp folder counts as a config folder");
                Check(apo.Install() == null, "install");
                Check(ConfigText.HasInclude(File.ReadAllBytes(apo.ConfigPath)), "include line in config.txt");
                Check(Same(File.ReadAllBytes(apo.BackupPath), original), "the backup is the original");
                File.WriteAllBytes(apo.ConfigPath, Enc("Preamp: -9 dB", "utf8")); // someone changed it: the backup stays the first one
                Check(apo.Install() == null && Same(File.ReadAllBytes(apo.BackupPath), original), "the backup is never overwritten");
                File.WriteAllBytes(apo.ConfigPath, original);

                Check(apo.WriteFlat() == null, "flat write");
                Check(File.ReadAllText(apo.DreepyPath) == "Stage: post-mix\r\nPreamp: 0 dB\r\nStage: post-mix capture\r\n", "flat dreepy.txt");
                var row = table.Lookup(-55);
                Check(apo.Write(-3.456, table.Filters, row.FilterGains) == null, "write");
                var expected = "Stage: post-mix\r\nPreamp: -3.46 dB\r\nFilter 1: ON LSC Fc 100 Hz Gain 5 dB Q 0.7\r\nFilter 2: ON PK Fc 1000 Hz Gain 1.5 dB Q 1.2\r\n" +
                               "Filter 3: ON HSC Fc 8000 Hz Gain 0.75 dB Q 0.7\r\nStage: post-mix capture\r\n";
                Check(File.ReadAllText(apo.DreepyPath) == expected, "dreepy.txt text: " + File.ReadAllText(apo.DreepyPath).Replace("\r\n", "|"));
                // convolution: only files that are there are named, the device's rate picks one, the user's own files stay
                const string id = "0123456789abcdef";
                Check(apo.IrLines(id, 4) == "" && !apo.HasIr(id), "no files, no lines");
                var wav = Wav(4, 48000, 2);
                Check(EqualizerApo.IrOk(wav, 48000) && !EqualizerApo.IrOk(wav, 44100) && !EqualizerApo.IrOk(Wav(3, 48000, 2), 48000) && !EqualizerApo.IrOk(new byte[60], 48000), "the check of a response");
                Check(!EqualizerApo.IrId("../../x") && !EqualizerApo.IrId(id + "\n") && EqualizerApo.IrId(id), "the check of an id");
                Check(apo.SaveIr(id, 48000, wav) == null && apo.HasIr(id), "a response is stored");
                File.WriteAllText(Path.Combine(dir, "dreepy-ir-mine.wav"), "x");
                var four = apo.IrLines(id, 4);
                Check(four == "If: (outputChannelCount >= 2) and (sampleRate == 48000)\r\nCopy: DLL=L DLR=L DRL=R DRR=R\r\nChannel: DLL DLR DRL DRR\r\nConvolution: dreepy-ir-" + id +
                    "-48000.wav\r\nChannel: all\r\nCopy: L=DLL+DRL R=DLR+DRR\r\nEndIf:\r\n", "4 channels: " + four);
                Check(apo.IrLines(id, 2).Contains("Channel: L R\r\nConvolution: "), "2 channels");
                Check(apo.Write(-3, table.Filters, row.FilterGains, four) == null && File.ReadAllText(apo.DreepyPath).EndsWith("EndIf:\r\nStage: post-mix capture\r\n"), "convolution after the filters");
                const string guid = "{1a2b3c4d-0000-1111-2222-0123456789ab}";
                Check(apo.Write(-3, table.Filters, row.FilterGains, "", "{0.0.0.00000000}." + guid) == null &&
                      File.ReadAllText(apo.DreepyPath).StartsWith("Device: " + guid + "\r\nStage: post-mix\r\nPreamp: -3 dB\r\n"), "only for the output it is written for");
                Check(EqualizerApo.Format(0, null, null, "", "speakers").StartsWith("Stage: "), "no GUID, no Device line");
                // what the second process does once the helper is gone (no process has this id)
                var mutexName = "dreepy-selftest-" + Guid.NewGuid().ToString("N");
                using (var taken = new Mutex(false, mutexName))
                {
                    FlatGuard.WaitThenFlat(int.MaxValue, mutexName, apo);
                    Check(File.ReadAllText(apo.DreepyPath).StartsWith("Device: "), "a new helper has taken over: left alone");
                }
                FlatGuard.WaitThenFlat(int.MaxValue, mutexName, apo);
                Check(File.ReadAllText(apo.DreepyPath) == "Stage: post-mix\r\nPreamp: 0 dB\r\nStage: post-mix capture\r\n", "the helper is gone: flat");
                apo.ClearIrs(null);
                Check(!apo.HasIr(id) && File.Exists(Path.Combine(dir, "dreepy-ir-mine.wav")), "only Dreepy's responses are deleted");

                var texts = Json.Arr(Json.Parse(apo.TextsJson()));
                Check(texts.Count == 2 && (string)G(texts[0], "text") == File.ReadAllText(apo.DreepyPath) && (string)G(texts[1], "name") == "config.txt", "the page is shown the files as they are");
                Check(ConfigText.Text(new byte[] { 0x23, 0xC3, 0xA9 }) == "#\u00e9" && ConfigText.Text(new byte[] { 0x23, 0xE9 }) == "#\u00e9", "text without a mark: UTF-8, else ANSI");
                Check(apo.WriteFlat() == null && File.ReadAllText(apo.DreepyPath).StartsWith("Stage: post-mix\r\nPreamp: 0 dB"), "flat again (a shorter file)");
                Check(File.ReadAllText(apo.DreepyPath).Length == "Stage: post-mix\r\nPreamp: 0 dB\r\nStage: post-mix capture\r\n".Length, "nothing of the longer file is left");
                Check(apo.Uninstall() == null, "uninstall");
                Check(Same(File.ReadAllBytes(apo.ConfigPath), original), "config.txt is as it was");
                Check(!File.Exists(apo.DreepyPath), "dreepy.txt is gone");
            }
            finally { try { Directory.Delete(dir, true); } catch (Exception) { } }
        }
    }
}
