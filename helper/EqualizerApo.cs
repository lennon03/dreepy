// Equalizer APO: the one include line in config.txt (with a backup of it) and dreepy.txt, the file the helper rewrites with the applied
// gain and EQ. These are the only files the helper ever writes there, and only after the user turned global mode on
// (docs/next/GLOBAL.md). Tests and development use DREEPY_APO_CONFIG, a temp folder, instead of the real config folder.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

namespace Dreepy
{
    /// <summary>The edit of config.txt as bytes: the include line goes on top, whatever else the file holds (encoding, line ends) stays.</summary>
    static class ConfigText
    {
        public const string IncludeLine = "Include: dreepy.txt";
        static readonly Regex Include = new Regex(@"^\s*Include\s*:\s*dreepy\.txt\s*$", RegexOptions.IgnoreCase);
        static readonly Regex Device = new Regex(@"^\s*Device\s*:", RegexOptions.IgnoreCase);

        static Encoding Detect(byte[] b, out int bom)
        {
            bom = 0;
            if (b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF) { bom = 3; return new UTF8Encoding(false); }
            if (b.Length >= 2 && b[0] == 0xFF && b[1] == 0xFE) { bom = 2; return new UnicodeEncoding(false, false); }
            if (b.Length >= 2 && b[0] == 0xFE && b[1] == 0xFF) { bom = 2; return new UnicodeEncoding(true, false); }
            return Encoding.GetEncoding(28591); // no mark: bytes stay as they are (APO reads it as ANSI or UTF-8, the line we add is ASCII)
        }

        /// <summary>The lines of a text, each with the line end that followed it (the last one may have none).</summary>
        static List<string[]> Lines(string text)
        {
            var list = new List<string[]>();
            int start = 0;
            for (var i = 0; i < text.Length; i++)
            {
                if (text[i] != '\r' && text[i] != '\n') continue;
                var len = text[i] == '\r' && i + 1 < text.Length && text[i + 1] == '\n' ? 2 : 1;
                list.Add(new[] { text.Substring(start, i - start), text.Substring(i, len) });
                i += len - 1;
                start = i + 1;
            }
            if (start < text.Length) list.Add(new[] { text.Substring(start), "" });
            return list;
        }

        /// <summary>The text for reading: UTF-8 when it is that, even without a mark.</summary>
        public static string Text(byte[] b)
        {
            int bom;
            var enc = Detect(b, out bom);
            if (bom == 0) try { return new UTF8Encoding(false, true).GetString(b); } catch (DecoderFallbackException) { }
            return enc.GetString(b, bom, b.Length - bom);
        }

        static bool Active(string line) { return !line.TrimStart().StartsWith("#"); }

        static string Eol(List<string[]> lines)
        {
            foreach (var l in lines) if (l[1].Length > 0) return l[1];
            return "\r\n";
        }

        /// <summary>The line is there and no `Device:` line above it can limit it.</summary>
        public static bool HasInclude(byte[] bytes)
        {
            int bom;
            foreach (var l in Lines(Detect(bytes, out bom).GetString(bytes, bom, bytes.Length - bom)))
            {
                if (!Active(l[0])) continue;
                if (Include.IsMatch(l[0])) return true;
                if (Device.IsMatch(l[0])) return false;
            }
            return false;
        }

        public static byte[] AddInclude(byte[] bytes)
        {
            if (HasInclude(bytes)) return bytes;
            int bom;
            var enc = Detect(bytes, out bom);
            var lines = Lines(enc.GetString(bytes, bom, bytes.Length - bom));
            var eol = Eol(lines);
            var sb = new StringBuilder(IncludeLine).Append(eol);
            foreach (var l in lines) if (!(Active(l[0]) && Include.IsMatch(l[0]))) sb.Append(l[0]).Append(l[1]); // a copy further down goes
            return Join(bytes, bom, enc, sb.ToString());
        }

        public static byte[] RemoveInclude(byte[] bytes)
        {
            int bom;
            var enc = Detect(bytes, out bom);
            var sb = new StringBuilder();
            var found = false;
            foreach (var l in Lines(enc.GetString(bytes, bom, bytes.Length - bom)))
            {
                if (Active(l[0]) && Include.IsMatch(l[0])) { found = true; continue; }
                sb.Append(l[0]).Append(l[1]);
            }
            return found ? Join(bytes, bom, enc, sb.ToString()) : bytes;
        }

