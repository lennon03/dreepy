// Dreepy Helper: the volume helper as a tiny Windows tray program (the same localhost protocol as server/volume-helper.ts, plus
// status and start-with-Windows). Built by `bun run build:helper` with the C# compiler that ships with Windows (so: C# 5, no packages).
//   DreepyHelper.exe               installs itself to %LOCALAPPDATA%\Dreepy (asks first), then runs there
//   DreepyHelper.exe --portable    runs from where it is and writes nothing to the registry
//   dreepy-helper:start            the address the extension and the web version open to start it
//   --capture-test, --feedback-test, --self-test: see Diagnostics.cs and SelfTest.cs
//   --flat-after <pid>             started by the helper itself while global mode is on, see FlatGuard
// Global mode (Dreepy's gain and EQ on all system sound, through Equalizer APO) lives in Global.cs, Capture.cs, LiveTracker.cs and EqualizerApo.cs.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Dreepy Helper")]
[assembly: AssemblyProduct("Dreepy Helper")]
[assembly: AssemblyVersion("1.2.0.0")]

namespace Dreepy
{
    static class Program
    {
        public const string Version = "1.2.0";
        const string Pwa = "https://dreepy-inky.vercel.app";                 // shared/helper.ts HELPER_PWA_ORIGINS
        const string Extension = "chrome-extension://depnoddbcanhpfncccgaineijccpedlg"; // shared/extension.ts EXTENSION_ID
        const string Protocol = "dreepy-helper";
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string RunName = "DreepyVolumeHelper"; // the value `Dreepy --volume-helper --install-startup` uses: one helper at login
        const string ClassKey = @"Software\Classes\" + Protocol;
        const string QuitEvent = @"Local\DreepyHelperQuit";

        static readonly List<string> Origins = new List<string> { Pwa, Extension };
        static bool portable;
        static int port = 4478;
        public static int Port { get { return port; } }

        static string InstalledPath
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Dreepy", "DreepyHelper.exe"); }
        }

        [STAThread]
        static void Main(string[] args)
        {
            // Started from a link: whatever else the address carries is ignored.
            foreach (var a in args) if (a.StartsWith(Protocol + ":", StringComparison.OrdinalIgnoreCase)) { args = new string[0]; break; }
            for (var i = 0; i < args.Length; i++)
            {
                var a = args[i];
                if (a == "--portable") portable = true;
                if (a == "--self-test" || a == "--capture-test" || a == "--feedback-test")
                {
                    Cli.Attach();
                    int code;
                    if (a == "--self-test") code = i + 1 < args.Length ? SelfTest.Run(args[i + 1]) : Usage();
                    else if (a == "--capture-test") { int sec; code = Diagnostics.CaptureTest(i + 1 < args.Length && int.TryParse(args[i + 1], out sec) && sec > 0 ? sec : 10); }
                    else code = Diagnostics.FeedbackTest(EqualizerApo.Find(), Global.DataDir(portable || args.Length > 1 && Array.IndexOf(args, "--portable") >= 0));
                    Environment.Exit(code);
                }
                if (a.StartsWith("--allow-origin=")) Origins.Add(a.Substring("--allow-origin=".Length));
            }
            foreach (var o in (Environment.GetEnvironmentVariable("DREEPY_HELPER_ORIGINS") ?? "").Split(','))
                if (o.Trim().Length > 0) Origins.Add(o.Trim());
            int p;
            if (int.TryParse(Environment.GetEnvironmentVariable("SEV_HELPER_PORT"), out p) && p > 0) port = p;
            if (args.Length == 2 && args[0] == FlatGuard.Arg)
            {
                try { if (int.TryParse(args[1], out p)) FlatGuard.WaitThenFlat(p, MutexName, EqualizerApo.Find()); }
                catch (Exception) { /* no window to say it in */ }
                return;
            }

            Application.EnableVisualStyles();
            if (!portable && !string.Equals(Application.ExecutablePath, InstalledPath, StringComparison.OrdinalIgnoreCase)) { Install(); return; }

            bool first;
            using (var mutex = new Mutex(true, MutexName, out first))
            {
                if (!first) return; // already running
                Run();
            }
        }

