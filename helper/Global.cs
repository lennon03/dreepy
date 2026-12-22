// Global mode (docs/next/GLOBAL.md): Dreepy's gain and EQ on all system sound. The helper listens to the system sound (Capture.cs),
// estimates its loudness (LiveTracker.cs), looks up the EQ in the table the app pushed, and writes the result into Equalizer
// APO's dreepy.txt (EqualizerApo.cs). The audio never passes through Dreepy. The math of the table is shared/global.ts.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace Dreepy
{
    /// <summary>Just enough JSON: System.Web.Extensions ships with Windows.</summary>
    static class Json
    {
        static readonly JavaScriptSerializer S = new JavaScriptSerializer { MaxJsonLength = 20 << 20 };
        public static object Parse(string s) { return S.DeserializeObject(s); }
        public static string Write(object o) { return S.Serialize(o); }
        public static Dictionary<string, object> Obj(object o) { return o as Dictionary<string, object>; }
        public static IList<object> Arr(object o)
        {
            var a = o as object[];
            if (a != null) return a;
            var l = o as ArrayList;
            if (l == null) return null;
            var r = new object[l.Count];
            l.CopyTo(r);
            return r;
        }
        public static bool Num(object o, out double v)
        {
            v = 0;
            if (o is int || o is long || o is decimal || o is double || o is float) { v = Convert.ToDouble(o, CultureInfo.InvariantCulture); return !double.IsNaN(v) && !double.IsInfinity(v); }
            return false;
        }
        public static object Get(Dictionary<string, object> d, string key) { object v; return d != null && d.TryGetValue(key, out v) ? v : null; }
        public static string N(double v, int digits) { return (Math.Round(v, digits) + 0.0).ToString(CultureInfo.InvariantCulture); }
        public static string B(bool b) { return b ? "true" : "false"; }
        public static string Q(string s)
        {
            if (s == null) return "null";
            return Write(s);
        }
    }

    sealed class GlobalFilter
    {
        public string Type; // pk, lsq, hsq
        public double Freq, Q;
    }

    struct TableRow
    {
        public double Gain, Peak;
        public double[] FilterGains;
    }

    /// <summary>The table the app pushes (GlobalTable in shared/global.ts): the helper only looks up and interpolates.</summary>
    sealed class GlobalTable
    {
        public const int MaxFilters = 32, MaxRows = 400;
        public double ReferenceLufs, MinDb, StepDb;
        public GlobalFilter[] Filters;
        public double[][] Rows;

        static bool In(object o, double lo, double hi, out double v) { return Json.Num(o, out v) && v >= lo && v <= hi; }

        /// <summary>Checks a pushed table (the same limits as parseGlobalTable); null and an error sentence when it is not fine.</summary>
        public static GlobalTable Parse(object raw, out string error)
        {
            error = null;
            var d = Json.Obj(raw);
            double v;
            var t = new GlobalTable();
            if (d == null || !Json.Num(Json.Get(d, "v"), out v) || v != 1) { error = "v must be 1"; return null; }
            if (!In(Json.Get(d, "referenceLufs"), -40, 0, out t.ReferenceLufs)) { error = "referenceLufs must be -40..0"; return null; }
            if (!In(Json.Get(d, "minDb"), -300, 300, out t.MinDb)) { error = "minDb must be -300..300"; return null; }
            if (!In(Json.Get(d, "stepDb"), 0.05, 50, out t.StepDb)) { error = "stepDb must be 0.05..50"; return null; }
            var fs = Json.Arr(Json.Get(d, "filters"));
            if (fs == null || fs.Count > MaxFilters) { error = "at most " + MaxFilters + " filters"; return null; }
            t.Filters = new GlobalFilter[fs.Count];
            for (var i = 0; i < fs.Count; i++)
            {
                var f = Json.Obj(fs[i]);
                var type = f == null ? null : Json.Get(f, "type") as string;
                var nf = new GlobalFilter { Type = type };
                if (type != "pk" && type != "lsq" && type != "hsq") { error = "filter type must be pk, lsq or hsq"; return null; }
                if (!In(Json.Get(f, "freq"), 20, 20000, out nf.Freq)) { error = "filter freq must be 20..20000"; return null; }
                if (!In(Json.Get(f, "q"), 0.1, 20, out nf.Q)) { error = "filter q must be 0.1..20"; return null; }
                t.Filters[i] = nf;
            }
            var rs = Json.Arr(Json.Get(d, "rows"));
            if (rs == null || rs.Count < 2 || rs.Count > MaxRows) { error = "rows must be 2.." + MaxRows; return null; }
            t.Rows = new double[rs.Count][];
            for (var i = 0; i < rs.Count; i++)
            {
                var r = Json.Arr(rs[i]);
                if (r == null || r.Count != 2 + fs.Count) { error = "each row needs gain, peak and one gain per filter"; return null; }
                t.Rows[i] = new double[r.Count];
                for (var k = 0; k < r.Count; k++)
                    if (!In(r[k], k == 0 ? -120 : -30, 30, out t.Rows[i][k])) { error = k == 0 ? "row gain must be -120..30" : "row gains must be -30..30"; return null; }
            }
            return t;
        }

        /// <summary>The row for x: linear interpolation, the first or last row beyond the ends.</summary>
        public TableRow Lookup(double x)
        {
            var n = Rows.Length;
            var pos = Math.Min(n - 1, Math.Max(0, (x - MinDb) / StepDb));
            var i = Math.Min(n - 2, (int)Math.Floor(pos));
            var f = pos - i;
            var a = Rows[i];
            var b = Rows[i + 1];
            var row = new TableRow { Gain = a[0] + (b[0] - a[0]) * f, Peak = a[1] + (b[1] - a[1]) * f, FilterGains = new double[a.Length - 2] };
            for (var k = 2; k < a.Length; k++) row.FilterGains[k - 2] = a[k] + (b[k] - a[k]) * f;
            return row;
        }
    }

    sealed class GlobalSettings
    {
        public bool Enabled, Loudness = true, Eq = true;
        public string Tap;                 // "process", "endpoint" or null: which tap --feedback-test said to trust
        public string ConvId, ConvName;    // the response for the convolution, null: none
        public int ConvChannels;
        public double ConvPeak;
        public bool ConvOn;
        public bool? SubtractProcess, SubtractEndpoint; // does the tap hear our own gain (from --feedback-test)?
    }

    /// <summary>The whole of global mode in the helper. One instance, <see cref="Global.I"/>.</summary>
    sealed class Global
    {
        public static Global I;
        public const double DefaultReference = -18; // REFERENCE_LUFS in shared/defaults.ts
        const int TickMs = 250;           // at most 4 writes a second
        const double MinMove = 0.3;       // dB
        const int MaxRestores = 3;        // how often the include line is put back within RestoreWindow
        static readonly TimeSpan RestoreWindow = TimeSpan.FromMinutes(10);
        const double PeakFallDb = 0.25;   // per tick (1 dB a second): headroom comes back slowly, so the gain never jumps up inside a song

        readonly object sync = new object();
        readonly object audio = new object();
        readonly string dataDir;
        readonly EqualizerApo apo;
        GlobalSettings settings = new GlobalSettings();
        GlobalTable table;
        object tableRaw;

        // what the controller knows
        bool? covered;
        string deviceId;
        string setupProblem, writeProblem;
        int restores;
        DateTime lastCheck = DateTime.MinValue, lastDeviceCheck = DateTime.MinValue, enabledAt = DateTime.MinValue, lastRestore = DateTime.MinValue;
        double heldPeakDb;                // the peak the headroom is kept for: up at once, down slowly (easePeak in shared/global.ts)
        bool force;
        double[] lastWritten;             // gain, then the filter gains
        DateTime lastWriteAt = DateTime.MinValue;
        DateTime outputAt = DateTime.MinValue;   // the last write, flat or not
        string outputPregain = "null", outputFilters = "[]"; // what it was made of, for the page to show (GlobalOutput in shared/global.ts)
        double[] previous;
        int stable;
        DateTime holdUntil = DateTime.MinValue; // no convolution while Dreepy's player renders a song for headphones itself
        string convWritten = "";                // the convolution lines in dreepy.txt
        volatile bool stop;
        DateTime pausedUntil = DateTime.MinValue; // Windows asked to end the session: nothing is written until then

        // the listening
        Tap main, fallback;
        LiveMeter meter;
        LiveTracker tracker;
        double peak, priorPeak;           // linear, of this track and of the one before
        int musicBlocks, tracks;
        volatile float appliedGain;       // for the taps that hear our own gain
        double statusLufs = Loudness.NoReading, statusCorrection, statusGain, statusPeak = double.NaN;

        public Global(string dataDir, EqualizerApo apo)
        {
            this.dataDir = dataDir;
            this.apo = apo;
            tracker = new LiveTracker(DefaultReference);
            meter = new LiveMeter(Tap.SampleRate, OnBlock, 2);
        }

        string SettingsFile { get { return Path.Combine(dataDir, "global.json"); } }

        // ---------- start, stop ----------
        public void Start()
        {
            Load();
            if (apo != null && apo.Exists && File.Exists(apo.DreepyPath)) apo.WriteFlat(); // flat on start: a crash may have left a gain behind
            lock (sync)
            {
                if (settings.Enabled && apo != null && apo.Exists) { setupProblem = apo.Install(); enabledAt = DateTime.UtcNow; }
            }
            new Thread(Loop) { IsBackground = true, Name = "dreepy-global" }.Start();
        }

        /// <summary>Windows asks to end the session: flat, and no write for a while. A shutdown can still be cancelled and Windows does not
        /// say so here, so a helper that is still running after that goes on. A session that does end calls Shutdown.</summary>
        public void Pause(TimeSpan time)
        {
            lock (sync)
            {
                pausedUntil = DateTime.UtcNow + time;
                enabledAt = pausedUntil; // listening starts again then: no "cannot listen" before it had its time
                StopListening();
                Flat();
            }
        }

        /// <summary>Quit, session end, an unhandled error: listening stops and the EQ file goes flat.</summary>
        public void Shutdown()
        {
            stop = true;
            lock (sync) { StopListening(); Flat(); }
        }

        /// <summary>Uninstalling the helper: flat, and the include line and dreepy.txt removed.</summary>
        public void Uninstall()
        {
            Shutdown();
            if (apo != null && apo.Exists) apo.Uninstall();
        }

        void Flat()
        {
            convWritten = "";
            lastWritten = null;
            appliedGain = 0;
            statusGain = 0;
            outputPregain = "null";
            outputFilters = "[]";
            if (apo != null && apo.Exists && File.Exists(apo.DreepyPath)) { apo.WriteFlat(); outputAt = DateTime.UtcNow; }
        }

        // ---------- the switches and the table ----------
        public void Set(bool? enabled, bool? loudness, bool? eq)
        {
            lock (sync)
            {
                if (loudness != null) settings.Loudness = loudness.Value;
                if (eq != null) settings.Eq = eq.Value;
                if (enabled == true && !settings.Enabled)
                {
                    if (apo == null || !apo.Exists) { setupProblem = NotFound; }
                    else
                    {
                        setupProblem = apo.Install();
                        if (setupProblem == null) { settings.Enabled = true; restores = 0; writeProblem = null; enabledAt = DateTime.UtcNow; lastDeviceCheck = DateTime.MinValue; }
                    }
                }
                else if (enabled == false && settings.Enabled)
                {
                    settings.Enabled = false;
                    setupProblem = null;
                    StopListening();
                    Flat();
                    ResetMeasuring(); // what played before says nothing about what plays when this is turned on again
                }
                force = true;
                Save();
            }
        }

        /// <summary>One file of a response. Null when stored, else a sentence.</summary>
        public string StoreIr(object raw)
        {
            var d = Json.Obj(raw);
            var id = Json.Get(d, "id") as string;
            var data = Json.Get(d, "data") as string;
            double rate;
            if (!EqualizerApo.IrId(id)) return "bad id";
            if (!Json.Num(Json.Get(d, "rate"), out rate) || Array.IndexOf(EqualizerApo.IrRates, (int)rate) < 0) return "bad rate";
            if (data == null) return "no data";
            byte[] wav;
            try { wav = Convert.FromBase64String(data); } catch (FormatException) { return "data must be base64"; }
            if (!EqualizerApo.IrOk(wav, (int)rate)) return "not the WAV file Dreepy makes";
            lock (sync) return apo == null || !apo.Exists ? NotFound : apo.SaveIr(id, (int)rate, wav);
        }

        /// <summary>Which stored response is used, null for none. False when it is not a valid one.</summary>
        public bool SetConvolution(object raw)
        {
            var d = Json.Obj(raw);
            double channels = 0, peakDb = 0;
            if (raw != null && (d == null || !EqualizerApo.IrId(Json.Get(d, "id") as string) || !(Json.Get(d, "name") is string) || !(Json.Get(d, "on") is bool) ||
                !Json.Num(Json.Get(d, "channels"), out channels) || (channels != 2 && channels != 4) || !Json.Num(Json.Get(d, "peakDb"), out peakDb) || peakDb < 0 || peakDb > 24)) return false;
            lock (sync)
            {
                var id = Json.Get(d, "id") as string;
                if (apo == null || !apo.HasIr(id)) id = null; // its files never came
                settings.ConvId = id;
                settings.ConvName = id == null ? null : (string)Json.Get(d, "name");
                if (settings.ConvName != null && settings.ConvName.Length > 100) settings.ConvName = settings.ConvName.Substring(0, 100);
                settings.ConvChannels = (int)channels;
                settings.ConvPeak = peakDb;
                settings.ConvOn = id != null && (bool)Json.Get(d, "on");
                if (settings.Enabled) Tick(); // dreepy.txt stops naming the old files before they go
                if (apo != null && apo.Exists) apo.ClearIrs(id);
                Save();
            }
            return true;
        }

        /// <summary>Dreepy's player renders a song for headphones itself: no second convolution. It says so again every few seconds.</summary>
        public void HoldConvolution(bool on) { lock (sync) holdUntil = on ? DateTime.UtcNow.AddSeconds(15) : DateTime.MinValue; }

        bool Convolving(DateTime now) { return settings.ConvOn && settings.ConvId != null && now >= holdUntil; }

        public string SetTable(object raw)
        {
            string error;
            var t = GlobalTable.Parse(raw, out error);
            if (t == null) return error;
            lock (sync)
            {
                table = t;
                tableRaw = raw;
                lock (audio) tracker.SetReference(t.ReferenceLufs);
                force = true;
                Save();
            }
            return null;
        }

        const string NotFound = "Equalizer APO was not found. Install it from sourceforge.net/projects/equalizerapo, then turn this on again.";

        // ---------- the status ----------
        public string StatusJson()
        {
            lock (sync)
            {
                var supported = apo != null && apo.Exists;
                var problem = Problem(supported);
                // the player drops its own effects on "active", so only when dreepy.txt really holds them. covered == null (Windows cannot
                // tell) counts: the file is written all the same, and if the device has Equalizer APO the effects would be applied twice
                var active = !stop && supported && settings.Enabled && setupProblem == null && covered != false && restores < MaxRestores &&
                             lastWritten != null && writeProblem == null && !NoTable;
                return "{\"supported\":" + Json.B(supported) + ",\"backend\":" + (supported ? "\"equalizerapo\"" : "null") +
                       ",\"enabled\":" + Json.B(settings.Enabled) + ",\"loudness\":" + Json.B(settings.Loudness) + ",\"eq\":" + Json.B(EqOn) +
                       ",\"active\":" + Json.B(active) + ",\"problem\":" + Json.Q(problem) +
                       ",\"lufs\":" + (statusLufs > Loudness.NoReading ? Json.N(statusLufs, 1) : "null") +
                       ",\"correctionDb\":" + Json.N(statusCorrection, 1) + ",\"gainDb\":" + Json.N(statusGain, 1) +
                       ",\"peakDb\":" + (double.IsNaN(statusPeak) ? "null" : Json.N(statusPeak, 1)) +
                       ",\"convolution\":{\"id\":" + Json.Q(settings.ConvId) + ",\"name\":" + Json.Q(settings.ConvName) + ",\"on\":" + Json.B(settings.ConvOn) +
                       ",\"active\":" + Json.B(active && convWritten != "") + ",\"problem\":null}}";
            }
        }

        /// <summary>What Equalizer APO was last given: the parts of the pregain, the filters, and the files as they are on the disk.</summary>
        public string OutputJson()
        {
            lock (sync)
            {
                var supported = apo != null && apo.Exists;
                return "{\"backend\":" + (supported ? "\"equalizerapo\"" : "null") + ",\"on\":" + Json.B(outputPregain != "null") +
                       ",\"secondsAgo\":" + (outputAt == DateTime.MinValue ? "null" : Json.N(Math.Max(0, (DateTime.UtcNow - outputAt).TotalSeconds), 0)) +
                       ",\"pregain\":" + outputPregain + ",\"filters\":" + outputFilters + ",\"convolution\":" + (convWritten != "" ? Json.Q(settings.ConvName) : "null") +
                       ",\"texts\":" + (supported ? apo.TextsJson() : "[]") + "}";
            }
        }

        /// <summary>GlobalPregain and the filters, rounded as they are written.</summary>
        void Remember(double gain, double correction, TableRow row, double convPeak, IList<GlobalFilter> filters)
        {
            outputAt = DateTime.UtcNow;
            outputPregain = "{\"gainDb\":" + Json.N(gain, 2) + ",\"correctionDb\":" + Json.N(correction, 2) + ",\"tableDb\":" + Json.N(row.Gain, 2) +
                            ",\"songPeakDb\":" + Json.N(heldPeakDb, 2) + ",\"boostPeakDb\":" + Json.N(row.Peak, 2) + ",\"convPeakDb\":" + Json.N(convPeak, 2) + "}";
            var list = new List<string>();
            if (filters != null)
                for (var i = 0; i < filters.Count; i++)
                    list.Add("{\"type\":" + Json.Q(filters[i].Type) + ",\"freq\":" + Json.N(filters[i].Freq, 1) + ",\"q\":" + Json.N(filters[i].Q, 3) + ",\"gainDb\":" + Json.N(row.FilterGains[i], 2) + "}");
            outputFilters = "[" + string.Join(",", list.ToArray()) + "]";
        }

        public string Message() { return "{\"type\":\"global\",\"status\":" + StatusJson() + "}"; }

        string Problem(bool supported)
        {
            if (!supported) return setupProblem ?? NotFound;
            if (setupProblem != null) return setupProblem;
            if (!settings.Enabled) return null;
            if (restores >= MaxRestores) return "Another program keeps removing Dreepy's line from the Equalizer APO config.txt. Close it or add the line \"Include: dreepy.txt\" yourself.";
            if (covered == false && deviceId == null) return "No output device is connected. This goes on when there is one.";
            if (covered == false) return "Equalizer APO is not turned on for your current output device. Open its Device Selector and tick this device.";
            if (writeProblem != null) return writeProblem;
            if (settings.Loudness && DateTime.UtcNow - enabledAt > TimeSpan.FromSeconds(8) && !Listening())
                return "Dreepy cannot listen to the system sound" + (ListenError() != null ? " (" + ListenError() + ")" : "") + ". It tries again every few seconds.";
            if (NoTable) return "Your EQ is not applied yet. Open Dreepy once so it can send it.";
            if (covered == null && !EqualizerApo.Overridden) return "Dreepy could not check that Equalizer APO is on your output device. If you hear no change, turn it on in its Device Selector.";
            return null;
        }

        /// <summary>The tray's status line.</summary>
        public string Describe()
        {
            lock (sync)
            {
                if (!settings.Enabled) return null;
                return "All system sound: " + (covered == false || setupProblem != null ? "not active" : "gain " + Json.N(statusGain, 1) + " dB");
            }
        }

        /// <summary>The problem line for the user, null when there is none.</summary>
        public string Problem() { lock (sync) return Problem(apo != null && apo.Exists); }

        /// <summary>After an unhandled error: the EQ file goes flat (the next tick writes the gain again if the program goes on).</summary>
        public void FlatNow() { lock (sync) Flat(); }

        /// <summary>The EQ is applied: its switch, and always in "Already evened out" (where the EQ is all there is).</summary>
        bool EqOn { get { return settings.Eq || !settings.Loudness; } }

        /// <summary>The EQ should be applied but the app has not sent it yet.</summary>
        bool NoTable { get { return EqOn && table == null; } }

        bool measuring;

        /// <summary>A fresh tracker, meter and peaks: the next time loudness is measured it starts from nothing.</summary>
        void ResetMeasuring()
        {
            lock (audio)
            {
                tracker = new LiveTracker(table != null ? table.ReferenceLufs : DefaultReference);
                meter = new LiveMeter(Tap.SampleRate, OnBlock, 2);
                peak = priorPeak = 0;
                musicBlocks = tracks = 0;
            }
            measuring = false;
            heldPeakDb = 0;
            statusLufs = Loudness.NoReading;
            statusCorrection = 0;
            statusPeak = double.NaN;
        }

        public bool Enabled { get { lock (sync) return settings.Enabled; } }
        public bool Supported { get { return apo != null && apo.Exists; } }

        // ---------- the controller ----------
        void Loop()
        {
            while (!stop)
            {
                try { lock (sync) Tick(); }
                catch (Exception) { /* the next tick tries again */ }
                try { FlatGuard.Keep(Enabled && Supported); } // for when this process is killed
                catch (Exception) { /* without it, the next start writes flat */ }
                Thread.Sleep(TickMs);
            }
        }

        internal void Tick() // internal: the self-test steps it
        {
            if (stop || apo == null || !apo.Exists) return;
            var now = DateTime.UtcNow;
            if (!settings.Enabled) { StopListening(); return; }
            if (now < pausedUntil) return;

            if (now - lastDeviceCheck > TimeSpan.FromSeconds(1))
            {
                lastDeviceCheck = now;
                var id = Audio.DefaultId();
                if (id != deviceId || covered == null)
                {
                    var was = covered;
                    covered = id == null && !EqualizerApo.Overridden ? false : EqualizerApo.Covers(id); // no output device: nothing to change or to hear
                    if (id != deviceId || covered != was)
                    {
                        StopListening(); // the taps follow the new device from a fresh start
                        force = true;
                    }
                    deviceId = id;
                }
            }
            if (now - lastCheck > TimeSpan.FromSeconds(5))
            {
                lastCheck = now;
                if (lastWritten != null && apo.ChangedByOther()) force = true; // write ours again
                var present = apo.IncludePresent(); // null: the file is locked just now, which says nothing
                if (present == true && (restores >= MaxRestores || now - lastRestore > RestoreWindow)) restores = 0;
                else if (present == false && restores < MaxRestores)
                {
                    restores++; // another program (Peace) dropped our line: put it back, but not for ever
                    lastRestore = now;
                    if (restores < MaxRestores) setupProblem = apo.Install();
                }
                else if (setupProblem != null) setupProblem = apo.Install(); // a setup that failed is tried again
            }
            if (covered == false || restores >= MaxRestores || setupProblem != null)
            {
                StopListening();
                if (lastWritten != null) Flat();
                return;
            }
            // "Already evened out" (loudness off): nothing is captured or measured, the songs count as the reference loudness
            double lufs = Loudness.NoReading, correction = 0;
            double? peakDb = null;
            if (settings.Loudness)
            {
                Listen();
                lock (audio)
                {
                    lufs = tracker.Lufs;
                    correction = tracker.CorrectionDb;
                    // this track's peak once it has played 10 s, before that at least the last track's
                    var pk = musicBlocks >= 100 ? peak : Math.Max(peak, priorPeak);
                    peakDb = pk > 0 ? 20 * Math.Log10(pk) : (double?)null;
                }
            }
            else if (main != null || fallback != null || measuring)
            {
                StopListening();
                ResetMeasuring();
            }
            var known = lufs != Loudness.NoReading;
            var reference = table != null ? table.ReferenceLufs : DefaultReference;
            var x = Program.VolumeDb + (known ? lufs + correction : reference);
            var useTable = EqOn && table != null;
            var row = useTable ? table.Lookup(x) : new TableRow { FilterGains = new double[0] };
            heldPeakDb = settings.Loudness ? Math.Max(peakDb ?? 0, heldPeakDb - PeakFallDb) : 0;
            var conv = Convolving(now) && !NoTable ? apo.IrLines(settings.ConvId, settings.ConvChannels) : "";
            var convPeak = conv != "" ? settings.ConvPeak : 0;
            var gain = Math.Max(-60, Math.Min(30, Math.Min(correction + row.Gain, -heldPeakDb - row.Peak - convPeak)));

            var next = new double[1 + row.FilterGains.Length];
            next[0] = gain;
            Array.Copy(row.FilterGains, 0, next, 1, row.FilterGains.Length);

            statusLufs = known ? lufs : Loudness.NoReading;
            statusCorrection = correction;
            statusGain = gain;
            statusPeak = peakDb ?? double.NaN;

            // at most one write per tick; only for a move of 0.3 dB, plus one last write once things settle
            // Equalizer APO starts a response over at every write: with one, fewer and larger moves
            if (conv != convWritten) force = true;
            var minMove = conv != "" ? 1.0 : MinMove;
            var moved = lastWritten == null || lastWritten.Length != next.Length || Differs(lastWritten, next, minMove);
            var settled = false;
            if (!moved && Differs(lastWritten, next, 0.01))
            {
                stable = previous != null && !Differs(previous, next, 0.01) ? stable + 1 : 0;
                settled = stable >= 4;
            }
            else stable = 0;
            previous = next;
            if (!(force || moved || settled || writeProblem != null)) return; // a failed write is tried again
            if (!force && conv != "" && now - lastWriteAt < TimeSpan.FromSeconds(1)) return;
            force = false;
            stable = 0;
            writeProblem = apo.Write(gain, useTable ? table.Filters : null, row.FilterGains, conv, deviceId); // only the output being followed gets it
            if (writeProblem == null) { convWritten = conv; lastWritten = next; lastWriteAt = now; appliedGain = (float)gain; Remember(gain, correction, row, convPeak, useTable ? table.Filters : null); }
        }

        static bool Differs(double[] a, double[] b, double by)
        {
            for (var i = 0; i < a.Length; i++) if (Math.Abs(a[i] - b[i]) >= by) return true;
            return false;
        }

        // ---------- listening ----------
        bool Listening() { return (main != null && main.Running) || (fallback != null && fallback.Running); }
        string ListenError() { return main != null && main.Error != null ? main.Error : fallback != null ? fallback.Error : null; }

        void Listen()
        {
            measuring = true;
            if (main == null)
            {
                var endpointOnly = settings.Tap == "endpoint";
                Tap t = null;
                t = new Tap(endpointOnly ? "endpoint" : "process", (s, f) => OnAudio(t, s, f));
                main = t;
                t.Start();
            }
            // the process tap could not start (an older Windows): the whole output's loopback instead, minus our own gain
            if (fallback == null && main.Kind == "process" && main.Failures >= 2)
            {
                Tap t = null;
                t = new Tap("endpoint", (s, f) => OnAudio(t, s, f));
                fallback = t;
                t.Start();
            }
            else if (fallback != null && main.Running) { fallback.Stop(); fallback = null; }
        }

        void StopListening()
        {
            if (main != null) { main.Stop(); main = null; }
            if (fallback != null) { fallback.Stop(); fallback = null; }
        }

        bool Subtracts(Tap t)
        {
            var s = t.Kind == "endpoint" ? settings.SubtractEndpoint : settings.SubtractProcess;
            return s ?? (t.Kind == "endpoint"); // unproven: the process tap is trusted, the endpoint tap hears our own gain until a test says otherwise
        }

        double blockScale = 1;

        void OnAudio(Tap src, float[] samples, int frames)
        {
            if (src == null || (src == fallback && main != null && main.Running)) return;
            lock (audio)
            {
                var sub = Subtracts(src);
                blockScale = sub ? Math.Pow(10, -appliedGain / 10.0) : 1;
                var pk = 0f;
                for (var i = 0; i < frames * 2; i++) { var a = Math.Abs(samples[i]); if (a > pk) pk = a; }
                var linear = sub ? pk * Math.Pow(10, -appliedGain / 20.0) : pk;
                if (linear > peak) peak = linear;
                meter.Process(samples, frames);
            }
        }

        /// <summary>One block of the meter, with the audio lock held.</summary>
        void OnBlock(double energy)
        {
            tracker.Push(energy * blockScale);
            if (!tracker.Held) musicBlocks++;
            if (tracker.Tracks != tracks)
            {
                tracks = tracker.Tracks;
                // a track ended: its peak is the first guess for the next one, unless it was only a short sound
                if (musicBlocks >= 100) priorPeak = peak;
                peak = 0;
                musicBlocks = 0;
            }
        }

        // ---------- keeping it ----------
        void Load()
        {
            try
            {
                if (!File.Exists(SettingsFile)) return;
                var d = Json.Obj(Json.Parse(File.ReadAllText(SettingsFile, Encoding.UTF8)));
                if (d == null) return;
                if (Json.Get(d, "enabled") is bool) settings.Enabled = (bool)Json.Get(d, "enabled");
                if (Json.Get(d, "loudness") is bool) settings.Loudness = (bool)Json.Get(d, "loudness");
                if (Json.Get(d, "eq") is bool) settings.Eq = (bool)Json.Get(d, "eq");
                double n;
                var conv = Json.Get(d, "convId") as string;
                if (apo != null && apo.HasIr(conv))
                {
                    settings.ConvId = conv;
                    settings.ConvName = Json.Get(d, "convName") as string;
                    settings.ConvChannels = Json.Num(Json.Get(d, "convChannels"), out n) && n == 4 ? 4 : 2;
                    settings.ConvPeak = Json.Num(Json.Get(d, "convPeak"), out n) ? Math.Max(0, Math.Min(24, n)) : 0;
                    settings.ConvOn = Json.Get(d, "convOn") is bool && (bool)Json.Get(d, "convOn");
                }
                var tap = Json.Get(d, "tap") as string;
                settings.Tap = tap == "process" || tap == "endpoint" ? tap : null;
                if (Json.Get(d, "subtractProcess") is bool) settings.SubtractProcess = (bool)Json.Get(d, "subtractProcess");
                if (Json.Get(d, "subtractEndpoint") is bool) settings.SubtractEndpoint = (bool)Json.Get(d, "subtractEndpoint");
                string error;
                var t = GlobalTable.Parse(Json.Get(d, "table"), out error);
                if (t != null) { table = t; tableRaw = Json.Get(d, "table"); tracker.SetReference(t.ReferenceLufs); }
            }
            catch (Exception) { /* a damaged file is as good as none */ }
        }

        void Save()
        {
            try
            {
                Directory.CreateDirectory(dataDir);
                var d = new Dictionary<string, object>
                {
                    { "enabled", settings.Enabled }, { "loudness", settings.Loudness }, { "eq", settings.Eq },
                    { "tap", settings.Tap }, { "subtractProcess", settings.SubtractProcess }, { "subtractEndpoint", settings.SubtractEndpoint },
                    { "convId", settings.ConvId }, { "convName", settings.ConvName }, { "convChannels", settings.ConvChannels }, { "convPeak", settings.ConvPeak }, { "convOn", settings.ConvOn },
                    { "table", tableRaw }
                };
                var tmp = SettingsFile + ".tmp";
                File.WriteAllText(tmp, Json.Write(d), new UTF8Encoding(false));
                if (File.Exists(SettingsFile)) File.Delete(SettingsFile);
                File.Move(tmp, SettingsFile);
            }
            catch (Exception) { /* settings are kept in memory anyway */ }
        }

        /// <summary>Global mode is on in the saved settings.</summary>
        public static bool SavedEnabled(string dataDir)
        {
            var g = new Global(dataDir, null);
            g.Load();
            return g.settings.Enabled;
        }

        /// <summary>Saves what --feedback-test found.</summary>
        public static void SaveTaps(string dataDir, string tap, bool subtractProcess, bool subtractEndpoint)
        {
            var g = new Global(dataDir, null);
            g.Load();
            g.settings.Tap = tap;
            g.settings.SubtractProcess = subtractProcess;
            g.settings.SubtractEndpoint = subtractEndpoint;
            g.Save();
        }

        /// <summary>%LOCALAPPDATA%\Dreepy, a folder next to the exe with --portable, or DREEPY_HELPER_DATA.</summary>
        public static string DataDir(bool portable)
        {
            var env = Environment.GetEnvironmentVariable("DREEPY_HELPER_DATA");
            if (!string.IsNullOrEmpty(env)) return env;
            if (portable) return Path.Combine(Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location), "DreepyData");
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Dreepy");
        }
    }
}
