// The loudness tracker of shared/liveCorrection.ts and the K-weighted meter under it (shared/loudness/{biquad,kweight,meter}.ts),
// ported line by line. Keep them in step: helper/global-vectors.json (made by scripts/gen-global-vectors.ts) is run through both
// (`DreepyHelper.exe --self-test helper/global-vectors.json`).
using System;

namespace Dreepy
{
    static class Loudness
    {
        public const double NoReading = -99;
        public const double AbsGateLufs = -70; // FILE_DEFAULTS.absGateLufs
        public const double RelGateOffsetLu = -10; // FILE_DEFAULTS.relGateOffsetLu

        public static double EnergyToLufs(double ms) { return ms > 0 ? -0.691 + 10 * Math.Log10(ms) : double.NegativeInfinity; }
        public static double LufsToEnergy(double lufs) { return Math.Pow(10, (lufs + 0.691) / 10); }
        /// <summary>JavaScript's Math.round (halves go up), which the TypeScript sizes use.</summary>
        public static int Round(double v) { return (int)Math.Floor(v + 0.5); }

        public static void Gate(double[] e, double absLufs, double relLu, int from, int to, out double lufs, out double threshold)
        {
            var abs = LufsToEnergy(absLufs);
            double sum = 0;
            int n = 0;
            for (var i = from; i < to; i++) if (e[i] > abs) { sum += e[i]; n++; }
            if (n == 0) { lufs = double.NegativeInfinity; threshold = double.PositiveInfinity; return; }
            threshold = Math.Max(abs, (sum / n) * Math.Pow(10, relLu / 10));
            sum = 0; n = 0;
            for (var i = from; i < to; i++) if (e[i] > threshold) { sum += e[i]; n++; }
            lufs = n > 0 ? EnergyToLufs(sum / n) : double.NegativeInfinity;
        }
    }

    // ---------- Biquads and the K-weighting (ITU-R BS.1770) at any sample rate ----------
    struct Coefs { public double B0, B1, B2, A1, A2; }

    sealed class Biquad
    {
        readonly Coefs c;
        double z1, z2;
        public Biquad(Coefs c) { this.c = c; }
        public double Step(double x)
        {
            var y = c.B0 * x + z1;
            z1 = c.B1 * x - c.A1 * y + z2;
            z2 = c.B2 * x - c.A2 * y;
            // in silence the state decays into denormal numbers, which the CPU handles many times slower: end it at -600 dB
            if (z1 < 1e-30 && z1 > -1e-30) z1 = 0;
            if (z2 < 1e-30 && z2 > -1e-30) z2 = 0;
            return y;
        }
    }

    sealed class Cascade
    {
        readonly Biquad[] stages;
        public Cascade(Coefs[] cs) { stages = new Biquad[cs.Length]; for (var i = 0; i < cs.Length; i++) stages[i] = new Biquad(cs[i]); }
        public double Step(double x) { for (var i = 0; i < stages.Length; i++) x = stages[i].Step(x); return x; }
    }

    static class KWeight
    {
        static Coefs PreFilter(double sr)
        {
            double f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
            var K = Math.Tan(Math.PI * f0 / sr);
            var Vh = Math.Pow(10, G / 20);
            var Vb = Math.Pow(Vh, 0.4996667741545416);
            var a0 = 1 + K / Q + K * K;
            return new Coefs
            {
                B0 = (Vh + (Vb * K) / Q + K * K) / a0,
                B1 = (2 * (K * K - Vh)) / a0,
                B2 = (Vh - (Vb * K) / Q + K * K) / a0,
                A1 = (2 * (K * K - 1)) / a0,
                A2 = (1 - K / Q + K * K) / a0
            };
        }

        static Coefs RlbHighPass(double sr)
        {
            double f0 = 38.13547087602444, Q = 0.5003270373238773;
            var K = Math.Tan(Math.PI * f0 / sr);
            var a0 = 1 + K / Q + K * K;
            return new Coefs { B0 = 1, B1 = -2, B2 = 1, A1 = (2 * (K * K - 1)) / a0, A2 = (1 - K / Q + K * K) / a0 };
        }

        public static Coefs[] Filters(double sr) { return new[] { PreFilter(sr), RlbHighPass(sr) }; }
    }

    /// <summary>K-weighted 400 ms blocks every 100 ms of interleaved stereo; <c>OnBlock</c> gets each block's energy.</summary>
    sealed class LiveMeter
    {
        const int BlockHops = 4;
        readonly Cascade[] kw;
        readonly int hop;
        readonly int channels;
        readonly double[] hops = new double[BlockHops];
        int n, seen;
        double acc;
        public Action<double> OnBlock;

        public LiveMeter(int sr, Action<double> onBlock, int channels)
        {
            this.channels = channels;
            OnBlock = onBlock;
            kw = new Cascade[channels];
            for (var c = 0; c < channels; c++) kw[c] = new Cascade(KWeight.Filters(sr));
            hop = Loudness.Round(sr * LiveTracker.HopSec);
        }

        /// <summary>Interleaved samples: <c>frames</c> frames of <c>channels</c> values.</summary>
        public void Process(float[] samples, int frames)
        {
            for (var i = 0; i < frames; i++)
            {
                for (var c = 0; c < channels; c++)
                {
                    var k = kw[c].Step(samples[i * channels + c]);
                    acc += k * k;
                }
                if (++n >= hop)
                {
                    n = 0;
                    hops[seen++ % BlockHops] = acc / hop;
                    acc = 0;
                    if (seen >= BlockHops) OnBlock((hops[0] + hops[1] + hops[2] + hops[3]) / BlockHops);
                }
            }
        }
    }