        static string MutexName { get { return @"Local\DreepyHelper" + port; } } // one helper per port

        static int Usage() { Console.WriteLine("usage: DreepyHelper.exe --self-test <vectors.json>"); return 2; }

        static void Install()
        {
            var target = InstalledPath;
            var update = File.Exists(target);
            var answer = DialogResult.None;
            if (!update)
            {
                answer = MessageBox.Show("Install Dreepy Helper for this user?\n\nStart it with Windows too?\n\nYes: install and start with Windows\nNo: install only\nCancel: do nothing",
                    "Dreepy Helper", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                if (answer == DialogResult.Cancel) return;
            }
            try
            {
                EventWaitHandle quit;
                if (EventWaitHandle.TryOpenExisting(QuitEvent, out quit)) { quit.Set(); quit.Dispose(); Thread.Sleep(1500); }
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                File.Copy(Application.ExecutablePath, target, true);
                using (var k = Registry.CurrentUser.CreateSubKey(ClassKey))
                {
                    k.SetValue("", "URL:Dreepy Helper");
                    k.SetValue("URL Protocol", "");
                    using (var c = k.CreateSubKey(@"shell\open\command")) c.SetValue("", "\"" + target + "\" \"%1\"");
                }
                if (answer == DialogResult.Yes) SetAutostart(true, target);
                Process.Start(target);
            }
            catch (Exception e) { MessageBox.Show("Could not install: " + e.Message, "Dreepy Helper", MessageBoxButtons.OK, MessageBoxIcon.Error); }
        }

        static bool Autostart()
        {
            using (var k = Registry.CurrentUser.OpenSubKey(RunKey))
            {
                var v = k == null ? null : k.GetValue(RunName) as string;
                return v != null && v.IndexOf(Application.ExecutablePath, StringComparison.OrdinalIgnoreCase) >= 0;
            }
        }

        static void SetAutostart(bool on, string exe)
        {
            using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (on) k.SetValue(RunName, "\"" + exe + "\"");
                else k.DeleteValue(RunName, false);
            }
        }

        static void Uninstall()
        {
            if (MessageBox.Show("Remove Dreepy Helper from this computer?", "Dreepy Helper", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            Output.Stop();
            Global.I.Uninstall(); // flat, and Dreepy's line and file out of Equalizer APO
            FlatGuard.Stop(); // it runs from the exe that is deleted below
            SetAutostart(false, null);
            Registry.CurrentUser.DeleteSubKeyTree(ClassKey, false);
            // a running program cannot delete itself: a short-lived command does it once this one has closed
            Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del \"" + Application.ExecutablePath + "\"") { CreateNoWindow = true, UseShellExecute = false });
            Application.Exit();
        }