        static byte[] Join(byte[] original, int bom, Encoding enc, string text)
        {
            var body = enc.GetBytes(text);
            var all = new byte[bom + body.Length];
            Array.Copy(original, all, bom);
            Array.Copy(body, 0, all, bom, body.Length);
            return all;
        }
    }

    sealed class EqualizerApo
    {
        public readonly string Folder;
        public EqualizerApo(string folder) { Folder = folder; }

        public string ConfigPath { get { return Path.Combine(Folder, "config.txt"); } }
        public string DreepyPath { get { return Path.Combine(Folder, "dreepy.txt"); } }
        public string BackupPath { get { return Path.Combine(Folder, "config-before-dreepy.txt"); } }

        public static bool Overridden { get { return !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DREEPY_APO_CONFIG")); } }

        /// <summary>DREEPY_APO_CONFIG, else the ConfigPath Equalizer APO's installer wrote (64-bit registry), else null.</summary>
        public static EqualizerApo Find()
        {
            var env = Environment.GetEnvironmentVariable("DREEPY_APO_CONFIG");
            if (!string.IsNullOrEmpty(env)) return new EqualizerApo(env);
            try
            {
                using (var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                using (var k = hklm.OpenSubKey(@"SOFTWARE\EqualizerAPO"))
                {
                    var path = k == null ? null : k.GetValue("ConfigPath") as string;
                    if (!string.IsNullOrEmpty(path)) return new EqualizerApo(path);
                }
            }
            catch (Exception) { }
            return null;
        }

        public bool Exists { get { return Directory.Exists(Folder) && File.Exists(ConfigPath); } }

        /// <summary>Null when config.txt cannot be read right now (another program has it open).</summary>
        public bool? IncludePresent()
        {
            try { return ConfigText.HasInclude(File.ReadAllBytes(ConfigPath)); }
            catch (Exception) { return null; }
        }

        /// <summary>Backs config.txt up once, then puts the include line first. Null when done, else a sentence for the user.</summary>
        public string Install()
        {
            try
            {
                var bytes = Retry(() => File.ReadAllBytes(ConfigPath));
                if (!File.Exists(BackupPath)) File.WriteAllBytes(BackupPath, bytes); // once, never overwritten
                var next = ConfigText.AddInclude(bytes);
                if (next != bytes) Retry(() => { File.WriteAllBytes(ConfigPath, next); return 0; });
                return null;
            }
            catch (UnauthorizedAccessException) { return "Dreepy cannot write to the Equalizer APO config folder. Give your Windows user write access to it, then turn this on again."; }
            catch (Exception e) { return "Dreepy could not set up Equalizer APO: " + e.Message; }
        }

        /// <summary>Flat, then the include line and dreepy.txt gone. Null when done, else a sentence.</summary>
        public string Uninstall()
        {
            try
            {
                if (File.Exists(DreepyPath)) WriteFlat();
                if (File.Exists(ConfigPath))
                {
                    var bytes = File.ReadAllBytes(ConfigPath);
                    var next = ConfigText.RemoveInclude(bytes);
                    if (next != bytes) Retry(() => { File.WriteAllBytes(ConfigPath, next); return 0; });
                }
                if (File.Exists(DreepyPath)) File.Delete(DreepyPath);
                ClearIrs(null);
                return null;
            }
            catch (Exception e) { return "Dreepy could not remove its line from Equalizer APO: " + e.Message; }
        }

        static string N(double v, int digits)
        {
            var r = Math.Round(v, digits) + 0.0; // + 0.0: no "-0"
            return r.ToString(CultureInfo.InvariantCulture);
        }

        /// <summary>Equalizer APO's names: LSC and HSC are its shelves with a centre frequency and Q. It skips a line with a name it does not know (LSQ, HSQ).</summary>
        static string TypeName(string type) { return type == "lsq" ? "LSC" : type == "hsq" ? "HSC" : "PK"; }

        // ---------- convolution ----------
        // Equalizer APO does not resample a response, and skips the filter when the rates differ: one file per rate, the device picks.
        // The copies need a second channel to exist: on a mono device APO would take the missing one for a constant.
        public static readonly int[] IrRates = { 44100, 48000, 88200, 96000, 176400, 192000 };
        static readonly Regex IrName = new Regex(@"^dreepy-ir-([0-9a-f]{16})-\d+\.wav$");
        static string IrFile(string id, int rate) { return "dreepy-ir-" + id + "-" + rate + ".wav"; }
        public static bool IrId(string id) { return id != null && Regex.IsMatch(id, "^[0-9a-f]{16}\\z"); }

        /// <summary>Stores one file of a response. Null when done, else a sentence.</summary>
        public string SaveIr(string id, int rate, byte[] wav)
        {
            try { Retry(() => { File.WriteAllBytes(Path.Combine(Folder, IrFile(id, rate)), wav); return 0; }); return null; }
            catch (UnauthorizedAccessException) { return "Dreepy cannot write to the Equalizer APO config folder. Give your Windows user write access to it."; }
            catch (Exception e) { return "Dreepy could not save the file for Equalizer APO: " + e.Message; }
        }

        /// <summary>Exactly the WAV the page makes (irWav in shared/convolution.ts): float32, 2 or 4 channels, this rate, 3 s at most.</summary>
        public static bool IrOk(byte[] b, int rate)
        {
            if (b == null || b.Length <= 44) return false;
            var ch = BitConverter.ToUInt16(b, 22);
            var size = b.Length - 44;
            return Encoding.ASCII.GetString(b, 0, 4) == "RIFF" && Encoding.ASCII.GetString(b, 8, 8) == "WAVEfmt " && Encoding.ASCII.GetString(b, 36, 4) == "data" &&
                   BitConverter.ToUInt32(b, 16) == 16 && BitConverter.ToUInt16(b, 20) == 3 && (ch == 2 || ch == 4) && BitConverter.ToUInt32(b, 24) == rate &&
                   BitConverter.ToUInt16(b, 34) == 32 && BitConverter.ToUInt32(b, 40) == size && size % (ch * 4) == 0 && size / (ch * 4) <= 3 * rate;
        }

        public bool HasIr(string id) { return IrId(id) && File.Exists(Path.Combine(Folder, IrFile(id, 48000))); }

        /// <summary>Deletes Dreepy's own responses, but not the one of `keep`.</summary>
        public void ClearIrs(string keep)
        {
            try
            {
                foreach (var f in Directory.GetFiles(Folder, "dreepy-ir-*.wav"))
                {
                    var m = IrName.Match(Path.GetFileName(f));
                    if (m.Success && m.Groups[1].Value != keep) try { File.Delete(f); } catch (Exception) { }
                }
            }
            catch (Exception) { }
        }

        /// <summary>The lines that convolve with a stored response, "" for none.</summary>
        public string IrLines(string id, int channels)
        {
            var sb = new StringBuilder();
            if (!IrId(id)) return "";
            foreach (var rate in IrRates)
            {
                if (!File.Exists(Path.Combine(Folder, IrFile(id, rate)))) continue;
                sb.Append("If: (outputChannelCount >= 2) and (sampleRate == " + rate + ")\r\n");
                if (channels == 4)
                    sb.Append("Copy: DLL=L DLR=L DRL=R DRR=R\r\nChannel: DLL DLR DRL DRR\r\nConvolution: " + IrFile(id, rate) + "\r\nChannel: all\r\nCopy: L=DLL+DRL R=DLR+DRR\r\n");
                else sb.Append("Channel: L R\r\nConvolution: " + IrFile(id, rate) + "\r\nChannel: all\r\n");
                sb.Append("EndIf:\r\n");
            }
            return sb.ToString();
        }

        /// <summary>The line that limits dreepy.txt to one output, "" when the id has no GUID. Equalizer APO looks for a word in braces in its
        /// "connection name, device name, GUID" string, and a Device: line ends with the file it is in, so config.txt goes on as before
        /// (DeviceFilterFactory.cpp in its source).</summary>
        static string DeviceLine(string endpointId)
        {
            var m = Regex.Match(endpointId ?? "", @"\{[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\}\z"); // {0.0.0.00000000}.{guid}
            return m.Success ? "Device: " + m.Value + "\r\n" : "";
        }

        /// <summary>The text of dreepy.txt, in the format of shared/peqtext.ts. Stage lines keep microphones out of it and restore the default after.</summary>
        public static string Format(double preampDb, IList<GlobalFilter> filters, IList<double> gains, string convolution, string endpointId = null)
        {
            var sb = new StringBuilder(DeviceLine(endpointId) + "Stage: post-mix\r\nPreamp: " + N(preampDb, 2) + " dB\r\n");
            if (filters != null)
                for (var i = 0; i < filters.Count; i++)
                    sb.Append("Filter " + (i + 1) + ": ON " + TypeName(filters[i].Type) + " Fc " + N(filters[i].Freq, 1) + " Hz Gain " + N(gains[i], 2) + " dB Q " + N(filters[i].Q, 3) + "\r\n");
            return sb.Append(convolution).Append("Stage: post-mix capture\r\n").ToString();
        }

        /// <summary>One small write of the whole file, retried when Equalizer APO has it open. Null when done, else a sentence.</summary>
        public string Write(double preampDb, IList<GlobalFilter> filters, IList<double> gains, string convolution = "", string endpointId = null)
        {
            var bytes = new UTF8Encoding(false).GetBytes(Format(preampDb, filters, gains, convolution, endpointId));
            try
            {
                Retry(() =>
                {
                    using (var f = new FileStream(DreepyPath, FileMode.OpenOrCreate, FileAccess.Write, FileShare.ReadWrite))
                    {
                        f.Write(bytes, 0, bytes.Length);
                        f.SetLength(bytes.Length); // a shorter file than before ends here
                    }
                    return 0;
                });
                written = bytes;
                return null;
            }
            catch (UnauthorizedAccessException) { return "Dreepy cannot write to the Equalizer APO config folder. Give your Windows user write access to it."; }
            catch (Exception e) { return "Dreepy could not write dreepy.txt: " + e.Message; }
        }

        /// <summary>dreepy.txt and config.txt as they are on the disk, for the page to show. A file that cannot be read is left out.</summary>
        public string TextsJson()
        {
            const int max = 32000; // OUTPUT_MAX_TEXT in shared/global.ts
            var list = new List<string>();
            foreach (var path in new[] { DreepyPath, ConfigPath })
            {
                try
                {
                    if (!File.Exists(path)) continue;
                    byte[] bytes;
                    using (var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                    using (var m = new MemoryStream()) { f.CopyTo(m); bytes = m.ToArray(); }
                    var text = ConfigText.Text(bytes);
                    if (text.Length > max) text = text.Substring(0, max);
                    list.Add("{\"name\":" + Json.Q(Path.GetFileName(path)) + ",\"where\":" + Json.Q(path) + ",\"text\":" + Json.Q(text) + "}");
                }
                catch (Exception) { }
            }
            return "[" + string.Join(",", list.ToArray()) + "]";
        }

        byte[] written; // what dreepy.txt should hold

        /// <summary>Another program changed or removed dreepy.txt since the last write. False when it cannot be read just now.</summary>
        public bool ChangedByOther()
        {
            if (written == null) return false;
            try
            {
                if (!File.Exists(DreepyPath)) return true;
                var now = File.ReadAllBytes(DreepyPath);
                if (now.Length != written.Length) return true;
                for (var i = 0; i < now.Length; i++) if (now[i] != written[i]) return true;
                return false;
            }
            catch (Exception) { return false; }
        }

        public string WriteFlat() { return Write(0, null, null); }

        static T Retry<T>(Func<T> action)
        {
            for (var attempt = 0; ; attempt++)
            {
                try { return action(); }
                catch (IOException) { if (attempt >= 6) throw; Thread.Sleep(30); }
            }
        }

        // ---------- Is Equalizer APO on this output device? ----------
        const string ApoClsid = "EACD2258-FCAC-4FF4-B36D-419E924A6D79";

        /// <summary>True when the device has Equalizer APO installed on it (set in its Device Selector), false when it has not, null when this cannot be told.</summary>
        public static bool? Covers(string endpointId)
        {
            if (Overridden || string.IsNullOrEmpty(endpointId)) return null;
            try
            {
                var guid = endpointId.Substring(endpointId.LastIndexOf('.') + 1).ToLowerInvariant(); // {0.0.0.00000000}.{guid}
                using (var hklm = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                {
                    using (var fx = hklm.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render\" + guid + @"\FxProperties"))
                        if (fx != null)
                            foreach (var name in fx.GetValueNames())
                            {
                                var v = fx.GetValue(name);
                                if (v != null && v.ToString().IndexOf(ApoClsid, StringComparison.OrdinalIgnoreCase) >= 0) return true;
                            }
                    using (var children = hklm.OpenSubKey(@"SOFTWARE\EqualizerAPO\Child APOs"))
                    {
                        if (children == null) return null; // no record at all: do not guess
                        using (var one = children.OpenSubKey(guid)) return one != null;
                    }
                }
            }
            catch (Exception) { return null; }
        }
    }
}