    /// <summary>Gated loudness over the last blocks (SlidingGate of shared/loudness/meter.ts, with no silence hold).</summary>
    sealed class SlidingGate
    {
        readonly double[] ring;
        int pos, count;
        public double Value = double.NegativeInfinity;

        public SlidingGate(int windowBlocks) { ring = new double[Math.Max(1, windowBlocks)]; }

        public double Push(double energy)
        {
            ring[pos] = energy;
            pos = (pos + 1) % ring.Length;
            count = Math.Min(count + 1, ring.Length);
            double lufs, th;
            Loudness.Gate(ring, Loudness.AbsGateLufs, Loudness.RelGateOffsetLu, 0, count, out lufs, out th);
            Value = lufs; // hold is off for the live tracker: the reading is always the newest
            return Value;
        }
    }

    /// <summary>Fed one 400 ms block energy per 100 ms. See shared/liveCorrection.ts for the reasoning behind every number.</summary>
    sealed class LiveTracker
    {
        public const int MinDb = -15;
        public const int MaxDb = 6;
        public const double HopSec = 0.1;
        public const double TrackGapSec = 1.5;
        public const double SettleSec = 60;
        const double MaxTrackSec = 300;
        const double MinFirstSec = 3;
        const double MinPriorSec = 10;
        const double PriorWeightSec = 20;
        const double StartDb = 1;
        const double StopDb = 0.25;
        const double ShortSec = 10;
        const double LoudestOffsetDb = 1.9;

        static int Blocks(double sec) { return Loudness.Round(sec / HopSec); }

        public double Lufs = Loudness.NoReading;
        public double ShortLufs = Loudness.NoReading;
        public double CorrectionDb;
        public bool Held;
        /// <summary>How many times a track ended (a gap of silence); the helper keeps the track's peak by it.</summary>
        public int Tracks;

        readonly double[] ring = new double[Blocks(MaxTrackSec)];
        readonly double[] readings = new double[Blocks(MaxTrackSec)]; // the 10 s reading at each block: the loudest one leaves with its block
        int count, pos, quiet;
        SlidingGate shortGate = new SlidingGate(Blocks(ShortSec));
        bool moving;
        double? prior;
        double referenceLufs;

        public LiveTracker(double referenceLufs) { this.referenceLufs = referenceLufs; }

        public void SetReference(double lufs) { if (!double.IsNaN(lufs) && !double.IsInfinity(lufs)) referenceLufs = lufs; }

        public void Push(double energy)
        {
            Held = !(Loudness.EnergyToLufs(energy) > Loudness.AbsGateLufs);
            if (Held)
            {
                if (++quiet == Blocks(TrackGapSec)) NewTrack();
                return;
            }
            quiet = 0;
            var at = pos;
            ring[at] = energy;
            pos = (pos + 1) % ring.Length;
            count = Math.Min(count + 1, ring.Length);
            var v = shortGate.Push(energy);
            ShortLufs = v > double.NegativeInfinity ? v : Loudness.NoReading;
            readings[at] = count >= Blocks(ShortSec) ? v : double.NegativeInfinity;
            Follow();
        }

        void Measure(out double lufs, out double sec)
        {
            double g, threshold;
            Loudness.Gate(ring, Loudness.AbsGateLufs, Loudness.RelGateOffsetLu, 0, count, out g, out threshold);
            var n = 0;
            var loudest = double.NegativeInfinity;
            for (var i = 0; i < count; i++)
            {
                if (ring[i] > threshold) n++;
                if (readings[i] > loudest) loudest = readings[i];
            }
            lufs = Math.Max(g, loudest - LoudestOffsetDb);
            sec = n * HopSec;
        }

        void NewTrack()
        {
            double lufs, sec;
            Measure(out lufs, out sec);
            if (sec >= MinPriorSec) prior = lufs;
            Array.Clear(ring, 0, ring.Length);
            count = pos = 0;
            shortGate = new SlidingGate(Blocks(ShortSec));
            moving = false;
            ShortLufs = Loudness.NoReading;
            Tracks++;
        }

        void Follow()
        {
            double lufs, sec;
            Measure(out lufs, out sec);
            if (prior == null && sec < MinFirstSec) return;
            if (prior != null)
                lufs = Loudness.EnergyToLufs((Loudness.LufsToEnergy(lufs) * sec + Loudness.LufsToEnergy(prior.Value) * PriorWeightSec) / (sec + PriorWeightSec));
            if (!(lufs > double.NegativeInfinity)) return;
            Lufs = lufs;
            var target = Math.Max(MinDb, Math.Min(MaxDb, referenceLufs - lufs));
            var err = target - CorrectionDb;
            var settled = sec >= SettleSec;
            if (settled || err > 0)
            {
                if (Math.Abs(err) >= StartDb) moving = true;
                else if (Math.Abs(err) < StopDb) moving = false;
                if (!moving) return;
            }
            var rate = err < 0 ? (settled ? 0.3 : 3) : settled ? 0.2 : 0.05; // dB per second
            var max = rate * HopSec;
            CorrectionDb += Math.Max(-max, Math.Min(max, err));
        }
    }
}
