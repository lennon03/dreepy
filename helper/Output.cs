// Bit-perfect playback and Direct to DAC (Windows): runs dreepy-output.exe (helper\bitperfect, which holds Hummingbird's output code) and passes
// the page's commands and song files to it. The protocol to the page is in shared\output.ts; server\output.ts is the Linux twin.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace Dreepy
{
    static class Output
    {
        public const long SongMax = 1024L * 1024 * 1024;
        static readonly Regex Id = new Regex("^[A-Za-z0-9_-]{1,64}$");
        static readonly object Gate = new object();
        static readonly AutoResetEvent Listed = new AutoResetEvent(false);

        static string dir, settings, device, problem;
        static Process child;
        static string status = "null", devices = "[]";
        static string owner; // the page that loaded the song
        static string livePage; // the page whose live sound is taken (Direct to DAC)
        public const int LiveMax = 65536;
        static int count;
        static string raw; // the program's last status, without what is added for the page
        static volatile Sound sound; // live sound: the device's volume and what was decided about it
        static Action<string> publish = m => { };

        public static void Start(string dataDir, Action<string> send)
        {
            publish = send;
            dir = Path.Combine(dataDir, "output");
            settings = Path.Combine(dataDir, "output.json");
            try
            {
                Directory.CreateDirectory(dir);
                RemoveSongs();
                if (File.Exists(settings)) device = Json.Get(Json.Obj(Json.Parse(File.ReadAllText(settings))), "device") as string;
            }
            catch (Exception) { /* no device chosen */ }
        }

        public static void Stop()
        {
            lock (Gate)
            {
                if (child == null) return;
                try { child.StandardInput.Close(); if (!child.WaitForExit(2000)) child.Kill(); }
                catch (Exception) { }
                child = null;
            }
        }

        public static string InfoJson()
        {
            bool asked;
            lock (Gate)
            {
                asked = Running();
                if (asked)
                {
                    Listed.Reset();
                    Tell("{\"cmd\":\"devices\"}");
                }
            }
            if (asked) Listed.WaitOne(5000); // another request may have taken the answer: the last list serves then
            var chosen = device == null ? "null" : Json.Q(device);
            if (!asked || child == null)
                return "{\"supported\":false,\"problem\":" + Json.Q(problem ?? "The output program could not start.") + ",\"devices\":[],\"device\":" + chosen + ",\"status\":null}";
            return "{\"supported\":true,\"live\":true,\"liveVolume\":true,\"problem\":null,\"devices\":" + devices + ",\"device\":" + chosen + ",\"status\":" + status + "}";
        }

        /// <summary>A command from the page. Null when done, else why not.</summary>
        public static string Command(string body)
        {
            Dictionary<string, object> d = null;
            try { d = Json.Obj(Json.Parse(body)); } catch (Exception) { }
            var cmd = d == null ? null : Json.Get(d, "cmd") as string;
            if (cmd == "device")
            {
                var value = Json.Get(d, "value");
                if (value != null && !(value is string && ((string)value).Length <= 512)) return "device must be a name or null";
                lock (Gate)
                {
                    device = value as string;
                    try { File.WriteAllText(settings, "{\"device\":" + (device == null ? "null" : Json.Q(device)) + "}"); }
                    catch (Exception) { return "the choice could not be saved"; }
                    livePage = null;
                    if (child != null) Tell("{\"cmd\":\"stop\"}"); // the next song opens the new one
                }
                return null;
            }
            if (cmd != "play" && cmd != "pause" && cmd != "seek" && cmd != "stop") return "unknown command";
            double to = 0;
            if (cmd == "seek")
            {
                var m = Regex.Match(body, "\"value\"\\s*:\\s*(-?\\d+(\\.\\d+)?([eE][+-]?\\d+)?)");
                if (!m.Success || !double.TryParse(m.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out to) || double.IsInfinity(to)) return "seek needs a number of seconds";
            }
            lock (Gate)
            {
                if (child == null) return cmd == "stop" || cmd == "pause" ? null : "nothing is loaded";
                Tell(cmd == "seek" ? "{\"cmd\":\"seek\",\"to\":" + to.ToString("R", CultureInfo.InvariantCulture) + "}" : "{\"cmd\":\"" + cmd + "\"}");
            }
            return null;
        }

        /// <summary>Takes `length` bytes of `body` as a song file and loads it.</summary>
        public static string Load(Stream body, long length, string query)
        {
            var q = new Dictionary<string, string>();
            foreach (var part in query.Split('&'))
            {
                var at = part.IndexOf('=');
                if (at > 0) q[part.Substring(0, at)] = Uri.UnescapeDataString(part.Substring(at + 1));
            }
            string load, client, from, play;
            q.TryGetValue("load", out load);
            q.TryGetValue("client", out client);
            q.TryGetValue("play", out play);
            double start = 0;
            if (load == null || client == null || !Id.IsMatch(load) || !Id.IsMatch(client)) return "bad request";
            if (q.TryGetValue("start", out from) && !double.TryParse(from, NumberStyles.Float, CultureInfo.InvariantCulture, out start)) return "bad request";
            if (!(start >= 0) || double.IsInfinity(start)) start = 0;
            if (length <= 0 || length > SongMax) return "the song is too large";

            var old = Directory.GetFiles(dir, "song-*");
            var path = Path.Combine(dir, "song-" + Interlocked.Increment(ref count));
            using (var file = File.Create(path))
            {
                var buffer = new byte[1 << 16];
                for (long got = 0; got < length;)
                {
                    var n = body.Read(buffer, 0, (int)Math.Min(buffer.Length, length - got));
                    if (n <= 0) return "the song did not arrive";
                    file.Write(buffer, 0, n);
                    got += n;
                }
            }
            lock (Gate)
            {
                if (!Running()) return problem;
                owner = client;
                livePage = null;
                Tell("{\"cmd\":\"load\",\"load\":" + Json.Q(load) + ",\"path\":" + Json.Q(path) + ",\"start\":" + start.ToString("R", CultureInfo.InvariantCulture) +
                     ",\"play\":" + (play == "1" ? "true" : "false") + ",\"device\":" + (device == null ? "null" : Json.Q(device)) + "}");
            }
            foreach (var f in old) try { File.Delete(f); } catch (Exception) { } // an open file is deleted once it is closed
            return null;
        }

        /// <summary>The program's line for live sound (32-bit float, stereo, interleaved: shared\output.ts), or null when it is refused.</summary>
        internal static string PcmLine(byte[] data)
        {
            if (data.Length == 0 || data.Length > LiveMax || data.Length % 8 != 0) return null;
            return "{\"cmd\":\"pcm\",\"d\":\"" + Convert.ToBase64String(data) + "\"}";
        }

        /// <summary>The program's line for a live command of a page, or null when it is refused. `open`: it takes the device.</summary>
        internal static string LiveLine(string client, string message, string deviceId, out bool open)
        {
            open = false;
            Dictionary<string, object> d = null;
            try { d = Json.Obj(Json.Parse(message)); } catch (Exception) { }
            if (d == null || Json.Get(d, "type") as string != "live" || !Id.IsMatch(client)) return null;
            var cmd = Json.Get(d, "cmd") as string;
            if (cmd == "play") return "{\"cmd\":\"liveplay\"}";
            if (cmd == "idle") return "{\"cmd\":\"liveidle\",\"drain\":" + (Json.Get(d, "drain") is bool && (bool)Json.Get(d, "drain") ? "true" : "false") + "}";
            if (cmd == "flush") return "{\"cmd\":\"liveflush\"}";
            if (cmd == "close") return "{\"cmd\":\"stop\"}";
            if (cmd != "open") return null;
            var id = Json.Get(d, "id") as string;
            var m = Regex.Match(message, "\"rate\"\\s*:\\s*(\\d{1,6})\\s*[,}]");
            int rate;
            if (id == null || !Id.IsMatch(id) || !m.Success || !int.TryParse(m.Groups[1].Value, out rate) || rate < 8000 || rate > 384000) return null;
            open = true;
            return "{\"cmd\":\"liveopen\",\"load\":" + Json.Q(id) + ",\"rate\":" + rate + ",\"device\":" + (deviceId == null ? "null" : Json.Q(deviceId)) + "}";
        }

        /// <summary>Live sound of this page's socket, taken from the page that opened.</summary>
        public static void LiveSound(string client, byte[] data)
        {
            var line = PcmLine(data);
            if (line != null) lock (Gate) if (client == livePage && child != null) Tell(line);
        }

        /// <summary>A live command of this page's socket. Anything else is ignored.</summary>
        public static void LiveCommand(string client, string message)
        {
            lock (Gate)
            {
                bool open;
                var line = LiveLine(client, message, device, out open);
                if (line == null) return;
                if (open)
                {
                    if (!Running()) return;
                    owner = livePage = client;
                }
                else if (client != livePage || child == null) return;
                if (line == "{\"cmd\":\"stop\"}") livePage = null;
                Tell(line);
            }
        }

        /// <summary>The page with this id has no socket left: what it was playing stops.</summary>
        public static void Left(string client)
        {
            lock (Gate)
            {
                if (client == livePage) livePage = null;
                if (client == owner && child != null) Tell("{\"cmd\":\"stop\"}");
            }
        }

        static void RemoveSongs()
        {
            foreach (var f in Directory.GetFiles(dir, "song-*")) try { File.Delete(f); } catch (Exception) { }
        }

        // ---------- who applies the system volume (the table of shared\direct.ts, which has its tests) ----------

        /// <summary>The gain when the volume or the device's own control cannot be asked: quiet, as nothing says how loud it would be.</summary>
        internal const double UnknownDb = -40;

        /// <summary>One opening of the device. Hardware: QueryHardwareSupport's mask (1 volume, 2 mute), -1 when it cannot be asked.</summary>
        internal sealed class Sound
        {
            public string Endpoint;
            public int Open, Hardware;
            public bool Quiet, Mute;
            public double Db;
            public Volume Last; // the last reading that worked, null: none

            public Sound(string endpoint, int open, int hardware, Volume v)
            {
                Endpoint = endpoint;
                Open = open;
                Hardware = hardware;
                Last = Readable(v) ? v : null;
                Quiet = Last == null || hardware < 0;
                Decide();
            }

            static bool Readable(Volume v) { return v != null && v.Available && !float.IsNaN(v.Db) && !float.IsInfinity(v.Db); }
            bool Has(int bit) { return Hardware >= 0 && (Hardware & bit) != 0; }

            void Decide()
            {
                var below = Last == null ? 0 : Math.Min(0, (double)Last.Db - Last.MaxDb);
                Db = Quiet ? Math.Min(UnknownDb, below) : Has(1) ? 0 : below;
                Mute = Last != null && ((Last.Muted && !Has(2)) || (Last.Scalar <= 0 && !Has(1)));
            }

            /// <summary>A later reading. One that fails changes nothing. True when the gain changed.</summary>
            public bool Next(Volume v)
            {
                if (!Readable(v)) return false;
                var db = Db;
                var mute = Mute;
                Last = v;
                Decide();
                return Db != db || Mute != mute;
            }

            public string Command()
            {
                return "{\"cmd\":\"livegain\",\"open\":" + Open + ",\"db\":" + Db.ToString("R", CultureInfo.InvariantCulture) + ",\"mute\":" + (Mute ? "true" : "false") + "}";
            }

            public string Json()
            {
                return "{\"by\":\"" + (Has(1) ? "dac" : "dreepy") + "\",\"quiet\":" + (Quiet ? "true" : "false") + ",\"system\":" + (Last == null ? "null" : Last.Json()) + "}";
            }
        }

        /// <summary>The device Direct to DAC has, whose volume is the system volume meanwhile; null: the default one.</summary>
        public static string Endpoint { get { var s = sound; return s == null ? null : s.Endpoint; } }

        static void SayStatus() // under Gate
        {
            status = sound == null ? raw : raw.Substring(0, raw.LastIndexOf('}')) + ",\"volume\":" + sound.Json() + "}";
            publish("{\"type\":\"output\",\"status\":" + status + "}");
        }

        static void Heard(Dictionary<string, object> m, string line)
        {
            var live = Json.Get(m, "live") is bool && (bool)Json.Get(m, "live");
            Sound opened = null;
            var endpoint = Json.Get(m, "endpoint") as string;
            double open;
            if (live && Json.Get(m, "gainWanted") is bool && (bool)Json.Get(m, "gainWanted") && Json.Num(Json.Get(m, "open"), out open))
                // the endpoint that was really opened; without its id nothing can be asked
                opened = new Sound(endpoint, (int)open, endpoint == null ? -1 : Audio.Hardware(endpoint), endpoint == null ? Volume.None : Audio.Read(endpoint));
            lock (Gate)
            {
                if (!live) sound = null;
                else if (opened != null)
                {
                    sound = opened;
                    if (child != null) Tell(sound.Command());
                }
                raw = line;
                SayStatus();
            }
        }

        /// <summary>Called often: a change of the device's volume reaches the live sound and the page.</summary>
        public static void VolumeTick()
        {
            var s = sound;
            if (s == null || s.Endpoint == null) return;
            var v = Audio.Read(s.Endpoint);
            lock (Gate)
            {
                if (s != sound || child == null) return;
                var was = s.Json();
                if (s.Next(v)) Tell(s.Command());
                if (s.Json() != was) SayStatus();
            }
        }

        // ---------- the program ----------

        /// <summary>Given by DREEPY_OUTPUT_BIN, or built into this exe and copied to the data folder.</summary>
        static string Binary()
        {
            var env = Environment.GetEnvironmentVariable("DREEPY_OUTPUT_BIN");
            if (!string.IsNullOrEmpty(env)) return env;
            using (var built = Assembly.GetExecutingAssembly().GetManifestResourceStream("dreepy-output.exe"))
            {
                if (built == null) return null;
                var bytes = new byte[built.Length];
                for (var got = 0; got < bytes.Length;)
                {
                    var n = built.Read(bytes, got, bytes.Length - got);
                    if (n <= 0) return null;
                    got += n;
                }
                var path = Path.Combine(dir, "dreepy-output.exe");
                if (!Same(path, bytes)) File.WriteAllBytes(path, bytes);
                return path;
            }
        }

        static bool Same(string path, byte[] bytes)
        {
            if (!File.Exists(path) || new FileInfo(path).Length != bytes.Length) return false;
            var there = File.ReadAllBytes(path);
            for (var i = 0; i < bytes.Length; i++) if (there[i] != bytes[i]) return false;
            return true;
        }

        static bool Running() // under Gate
        {
            if (child != null) return true;
            try
            {
                var exe = Binary();
                if (exe == null) { problem = "This helper was built without bit-perfect playback."; return false; }
                var p = new Process
                {
                    StartInfo = new ProcessStartInfo(exe)
                    {
                        UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true,
                        StandardOutputEncoding = new UTF8Encoding(false), WorkingDirectory = dir,
                    },
                };
                p.Start();
                problem = null;
                child = p;
                new Thread(() => Listen(p)) { IsBackground = true }.Start();
                return true;
            }
            catch (Exception e) { problem = "The output program could not start: " + e.Message; return false; }
        }

        static void Tell(string command) // under Gate
        {
            try
            {
                var bytes = new UTF8Encoding(false).GetBytes(command + "\n"); // not the console's code page: paths have names in them
                child.StandardInput.BaseStream.Write(bytes, 0, bytes.Length);
                child.StandardInput.BaseStream.Flush();
            }
            catch (Exception) { /* it is gone: Listen sees it */ }
        }

        static void Listen(Process p)
        {
            try
            {
                string line;
                while ((line = p.StandardOutput.ReadLine()) != null)
                {
                    var m = Json.Obj(Json.Parse(line));
                    var type = Json.Get(m, "type") as string;
                    if (type == "status") Heard(m, line);
                    else if (type == "devices")
                    {
                        var from = line.IndexOf("\"devices\":[", StringComparison.Ordinal);
                        if (from >= 0) devices = line.Substring(from + 10, line.LastIndexOf(']') - from - 9);
                        Listed.Set();
                    }
                    else if (type == "unsupported") problem = Json.Get(m, "message") as string;
                }
            }
            catch (Exception) { }
            lock (Gate)
            {
                if (child != p) return;
                child = null;
                sound = null;
            }
            Listed.Set();
            // a song that was loaded is over
            if (status == "null" || status.Contains("\"state\":\"idle\"")) return;
            var load = Regex.Match(status, "\"load\":\"([A-Za-z0-9_-]+)\"");
            status = "{\"type\":\"status\",\"load\":" + (load.Success ? "\"" + load.Groups[1].Value + "\"" : "null") +
                     ",\"state\":\"failed\",\"position\":0,\"duration\":0,\"device\":null,\"source\":null,\"output\":null,\"bitPerfect\":null,\"reason\":null," +
                     "\"error\":{\"code\":\"device-lost\",\"message\":\"The output program stopped.\"}}";
            publish("{\"type\":\"output\",\"status\":" + status + "}");
        }

        /// <summary>The program must not get the helper's sockets: it would keep the port or a page's connection open.</summary>
        public static void NoInherit(IntPtr handle) { SetHandleInformation(handle, 1, 0); }

        [DllImport("kernel32.dll")] static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
    }
}