        static void Run()
        {
            var listener = new TcpListener(IPAddress.Loopback, port);
            try { listener.Start(); }
            catch (SocketException)
            {
                MessageBox.Show("Port " + port + " is in use, probably by another volume helper. Close it and start this one again.", "Dreepy Helper");
                return;
            }
            Global.I = new Global(Global.DataDir(portable), EqualizerApo.Find());
            Global.I.Start();
            Output.Start(Global.DataDir(portable), SayOutput);
            Output.NoInherit(listener.Server.Handle);
            new Thread(() => { while (true) { var c = listener.AcceptTcpClient(); Output.NoInherit(c.Client.Handle); new Thread(() => Serve(c)) { IsBackground = true }.Start(); } }) { IsBackground = true }.Start();
            new Thread(Watch) { IsBackground = true }.Start();

            var menu = new ContextMenuStrip();
            var state = new ToolStripMenuItem("Volume helper") { Enabled = false };
            var auto = new ToolStripMenuItem("Start with Windows") { Enabled = !portable };
            auto.Click += (s, e) => SetAutostart(!Autostart(), Application.ExecutablePath);
            var globalState = new ToolStripMenuItem("") { Enabled = false, Visible = false };
            var global = new ToolStripMenuItem("All system sound");
            global.Click += (s, e) =>
            {
                if (!Global.I.Supported) { MessageBox.Show(Global.I.Problem(), "Dreepy Helper"); return; }
                Global.I.Set(!Global.I.Enabled, null, null);
                var problem = Global.I.Problem();
                if (problem != null && !Global.I.Enabled) MessageBox.Show(problem, "Dreepy Helper");
            };
            menu.Items.Add(state);
            menu.Items.Add(globalState);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(global);
            menu.Items.Add(auto);
            menu.Items.Add("Open Dreepy", null, (s, e) => Process.Start(Pwa + "/#extension"));
            if (!portable) menu.Items.Add("Uninstall", null, (s, e) => Uninstall());
            menu.Items.Add("Quit", null, (s, e) => Application.Exit());
            menu.Opening += (s, e) =>
            {
                state.Text = volume.Describe();
                auto.Checked = Autostart();
                var line = Global.I.Describe();
                globalState.Text = line ?? "";
                globalState.Visible = line != null;
                global.Checked = Global.I.Enabled;
                global.Text = Global.I.Supported ? "All system sound" : "All system sound (Equalizer APO not found)";
            };

            using (var tray = new NotifyIcon { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath), Text = "Dreepy Helper", ContextMenuStrip = menu, Visible = true })
            using (var quit = new EventWaitHandle(false, EventResetMode.AutoReset, QuitEvent))
            {
                var timer = new System.Windows.Forms.Timer { Interval = 300 };
                timer.Tick += (s, e) => { if (quit.WaitOne(0)) Application.Exit(); };
                timer.Start();
                // flat at the end of the session, on an error and on the way out (Dreepy's EQ file never keeps a gain behind)
                SystemEvents.SessionEnding += (s, e) => Global.I.Pause(TimeSpan.FromSeconds(30)); // it can still be cancelled
                SystemEvents.SessionEnded += (s, e) => Global.I.Shutdown();
                AppDomain.CurrentDomain.UnhandledException += (s, e) => Global.I.Shutdown();
                Application.ThreadException += (s, e) => { Global.I.FlatNow(); MessageBox.Show(e.Exception.Message, "Dreepy Helper"); };
                AppDomain.CurrentDomain.ProcessExit += (s, e) => Global.I.Shutdown();
                Application.Run();
                tray.Visible = false;
                Output.Stop();
                Global.I.Shutdown();
                FlatGuard.Stop(); // a normal quit: flat already, and an update must be able to replace the exe
            }
        }

        // ---------- The volume, and who listens to it ----------
        static volatile Volume volume = Volume.None;
        /// <summary>The system volume in dB (0 when it cannot be read), for the level of global mode.</summary>
        internal static double VolumeDb { get { var v = volume; return v.Available ? v.Db : 0; } }
        static readonly List<NetworkStream> Sockets = new List<NetworkStream>();
        /// <summary>The sockets of pages that play through the helper (bit-perfect), with the page's id.</summary>
        static readonly Dictionary<NetworkStream, string> OutputSockets = new Dictionary<NetworkStream, string>();

        static void SayOutput(string message)
        {
            var bytes = Encoding.UTF8.GetBytes(message);
            lock (OutputSockets)
                foreach (var s in new List<NetworkStream>(OutputSockets.Keys))
                    if (!Send(s, 1, bytes)) s.Close(); // its own thread notices and removes it
        }

        static void Watch()
        {
            var lastGlobal = "";
            var lastGlobalAt = DateTime.MinValue;
            while (true)
            {
                var gm = Global.I.Message(); // the status of global mode, at most twice a second and only when it changed
                if (gm != lastGlobal && DateTime.UtcNow - lastGlobalAt >= TimeSpan.FromMilliseconds(500))
                {
                    lastGlobal = gm;
                    lastGlobalAt = DateTime.UtcNow;
                    lock (Sockets)
                        for (var i = Sockets.Count - 1; i >= 0; i--)
                            if (!Send(Sockets[i], 1, Encoding.UTF8.GetBytes(gm))) { Sockets[i].Close(); Sockets.RemoveAt(i); }
                }
                var v = Audio.Read();
                if (!v.Equals(volume))
                {
                    volume = v;
                    lock (Sockets)
                        for (var i = Sockets.Count - 1; i >= 0; i--)
                            if (!Send(Sockets[i], 1, Encoding.UTF8.GetBytes(v.Message()))) { Sockets[i].Close(); Sockets.RemoveAt(i); }
                }
                Output.VolumeTick();
                Thread.Sleep(100);
            }
        }

        static bool Send(NetworkStream s, int opcode, byte[] data)
        {
            try
            {
                var frame = new List<byte> { (byte)(0x80 | opcode) };
                if (data.Length < 126) frame.Add((byte)data.Length);
                else { frame.Add(126); frame.Add((byte)(data.Length >> 8)); frame.Add((byte)data.Length); }
                frame.AddRange(data);
                lock (s) s.Write(frame.ToArray(), 0, frame.Count);
                return true;
            }
            catch (Exception) { return false; }
        }

        // ---------- HTTP and WebSocket, localhost only ----------
        static void Serve(TcpClient client)
        {
            try
            {
                using (client)
                {
                    var s = client.GetStream();
                    s.ReadTimeout = s.WriteTimeout = 3000;
                    var head = new StringBuilder();
                    while (!head.ToString().EndsWith("\r\n\r\n"))
                    {
                        var b = s.ReadByte();
                        if (b < 0 || head.Length > 8192) return;
                        head.Append((char)b);
                    }
                    var lines = head.ToString().Split(new[] { "\r\n" }, StringSplitOptions.RemoveEmptyEntries);
                    var first = lines[0].Split(' ');
                    var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    for (var i = 1; i < lines.Length; i++)
                    {
                        var at = lines[i].IndexOf(':');
                        if (at > 0) headers[lines[i].Substring(0, at)] = lines[i].Substring(at + 1).Trim();
                    }
                    string host, origin;
                    headers.TryGetValue("host", out host);
                    headers.TryGetValue("origin", out origin);
                    // Host must be us (DNS rebinding); Origin must be listed (other websites stay out).
                    if (first.Length < 2 || (host != "127.0.0.1:" + port && host != "localhost:" + port) || origin == null || !Origins.Contains(origin))
                    { Reply(s, 403, null, "{\"error\":\"forbidden\"}"); return; }
                    var method = first[0];
                    var path = first[1];

                    if (method == "OPTIONS") { Reply(s, 204, origin, ""); return; }
                    if (method == "GET" && path == "/ws") { Socket(s, headers, origin, null); return; }
                    if (method == "GET" && path.StartsWith("/ws/output?client=", StringComparison.Ordinal)) { Socket(s, headers, origin, path.Substring("/ws/output?client=".Length)); return; }
                    if (method == "GET" && path == "/api/output") { Reply(s, 200, origin, Output.InfoJson()); return; }
                    if (method == "GET" && path == "/api/global") { Reply(s, 200, origin, Global.I.StatusJson()); return; }
                    if (method == "GET" && path == "/api/global/output") { Reply(s, 200, origin, Global.I.OutputJson()); return; }
                    if (method == "GET" && path == "/api/status") { Reply(s, 200, origin, "{\"version\":\"" + Version + "\",\"autostart\":" + (Autostart() ? "true" : "false") + "}"); return; }
                    if (method != "PUT") { Reply(s, 404, origin, "{\"error\":\"not found\"}"); return; }

                    string length;
                    int n;
                    if (path.StartsWith("/api/output/song?", StringComparison.Ordinal))
                    {
                        long size;
                        if (!headers.TryGetValue("content-length", out length) || !long.TryParse(length, out size)) { Reply(s, 400, origin, "{\"error\":\"bad body\"}"); return; }
                        var why = Output.Load(s, size, path.Substring("/api/output/song?".Length));
                        if (why != null) Reply(s, 400, origin, "{\"error\":" + Json.Q(why) + "}");
                        else Reply(s, 200, origin, "{}");
                        return;
                    }
                    if (!headers.TryGetValue("content-length", out length) || !int.TryParse(length, out n) || n < 1 || n > (path == "/api/global/convolution" ? 18 * 1024 * 1024 : path == "/api/global/table" ? 64 * 1024 : 1024)) { Reply(s, 400, origin, "{\"error\":\"bad body\"}"); return; }
                    var bytes = new byte[n];
                    for (var got = 0; got < n;)
                    {
                        var r = s.Read(bytes, got, n - got);
                        if (r <= 0) return;
                        got += r;
                    }
                    var body = Encoding.UTF8.GetString(bytes);

                    if (path == "/api/output")
                    {
                        var why = Output.Command(body);
                        if (why != null) Reply(s, 400, origin, "{\"error\":" + Json.Q(why) + "}");
                        else Reply(s, 200, origin, "{}");
                    }
                    else if (path == "/api/autostart")
                    {
                        var m = Regex.Match(body, "\"enabled\"\\s*:\\s*(true|false)");
                        if (!m.Success || portable) { Reply(s, portable ? 409 : 400, origin, "{\"error\":\"cannot set\"}"); return; }
                        SetAutostart(m.Groups[1].Value == "true", Application.ExecutablePath);
                        Reply(s, 200, origin, "{}");
                    }
                    else if (path == "/api/global")
                    {
                        object parsed = null;
                        try { parsed = Json.Parse(body); } catch (Exception) { }
                        var d = Json.Obj(parsed);
                        bool?[] flags = new bool?[3];
                        var bad = d == null;
                        var keys = new[] { "enabled", "loudness", "eq" };
                        for (var i = 0; i < 3 && !bad; i++)
                        {
                            var v = Json.Get(d, keys[i]);
                            if (v is bool) flags[i] = (bool)v; else if (v != null) bad = true;
                        }
                        if (bad) { Reply(s, 400, origin, "{\"error\":\"enabled, loudness and eq must be true or false\"}"); return; }
                        object hold = Json.Get(d, "convolutionHold");
                        if (hold is bool) Global.I.HoldConvolution((bool)hold);
                        if (d.ContainsKey("convolution") && !Global.I.SetConvolution(d["convolution"])) { Reply(s, 400, origin, "{\"error\":\"bad convolution\"}"); return; }
                        if (flags[0] != null || flags[1] != null || flags[2] != null) Global.I.Set(flags[0], flags[1], flags[2]);
                        Reply(s, 200, origin, Global.I.StatusJson());
                    }
                    else if (path == "/api/global/table")
                    {
                        object parsed = null;
                        try { parsed = Json.Parse(body); } catch (Exception) { }
                        var error = parsed == null ? "not JSON" : Global.I.SetTable(parsed);
                        if (error != null) Reply(s, 400, origin, "{\"error\":" + Json.Q(error) + "}");
                        else Reply(s, 200, origin, Global.I.StatusJson());
                    }
                    else if (path == "/api/global/convolution")
                    {
                        object parsed = null;
                        try { parsed = Json.Parse(body); } catch (Exception) { }
                        var error = parsed == null ? "not JSON" : Global.I.StoreIr(parsed);
                        if (error != null) Reply(s, 400, origin, "{\"error\":" + Json.Q(error) + "}");
                        else Reply(s, 200, origin, Global.I.StatusJson());
                    }
                    else if (path == "/api/system-volume")
                    {
                        // the only way the volume is ever set: the web version's Gain and preview sliders
                        var scalar = Number(body, "scalar");
                        var db = Number(body, "db");
                        if (scalar == null && db == null) { Reply(s, 400, origin, "{\"error\":\"db or scalar must be a number\"}"); return; }
                        if (scalar != null ? Audio.SetScalar(scalar.Value) : Audio.SetDb(db.Value)) Reply(s, 200, origin, Audio.Read().Json());
                        else Reply(s, 409, origin, "{\"error\":\"the system volume cannot be set\"}");
                    }
                    else Reply(s, 404, origin, "{\"error\":\"not found\"}");
                }
            }
            catch (Exception) { /* a broken request ends its own connection */ }
        }

        static float? Number(string json, string key)
        {
            var m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*(-?\\d+(\\.\\d+)?([eE][+-]?\\d+)?)");
            float v;
            if (m.Success && float.TryParse(m.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out v) && !float.IsInfinity(v)) return v;
            return null;
        }

        static void Reply(NetworkStream s, int status, string origin, string json)
        {
            var body = Encoding.UTF8.GetBytes(json);
            var head = "HTTP/1.1 " + status + " OK\r\nContent-Type: application/json\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\nVary: Origin\r\n";
            if (origin != null)
                head += "Access-Control-Allow-Origin: " + origin + "\r\nAccess-Control-Allow-Private-Network: true\r\nAccess-Control-Allow-Methods: PUT, OPTIONS\r\n" +
                        "Access-Control-Allow-Headers: content-type\r\nAccess-Control-Max-Age: 600\r\n";
            var h = Encoding.ASCII.GetBytes(head + "\r\n");
            s.Write(h, 0, h.Length);
            s.Write(body, 0, body.Length);
        }

        static void Socket(NetworkStream s, Dictionary<string, string> headers, string origin, string client)
        {
            string key;
            if (!headers.TryGetValue("sec-websocket-key", out key)) { Reply(s, 400, origin, "{\"error\":\"websocket upgrade required\"}"); return; }
            string accept;
            using (var sha = SHA1.Create()) accept = Convert.ToBase64String(sha.ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
            var h = Encoding.ASCII.GetBytes("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
            s.Write(h, 0, h.Length);
            s.ReadTimeout = Timeout.Infinite;
            if (client != null) lock (OutputSockets) OutputSockets[s] = client;
            else lock (Sockets) { Send(s, 1, Encoding.UTF8.GetBytes(volume.Message())); Send(s, 1, Encoding.UTF8.GetBytes(Global.I.Message())); Sockets.Add(s); }
            try
            {
                while (true) // pings and close; a page that plays through the helper also sends live commands and sound
                {
                    var b0 = s.ReadByte();
                    var b1 = s.ReadByte();
                    if (b0 < 0 || b1 < 0) break;
                    var len = b1 & 0x7f;
                    var op = b0 & 0x0f;
                    var live = client != null && (op == 1 || op == 2);
                    if (len == 126 && live)
                    {
                        var hi = s.ReadByte();
                        var lo = s.ReadByte();
                        if (hi < 0 || lo < 0) break;
                        len = (hi << 8) | lo;
                    }
                    // control frames are short; a live message is whole, masked and at most 64 KB; nothing else is expected
                    else if (len > 125) break;
                    if (live && ((b0 & 0x80) == 0 || (b1 & 0x80) == 0 || len > Output.LiveMax)) break;
                    var rest = new byte[((b1 & 0x80) != 0 ? 4 : 0) + len];
                    for (var got = 0; got < rest.Length;)
                    {
                        var r = s.Read(rest, got, rest.Length - got);
                        if (r <= 0) return;
                        got += r;
                    }
                    if (op == 8) break;
                    if (op != 9 && !live) continue;
                    var data = new byte[len];
                    for (var i = 0; i < len; i++) data[i] = (b1 & 0x80) != 0 ? (byte)(rest[4 + i] ^ rest[i % 4]) : rest[i];
                    if (op == 9) Send(s, 10, data);
                    else if (op == 2) Output.LiveSound(client, data);
                    else Output.LiveCommand(client, Encoding.UTF8.GetString(data));
                }
            }
            catch (IOException) { } // cut off
            finally
            {
                if (client == null) lock (Sockets) Sockets.Remove(s);
                else
                {
                    bool last;
                    lock (OutputSockets) { OutputSockets.Remove(s); last = !OutputSockets.ContainsValue(client); }
                    if (last) Output.Left(client);
                }
            }
        }
    }

    // ---------- flat after a kill ----------
    /// <summary>A helper that is killed cannot write flat itself, and its last boost would stay in Equalizer APO. So while global mode
    /// is on, a second process of this exe (`--flat-after &lt;pid&gt;`) waits for the helper to end and then writes flat, unless a new
    /// helper has taken over. A normal quit ends it first.</summary>
    static class FlatGuard
    {
        public const string Arg = "--flat-after";

        /// <summary>The second process: returns once it has nothing left to do.</summary>
        public static void WaitThenFlat(int pid, string mutexName, EqualizerApo apo)
        {
            try
            {
                using (var parent = Process.GetProcessById(pid))
                {
                    var handle = parent.Handle; // opened now: a later process with the same id is not mistaken for the helper
                    parent.WaitForExit();
                }
            }
            catch (ArgumentException) { }         // gone already
            catch (InvalidOperationException) { } // gone already
            catch (Exception) { return; }         // cannot watch it: leave the file alone
            Mutex other;
            if (Mutex.TryOpenExisting(mutexName, out other)) { other.Dispose(); return; } // a new helper, which writes its own
            if (apo != null && apo.Exists && File.Exists(apo.DreepyPath)) apo.WriteFlat();
        }

        static readonly object Gate = new object();
        static IntPtr child;
        static DateTime startedAt = DateTime.MinValue;
        static bool over;

        /// <summary>Starts or ends the second process. One that someone else ended is started again, at most once a minute.</summary>
        public static void Keep(bool wanted)
        {
            lock (Gate)
            {
                if (over) return;
                if (!wanted) { End(); startedAt = DateTime.MinValue; return; }
                if (child != IntPtr.Zero && WaitForSingleObject(child, 0) != 0) return; // it runs
                if (DateTime.UtcNow - startedAt < TimeSpan.FromMinutes(1)) return;
                End();
                startedAt = DateTime.UtcNow;
                var exe = Application.ExecutablePath;
                var startup = new StartupInfo { Size = Marshal.SizeOf(typeof(StartupInfo)), Flags = 0x80 }; // no busy cursor
                ProcessInformation made;
                // not Process.Start: the second process must not inherit the listening socket, which would keep the port taken
                if (!CreateProcess(exe, new StringBuilder("\"" + exe + "\" " + Arg + " " + Process.GetCurrentProcess().Id), IntPtr.Zero, IntPtr.Zero,
                                   false, 0, IntPtr.Zero, Environment.SystemDirectory, ref startup, out made)) return;
                CloseHandle(made.Thread);
                child = made.Process;
            }
        }

        /// <summary>For good, when the helper itself is on the way out.</summary>
        public static void Stop()
        {
            lock (Gate) { over = true; End(); }
        }

        static void End()
        {
            if (child == IntPtr.Zero) return;
            TerminateProcess(child, 0);
            WaitForSingleObject(child, 3000); // the exe is free once it is gone
            CloseHandle(child);
            child = IntPtr.Zero;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct StartupInfo
        {
            public int Size;
            public IntPtr Reserved, Desktop, Title;
            public int X, Y, XSize, YSize, XCountChars, YCountChars, FillAttribute, Flags;
            public short ShowWindow, Reserved2Size;
            public IntPtr Reserved2, StdInput, StdOutput, StdError;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct ProcessInformation
        {
            public IntPtr Process, Thread;
            public int ProcessId, ThreadId;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool CreateProcess(string application, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes,
            bool inheritHandles, int flags, IntPtr environment, string directory, ref StartupInfo startup, out ProcessInformation made);
        [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, int exitCode);
        [DllImport("kernel32.dll")] static extern int WaitForSingleObject(IntPtr handle, int milliseconds);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    }

    // ---------- Windows Core Audio ----------
    sealed class Volume
    {
        public bool Available, Muted;
        public float Db, Scalar, MinDb = -60, MaxDb = 0;
        public static readonly Volume None = new Volume { Scalar = 1 };

        static string N(float v, int digits) { return Math.Round(v, digits).ToString(CultureInfo.InvariantCulture); }
        static string B(bool b) { return b ? "true" : "false"; }
        public string Json()
        {
            return "{\"available\":" + B(Available) + ",\"db\":" + N(Db, 2) + ",\"scalar\":" + N(Scalar, 3) + ",\"muted\":" + B(Muted) +
                   ",\"minDb\":" + N(MinDb, 2) + ",\"maxDb\":" + N(MaxDb, 2) + "}";
        }
        public string Message() { return "{\"type\":\"windowsVolume\",\"volume\":" + Json() + "}"; }
        public string Describe() { return Available ? "System volume " + Math.Round(Scalar * 100) + "%" + (Muted ? ", muted" : "") : "No system volume"; }
        public override bool Equals(object o) { var v = o as Volume; return v != null && v.Json() == Json(); }
        public override int GetHashCode() { return Json().GetHashCode(); }
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class DeviceEnumerator { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints();
        [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object result);
        [PreserveSig] int OpenPropertyStore(int access, out IntPtr store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }

    // the methods in their vtable order; the unused ones only hold their places
    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume
    {
        int RegisterControlChangeNotify();
        int UnregisterControlChangeNotify();
        int GetChannelCount();
        [PreserveSig] int SetMasterVolumeLevel(float db, IntPtr context);
        [PreserveSig] int SetMasterVolumeLevelScalar(float scalar, IntPtr context);
        [PreserveSig] int GetMasterVolumeLevel(out float db);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float scalar);
        int SetChannelVolumeLevel();
        int SetChannelVolumeLevelScalar();
        int GetChannelVolumeLevel();
        int GetChannelVolumeLevelScalar();
        int SetMute();
        [PreserveSig] int GetMute(out int muted);
        int GetVolumeStepInfo();
        int VolumeStepUp();
        int VolumeStepDown();
        [PreserveSig] int QueryHardwareSupport(out int mask);
        [PreserveSig] int GetVolumeRange(out float min, out float max, out float step);
    }

    static class Audio
    {
        /// <summary>The device with this id; null: the default output, looked up every time, so a switch of device is followed.</summary>
        static T With<T>(string id, Func<IAudioEndpointVolume, T> use, T otherwise)
        {
            object enumerator = null, endpoint = null;
            IMMDevice device = null;
            try
            {
                enumerator = new DeviceEnumerator();
                var list = (IMMDeviceEnumerator)enumerator;
                if ((id == null ? list.GetDefaultAudioEndpoint(0, 1, out device) : list.GetDevice(id, out device)) != 0) return otherwise;
                var iid = typeof(IAudioEndpointVolume).GUID;
                if (device.Activate(ref iid, 23, IntPtr.Zero, out endpoint) != 0) return otherwise;
                return use((IAudioEndpointVolume)endpoint);
            }
            catch (Exception) { return otherwise; }
            finally
            {
                if (endpoint != null) Marshal.ReleaseComObject(endpoint);
                if (device != null) Marshal.ReleaseComObject(device);
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
        }

        /// <summary>The id of the default output device, null when there is none.</summary>
        public static string DefaultId()
        {
            object enumerator = null;
            IMMDevice device = null;
            try
            {
                enumerator = new DeviceEnumerator();
                string id;
                if (((IMMDeviceEnumerator)enumerator).GetDefaultAudioEndpoint(0, 1, out device) != 0) return null;
                return device.GetId(out id) == 0 ? id : null;
            }
            catch (Exception) { return null; }
            finally
            {
                if (device != null) Marshal.ReleaseComObject(device);
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
        }

        public static Volume Read() { return Read(null); }

        public static Volume Read(string id)
        {
            return With(id, e =>
            {
                float db, scalar, min, max, step;
                int muted;
                if (e.GetMasterVolumeLevel(out db) != 0 || e.GetMasterVolumeLevelScalar(out scalar) != 0 || e.GetMute(out muted) != 0) return Volume.None;
                var v = new Volume { Available = true, Db = db, Scalar = scalar, Muted = muted != 0 };
                if (e.GetVolumeRange(out min, out max, out step) == 0) { v.MinDb = min; v.MaxDb = max; }
                return v;
            }, Volume.None);
        }

        /// <summary>What the device applies itself (ENDPOINT_HARDWARE_SUPPORT_VOLUME 1, MUTE 2); -1: it cannot be asked.</summary>
        public static int Hardware(string id) { return With(id, e => { int mask; return e.QueryHardwareSupport(out mask) == 0 ? mask : -1; }, -1); }

        // set where it is read: while Direct to DAC has a device, that one
        public static bool SetScalar(float scalar) { return With(Output.Endpoint, e => e.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(1, scalar)), IntPtr.Zero) == 0, false); }

        public static bool SetDb(float db)
        {
            return With(Output.Endpoint, e =>
            {
                float min, max, step;
                if (e.GetVolumeRange(out min, out max, out step) != 0) return false;
                return e.SetMasterVolumeLevel(Math.Max(min, Math.Min(max, db)), IntPtr.Zero) == 0;
            }, false);
        }
    }
}
